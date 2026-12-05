from http.client import HTTPException
import io
import json
import os
import unittest
from unittest.mock import Mock, call, patch

from github_cos_oidc import get_credentials


ROLE = "qcs::cam::uin/1000000001:roleName/webgl-dev"
ISSUER_HOST = "vstoken.actions.githubusercontent.com"
ISSUER_URL = f"https://{ISSUER_HOST}/_apis/oidc?api-version=2.0"
BEARER = "test-github-request-token"
JWT = "header.testpayload.signature"
CREDENTIALS = {"TmpSecretId": "test-id", "TmpSecretKey": "test-key", "Token": "test-token"}


def connection_for(payload, status=200):
    connection = Mock()
    response = io.BytesIO(json.dumps(payload).encode())
    response.status = status
    connection.getresponse.return_value = response
    return connection


class CredentialExchangeTest(unittest.TestCase):
    def setUp(self):
        env = patch.dict(
            os.environ,
            ACTIONS_ID_TOKEN_REQUEST_URL=ISSUER_URL,
            ACTIONS_ID_TOKEN_REQUEST_TOKEN=BEARER,
            clear=True,
        )
        env.start()
        self.addCleanup(env.stop)

    def test_exchanges_only_the_oidc_token_at_domestic_tencent_sts(self):
        github = connection_for({"value": JWT})
        sts = connection_for({"Response": {"Credentials": CREDENTIALS, "RequestId": "id"}})
        with (
            patch("github_cos_oidc.HTTPSConnection", side_effect=[github, sts]) as connect,
            patch("github_cos_oidc.time.time", return_value=1800000000),
        ):
            self.assertEqual(get_credentials(ROLE), CREDENTIALS)
        self.assertEqual(
            connect.call_args_list,
            [call(ISSUER_HOST, timeout=20), call("sts.tencentcloudapi.com", timeout=20)],
        )
        github.request.assert_called_once_with(
            "GET",
            "/_apis/oidc?api-version=2.0&audience=sts.tencentcloudapi.com",
            None,
            {"Authorization": f"Bearer {BEARER}", "Accept": "application/json"},
        )
        method, target, body, headers = sts.request.call_args.args
        self.assertEqual((method, target), ("POST", "/"))
        self.assertEqual(
            headers,
            {
                "Authorization": "SKIP",
                "Content-Type": "application/json",
                "X-TC-Action": "AssumeRoleWithWebIdentity",
                "X-TC-Region": "ap-guangzhou",
                "X-TC-Timestamp": "1800000000",
                "X-TC-Version": "2018-08-13",
            },
        )
        self.assertEqual(
            json.loads(body),
            {
                "ProviderId": "github-xrugc-webgl-dev",
                "RoleArn": ROLE,
                "RoleSessionName": "github-xrugc-webgl-dev",
                "DurationSeconds": 1800,
                "WebIdentityToken": JWT,
            },
        )
        github.close.assert_called_once()
        sts.close.assert_called_once()

    def test_rejects_untrusted_issuer_endpoints_before_connecting(self):
        for url in (
            ISSUER_URL.replace("https:", "http:"),
            f"https://{ISSUER_HOST}.example.test/_apis/oidc",
            f"https://user@{ISSUER_HOST}/_apis/oidc",
            f"https://{ISSUER_HOST}:8443/_apis/oidc",
        ):
            with (
                self.subTest(url=url),
                patch("github_cos_oidc.HTTPSConnection") as connect,
            ):
                os.environ["ACTIONS_ID_TOKEN_REQUEST_URL"] = url
                with self.assertRaisesRegex(ValueError, "Invalid GitHub Actions OIDC endpoint"):
                    get_credentials(ROLE)
                connect.assert_not_called()

    def test_does_not_follow_an_oidc_or_sts_redirect(self):
        for issuer_redirects in (True, False):
            with self.subTest(issuer_redirects=issuer_redirects):
                redirect = connection_for({"secret": JWT}, status=307)
                connections = [redirect]
                service = "GitHub Actions OIDC"
                if not issuer_redirects:
                    connections.insert(0, connection_for({"value": JWT}))
                    service = "Tencent STS"
                with patch(
                    "github_cos_oidc.HTTPSConnection", side_effect=connections
                ) as connect:
                    with self.assertRaisesRegex(ValueError, f"^{service} returned HTTP 307$"):
                        get_credentials(ROLE)
                    self.assertEqual(connect.call_count, len(connections))

    def test_redacts_transport_and_sts_error_details(self):
        github = connection_for({"value": JWT})
        github.request.side_effect = HTTPException(BEARER)
        with patch("github_cos_oidc.HTTPSConnection", return_value=github):
            with self.assertRaisesRegex(ValueError, "^GitHub Actions OIDC request failed$"):
                get_credentials(ROLE)
        github = connection_for({"value": JWT})
        sts = connection_for(
            {"Response": {"Error": {"Code": "UnauthorizedOperation", "Message": JWT}}}
        )
        with patch("github_cos_oidc.HTTPSConnection", side_effect=[github, sts]):
            with self.assertRaisesRegex(
                ValueError, r"^Tencent STS rejected the web identity request \(UnauthorizedOperation\)$"
            ):
                get_credentials(ROLE)

    def test_rejects_credentials_without_the_session_token(self):
        github = connection_for({"value": JWT})
        sts = connection_for(
            {"Response": {"Credentials": {"TmpSecretId": "id", "TmpSecretKey": "key"}}}
        )
        with patch("github_cos_oidc.HTTPSConnection", side_effect=[github, sts]):
            with self.assertRaisesRegex(
                ValueError, "^Tencent STS returned incomplete or invalid credentials$"
            ):
                get_credentials(ROLE)

    def test_missing_role_or_runner_token_permissions_fails_before_network(self):
        with patch("github_cos_oidc.HTTPSConnection") as connect:
            with self.assertRaisesRegex(ValueError, "valid Tencent CAM role ARN"):
                get_credentials("")
            del os.environ["ACTIONS_ID_TOKEN_REQUEST_TOKEN"]
            with self.assertRaisesRegex(ValueError, "permission id-token: write"):
                get_credentials(ROLE)
            connect.assert_not_called()


if __name__ == "__main__":
    unittest.main()
