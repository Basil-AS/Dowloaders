#!/usr/bin/env python3
"""Offline regression tests for the AMO v5 publishing gate."""
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location(
    "amo_preflight", Path(__file__).with_name("amo-preflight.py")
)
amo = importlib.util.module_from_spec(spec)
spec.loader.exec_module(amo)


def v(version, channel="listed", status="public"):
    return {"version": version, "channel": channel, "file": {"status": status}}


class TestAMOPreflight(unittest.TestCase):
    def test_numeric_version_ordering(self):
        self.assertGreater(amo.numeric_version("3.11.1"), amo.numeric_version("3.9.9"))
        with self.assertRaises(ValueError):
            amo.numeric_version("3.11.1-beta")

    def test_rejects_reuse_of_existing_unlisted_version(self):
        with self.assertRaisesRegex(RuntimeError, "unlisted channel"):
            amo.classify("3.11.0", [v("3.11.0", "unlisted")])

    def test_skips_existing_listed_pending_version(self):
        self.assertFalse(amo.classify("3.11.1", [v("3.11.1", status="unreviewed")])[0])

    def test_rejects_older_than_latest_listed(self):
        with self.assertRaisesRegex(RuntimeError, "not newer"):
            amo.classify("3.10.0", [v("3.11.0")])

    def test_accepts_newer_version(self):
        self.assertTrue(amo.classify("3.11.1", [v("3.11.0"), v("3.8.0", "unlisted")])[0])

    def test_refuses_untrusted_pagination(self):
        with patch.object(amo, "get", return_value={"results": [], "next": "https://evil.example/"}):
            with self.assertRaisesRegex(RuntimeError, "untrusted"):
                amo.versions()

    def test_paginates_and_checks_every_page(self):
        with patch.object(amo, "get", side_effect=[
            {"results": [v("3.10.0")], "next": "https://addons.mozilla.org/api/v5/addons/addon/id/versions/?page=2"},
            {"results": [v("3.11.0")], "next": None},
        ]):
            self.assertEqual(len(amo.versions()), 2)

    def test_rejects_invalid_record(self):
        with patch.object(amo, "get", return_value={"results": [{"version": "3.11.0"}], "next": None}):
            with self.assertRaisesRegex(RuntimeError, "unrecognized"):
                amo.versions()

    def test_refuses_wrong_addon_guid(self):
        with patch.object(amo, "get", return_value={"guid": "another-addon@example.com"}):
            with self.assertRaisesRegex(RuntimeError, "GUID mismatch"):
                amo.check_addon()

    def test_reports_to_github_without_credentials(self):
        with tempfile.TemporaryDirectory() as path, patch.dict(os.environ, {
            "GITHUB_OUTPUT": path + "/out", "GITHUB_STEP_SUMMARY": path + "/summary"
        }):
            amo.write_summary("Version is available.", True)
            self.assertEqual(Path(path + "/out").read_text(), "submit=true\n")
            self.assertIn("Version is available.", Path(path + "/summary").read_text())

    def test_jwt_has_short_lifetime_and_expected_issuer(self):
        with patch.dict(os.environ, {"AMO_JWT_ISSUER": "user:test:123", "AMO_JWT_SECRET": "secret"}):
            jwt = amo.token().split(".")
            import base64
            claims = json.loads(base64.urlsafe_b64decode(jwt[1] + "=" * (-len(jwt[1]) % 4)))
            self.assertEqual(claims["iss"], "user:test:123")
            self.assertEqual(claims["exp"] - claims["iat"], 60)

    def test_missing_secrets_fail_before_network(self):
        with patch.dict(os.environ, {"AMO_JWT_ISSUER": "", "AMO_JWT_SECRET": ""}):
            with self.assertRaisesRegex(RuntimeError, "Missing"):
                amo.run("3.11.1")

    def test_verify_after_upload_confirms_listed_status(self):
        with patch.dict(os.environ, {"AMO_JWT_ISSUER": "ok", "AMO_JWT_SECRET": "ok"}), \
             patch.object(amo, "check_addon"), \
             patch.object(amo, "versions", return_value=[v("3.11.1", status="unreviewed")]), \
             patch.object(amo, "write_summary") as output:
            amo.run("3.11.1", True)
            self.assertIn("confirmed", output.call_args.args[0])


if __name__ == "__main__":
    unittest.main()
