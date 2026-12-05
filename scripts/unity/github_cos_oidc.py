"""Exchange a GitHub Actions OIDC token for short-lived Tencent COS credentials."""

from contextlib import closing
from http.client import HTTPException, HTTPSConnection
import json
import os
import re
import time
from urllib.parse import urlencode, urlsplit


STS_HOST = "sts.tencentcloudapi.com"
PROVIDER_ID = "github-xrugc-webgl-dev"
CREDENTIAL_FIELDS = ("TmpSecretId", "TmpSecretKey", "Token")
MAX_RESPONSE_BYTES = 1024 * 1024
STS_ERROR_CODES = {
    "InternalError.GetRoleError",
    "InternalError.SystemError",
    "InternalError.UnknownError",
    "InvalidParameter.OverLimit",
    "InvalidParameter.ParamError",
    "InvalidParameter.WebIdentityTokenError",
    "RequestLimitExceeded",
    "UnauthorizedOperation",
}


def _request_json(service, host, target, *, headers, body=None):
    # HTTPSConnection verifies certificates and never follows redirects.
    try:
        with closing(HTTPSConnection(host, timeout=20)) as connection:
            connection.request("POST" if body is not None else "GET", target, body, headers)
            response = connection.getresponse()
            status = response.status
            payload = response.read(MAX_RESPONSE_BYTES + 1) if status == 200 else b""
    except (HTTPException, OSError, ValueError):
        raise ValueError(f"{service} request failed") from None
    if status != 200:
        raise ValueError(f"{service} returned HTTP {status}")
    if len(payload) > MAX_RESPONSE_BYTES:
        raise ValueError(f"{service} response was too large")
    try:
        result = json.loads(payload)
    except (ValueError, RecursionError):
        raise ValueError(f"{service} returned invalid JSON") from None
    if not isinstance(result, dict):
        raise ValueError(f"{service} returned an unexpected response")
    return result


def _github_token():
    url = os.environ.get("ACTIONS_ID_TOKEN_REQUEST_URL")
    bearer = os.environ.get("ACTIONS_ID_TOKEN_REQUEST_TOKEN")
    if not url or not bearer:
        raise ValueError("GitHub Actions OIDC requires job permission id-token: write")
    try:
        endpoint = urlsplit(url)
    except ValueError:
        raise ValueError("Invalid GitHub Actions OIDC endpoint") from None
    if (
        endpoint.scheme != "https"
        or endpoint.fragment
        or not re.fullmatch(
            r"(?:[a-z0-9-]+\.)+actions\.githubusercontent\.com(?::443)?",
            endpoint.netloc,
            re.IGNORECASE | re.ASCII,
        )
    ):
        raise ValueError("Invalid GitHub Actions OIDC endpoint")
    audience_query = urlencode({"audience": STS_HOST})
    query = f"{endpoint.query}&{audience_query}" if endpoint.query else audience_query
    token = _request_json(
        "GitHub Actions OIDC",
        endpoint.hostname,
        f"{endpoint.path or '/'}?{query}",
        headers={"Authorization": f"Bearer {bearer}", "Accept": "application/json"},
    ).get("value")
    if not isinstance(token, str) or not re.fullmatch(
        r"[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+){2}", token
    ):
        raise ValueError("GitHub Actions OIDC returned an invalid token")
    return token


def get_credentials(role_arn: str) -> dict[str, str]:
    """Return the three temporary Tencent credential fields in memory."""
    if not role_arn or not re.fullmatch(
        r"qcs::cam::uin/[0-9]+:(?:role/[0-9]+|roleName/[A-Za-z0-9+=,.@_-]+)",
        role_arn,
    ):
        raise ValueError("Configure a valid Tencent CAM role ARN")
    request = {
        "ProviderId": PROVIDER_ID,
        "RoleArn": role_arn,
        "RoleSessionName": PROVIDER_ID,
        "DurationSeconds": 1800,
        "WebIdentityToken": _github_token(),
    }
    response = _request_json(
        "Tencent STS",
        STS_HOST,
        "/",
        headers={
            "Authorization": "SKIP",
            "Content-Type": "application/json",
            "X-TC-Action": "AssumeRoleWithWebIdentity",
            "X-TC-Region": "ap-guangzhou",
            "X-TC-Timestamp": str(int(time.time())),
            "X-TC-Version": "2018-08-13",
        },
        body=json.dumps(request).encode("utf-8"),
    ).get("Response")
    if not isinstance(response, dict):
        raise ValueError("Tencent STS returned an unexpected response")
    if "Error" in response:
        error = response["Error"]
        code = error.get("Code") if isinstance(error, dict) else None
        if isinstance(code, str) and code in STS_ERROR_CODES:
            raise ValueError(f"Tencent STS rejected the web identity request ({code})")
        raise ValueError("Tencent STS rejected the web identity request")
    credentials = response.get("Credentials")
    if not isinstance(credentials, dict) or any(
        not isinstance(credentials.get(field), str)
        or not re.fullmatch(r"[\x21-\x7e]+", credentials[field])
        for field in CREDENTIAL_FIELDS
    ):
        raise ValueError("Tencent STS returned incomplete or invalid credentials")
    return {field: credentials[field] for field in CREDENTIAL_FIELDS}
