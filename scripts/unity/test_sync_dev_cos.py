import base64
import gzip
import hashlib
import importlib.util
from io import BytesIO
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import Mock

from qcloud_cos.cos_exception import CosServiceError
from urllib3.response import HTTPResponse


spec = importlib.util.spec_from_file_location(
    "sync_dev_cos", Path(__file__).with_name("sync-dev-cos.py")
)
sync = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = sync
spec.loader.exec_module(sync)


class SyncDevCosTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.build = "a" * 64
        self.gzipped = gzip.compress(b"verified Unity bytes", mtime=0)
        self.lock = {"buildId": f"sha256:{self.build}", "files": []}
        for url, content_type in sync.ASSET_TYPES.items():
            path = self.root / "webgl-preview" / "builds" / self.build / url
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(self.gzipped)
            self.lock["files"].append({
                "url": url,
                "size": len(self.gzipped),
                "sha256": hashlib.sha256(self.gzipped).hexdigest(),
                "contentType": content_type,
                "contentEncoding": "gzip",
            })
        self.assets = sync.load_assets(self.root, self.lock)
        self.asset = self.assets[0]
        self.client = Mock()

    def response(self, *, partial=False, payload=None, **overrides):
        asset = self.asset
        headers = {
            "Content-Type": asset.content_type,
            "Content-Encoding": "gzip",
            "Content-Length": "1" if partial else str(asset.size),
            "Cache-Control": sync.CACHE_CONTROL,
            "ETag": f'"{asset.md5.hex()}"',
            "X-Cos-Meta-Sha256": asset.sha256,
        }
        if partial:
            headers["Content-Range"] = f"bytes 0-0/{asset.size}"
        headers.update(overrides)
        if payload is None:
            payload = self.gzipped[:1] if partial else self.gzipped
        stream = HTTPResponse(body=BytesIO(payload), headers=headers, preload_content=False)
        return {**headers, "Body": Mock(get_raw_stream=Mock(return_value=stream))}

    def test_new_files_are_uploaded_once_and_verified_as_raw_gzip(self):
        self.client.get_object.side_effect = [
            CosServiceError("GET", {"code": "NoSuchKey"}, 404),
            self.response(),
        ]
        sync.sync_asset(self.client, self.asset)
        self.client.put_object.assert_called_once()
        uploaded = self.client.put_object.call_args.kwargs
        self.assertEqual(uploaded["Bucket"], sync.BUCKET)
        self.assertEqual(uploaded["Key"], self.asset.key)
        self.assertEqual(uploaded["ForbidOverwrite"], "true")
        self.assertEqual(uploaded["ContentMD5"], base64.b64encode(self.asset.md5).decode("ascii"))
        self.assertEqual(uploaded["Metadata"]["x-cos-meta-sha256"], self.asset.sha256)
        self.assertEqual(self.client.get_object.call_count, 2)
        self.assertEqual(self.client.get_object.call_args_list[0].kwargs["Range"], "bytes=0-0")
        self.assertNotIn("Range", self.client.get_object.call_args.kwargs)

    def test_rerun_reads_a_byte_without_uploading(self):
        self.client.get_object.return_value = self.response(partial=True)
        sync.sync_asset(self.client, self.asset)
        self.client.put_object.assert_not_called()
        self.client.get_object.assert_called_once_with(
            Bucket=sync.BUCKET, Key=self.asset.key, Range="bytes=0-0"
        )

    def test_forced_full_readback_verifies_existing_object_without_overwriting(self):
        self.client.get_object.side_effect = [self.response(partial=True), self.response()]
        sync.sync_asset(self.client, self.asset, full_readback=True)
        self.client.put_object.assert_not_called()
        self.assertEqual(self.client.get_object.call_count, 2)
        self.assertNotIn("Range", self.client.get_object.call_args.kwargs)

    def test_immutable_write_race_still_verifies_the_full_object(self):
        self.client.get_object.side_effect = [
            CosServiceError("GET", {"code": "NoSuchKey"}, 404),
            self.response(),
        ]
        self.client.put_object.side_effect = CosServiceError(
            "PUT", {"code": "FileAlreadyExists"}, 409
        )
        sync.sync_asset(self.client, self.asset)
        self.assertEqual(self.client.get_object.call_count, 2)

    def test_mismatched_existing_object_fails_without_writing(self):
        self.client.get_object.return_value = self.response(partial=True, ETag='"incorrect"')
        with self.assertRaisesRegex(ValueError, "ETag mismatch"):
            sync.sync_asset(self.client, self.asset)
        self.client.put_object.assert_not_called()

    def test_corrupt_read_back_fails_hash_verification(self):
        bad_bytes = self.gzipped[:-1] + bytes([self.gzipped[-1] ^ 1])
        self.client.get_object.side_effect = [
            CosServiceError("GET", {"code": "NoSuchKey"}, 404),
            self.response(payload=bad_bytes),
        ]
        with self.assertRaisesRegex(ValueError, "Downloaded COS bytes do not match"):
            sync.sync_asset(self.client, self.asset)

    def test_all_files_must_match_the_lock_before_upload(self):
        self.assertEqual(len(self.assets), 2)
        self.assets[1].path.write_bytes(b"unexpected bytes")
        with self.assertRaisesRegex(ValueError, "Staged bytes do not match"):
            sync.load_assets(self.root, self.lock)
