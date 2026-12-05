#!/usr/bin/env python3
"""Publish the verified WebGL data and WASM files to the development COS bucket."""

import argparse
import base64
from dataclasses import dataclass
import hashlib
from io import BufferedReader
import json
import logging
import os
from pathlib import Path
import re
import sys

from qcloud_cos import CosConfig, CosS3Client
from qcloud_cos.cos_exception import CosClientError, CosServiceError

from github_cos_oidc import get_credentials


BUCKET = "xrugc-develop-webgl-pilot-1251022382"
REGION = "ap-nanjing"
ENDPOINT = f"cos.{REGION}.tencentcos.cn"
CACHE_CONTROL = "public, max-age=31536000, immutable"
CACHE_DIRECTIVES = {"public", "max-age=31536000", "immutable"}
ASSET_TYPES = {
    "Build/public.data.gz": "application/octet-stream",
    "Build/public.wasm.gz": "application/wasm",
}
CHUNK_SIZE = 1024 * 1024
PROGRESS_INTERVAL = 32 * CHUNK_SIZE


@dataclass(frozen=True)
class Asset:
    key: str
    path: Path
    size: int
    sha256: str
    md5: bytes
    content_type: str


class UploadBody(BufferedReader):
    def __init__(self, asset):
        super().__init__(asset.path.open("rb", buffering=0))
        self.asset = asset
        self.next_progress = CHUNK_SIZE

    def read(self, size=-1):
        chunk = super().read(size)
        offset = self.tell()
        if offset >= self.next_progress:
            print(f"Sent {offset} of {self.asset.size} bytes to the upload stream for {self.asset.key}")
            self.next_progress = (offset // PROGRESS_INTERVAL + 1) * PROGRESS_INTERVAL
        return chunk


def load_assets(staged_root, lock):
    build_id = lock["buildId"]
    if not re.fullmatch(r"sha256:[0-9a-f]{64}", build_id):
        raise ValueError("Invalid Unity build ID in artifact lock")

    assets = []
    for url, content_type in ASSET_TYPES.items():
        file, = (entry for entry in lock["files"] if entry["url"] == url)
        if file["contentType"] != content_type or file["contentEncoding"] != "gzip":
            raise ValueError(f"Unexpected artifact headers in lock for {url}")
        key = f"webgl-preview/builds/{build_id.removeprefix('sha256:')}/{url}"
        source = staged_root / key
        sha256 = hashlib.sha256()
        md5 = hashlib.md5(usedforsecurity=False)  # COS integrity header for a single PUT.
        size = 0
        with source.open("rb") as stream:
            for chunk in iter(lambda: stream.read(CHUNK_SIZE), b""):
                size += len(chunk)
                sha256.update(chunk)
                md5.update(chunk)
        if size != file["size"] or sha256.hexdigest() != file["sha256"]:
            raise ValueError(f"Staged bytes do not match the artifact lock for {key}")
        assets.append(Asset(key, source, size, file["sha256"], md5.digest(), content_type))
    return assets


def verify_headers(asset, response, *, partial):
    headers = {name.lower(): value for name, value in response.items()}
    expected = {
        "content-type": asset.content_type,
        "content-encoding": "gzip",
        "x-cos-meta-sha256": asset.sha256,
        "content-length": str(1 if partial else asset.size),
    }
    if partial:
        expected["content-range"] = f"bytes 0-0/{asset.size}"
    for name, value in expected.items():
        if headers.get(name) != value:
            raise ValueError(f"COS {name} mismatch for {asset.key}")
    if headers.get("etag", "").strip('"').lower() != asset.md5.hex():
        raise ValueError(f"COS ETag mismatch for {asset.key}")
    cache_directives = {part.strip().lower() for part in headers.get("cache-control", "").split(",")}
    if cache_directives != CACHE_DIRECTIVES:
        raise ValueError(f"COS cache-control mismatch for {asset.key}")


def verify_existing(client, asset):
    # A ranged GET needs only GetObject and avoids downloading the whole file on reruns.
    try:
        response = client.get_object(Bucket=BUCKET, Key=asset.key, Range="bytes=0-0")
    except CosServiceError as error:
        if error.get_status_code() == 404 and error.get_error_code() == "NoSuchKey":
            return False
        raise
    with response["Body"].get_raw_stream() as stream:
        verify_headers(asset, response, partial=True)
        if stream.read(1, decode_content=False) != b"\x1f":
            raise ValueError(f"COS object does not start with a gzip header: {asset.key}")
    return True


def verify_full_readback(client, asset):
    print(f"Reading back {asset.key} ({asset.size} bytes)")
    response = client.get_object(Bucket=BUCKET, Key=asset.key)
    with response["Body"].get_raw_stream() as stream:
        verify_headers(asset, response, partial=False)
        sha256 = hashlib.sha256()
        size = 0
        next_progress = PROGRESS_INTERVAL
        for chunk in stream.stream(CHUNK_SIZE, decode_content=False):
            size += len(chunk)
            sha256.update(chunk)
            if size >= next_progress and size < asset.size:
                print(f"Read {size} of {asset.size} bytes from {asset.key}")
                next_progress += PROGRESS_INTERVAL
        if size != asset.size or sha256.hexdigest() != asset.sha256:
            raise ValueError(f"Downloaded COS bytes do not match the artifact lock for {asset.key}")
    print(f"Verified full COS readback {asset.key} ({size} bytes, SHA-256 {asset.sha256})")


def sync_asset(client, asset, *, full_readback=False):
    print(f"Checking COS for {asset.key}")
    if verify_existing(client, asset):
        if full_readback:
            verify_full_readback(client, asset)
        else:
            print(f"Verified existing COS size, ETag and headers for {asset.key}")
        return

    print(f"Uploading {asset.key} ({asset.size} bytes)")
    try:
        with UploadBody(asset) as stream:
            client.put_object(
                Bucket=BUCKET,
                Key=asset.key,
                Body=stream,
                ContentMD5=base64.b64encode(asset.md5).decode("ascii"),
                ContentType=asset.content_type,
                ContentEncoding="gzip",
                CacheControl=CACHE_CONTROL,
                ForbidOverwrite="true",
                Metadata={"x-cos-meta-sha256": asset.sha256},
            )
        print(f"COS accepted the upload of {asset.key}")
    except CosServiceError as error:
        if error.get_status_code() != 409 or error.get_error_code() != "FileAlreadyExists":
            raise
        # Another run may have created the same immutable object after our ranged GET.

    verify_full_readback(client, asset)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("staged_root", type=Path)
    args = parser.parse_args()
    role_arn = os.environ.get("WEBGL_DEV_COS_ROLE_ARN")
    if not role_arn:
        raise ValueError("Configure the WEBGL_DEV_COS_ROLE_ARN variable in GitHub Actions")

    lock = json.loads(Path(__file__).with_name("artifact-lock.json").read_text())
    assets = load_assets(args.staged_root, lock)
    full_readback = os.environ.get("WEBGL_DEV_COS_FULL_READBACK") == "true"
    print("Staged files match the Unity artifact lock. Requesting short-lived COS credentials.")
    credentials = get_credentials(role_arn)
    logging.getLogger("qcloud_cos").setLevel(logging.CRITICAL)
    client = CosS3Client(CosConfig(
        Region=REGION,
        Endpoint=ENDPOINT,
        SecretId=credentials["TmpSecretId"],
        SecretKey=credentials["TmpSecretKey"],
        Token=credentials["Token"],
    ))
    for asset in sorted(assets, key=lambda item: item.size):
        try:
            sync_asset(client, asset, full_readback=full_readback)
        except CosServiceError as error:
            raise ValueError(
                f"COS rejected {asset.key}: HTTP {error.get_status_code()} {error.get_error_code()}"
            ) from None
        except CosClientError:
            raise ValueError(f"COS connection or client error while syncing {asset.key}") from None


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError) as error:
        sys.exit(str(error))
