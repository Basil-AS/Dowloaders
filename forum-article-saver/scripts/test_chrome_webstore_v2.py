import importlib.util
import io
import pathlib
import unittest
import urllib.error
from unittest.mock import patch

PATH = pathlib.Path(__file__).with_name("chrome-webstore-v2.py")
spec = importlib.util.spec_from_file_location("chrome_webstore_v2", PATH)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


def status(published="3.9.2", submitted=None, taken_down=False):
    return {
        "publishedItemRevisionStatus": {"distributionChannels": [{"crxVersion": published}]},
        "submittedItemRevisionStatus": {"state": "PENDING_REVIEW", "distributionChannels": [{"crxVersion": submitted}]} if submitted else {},
        "takenDown": taken_down,
    }


class ChromeStoreReleaseTests(unittest.TestCase):
    def test_publish_errors_only_display_known_status_and_dashboard_action(self):
        url = module.BASE + ":publish"
        for body, expected in [
            (b'{"error":{"status":"FAILED_PRECONDITION","message":"secret"}}', " (FAILED_PRECONDITION)"),
            (b'{"error":{"status":"secret"}}', ""),
            (b'{"error":{"status":"INVALID_ARGUMENT","message":"secret privacy disclosure permissions"}}',
             " (INVALID_ARGUMENT). Check privacy, permissions"),
            (b'{"error":[]}', ""),
            (b'secret', ""),
        ]:
            with self.subTest(body=body):
                error = urllib.error.HTTPError(url, 400, "secret", {}, io.BytesIO(body))
                with patch("urllib.request.urlopen", side_effect=error), self.assertRaises(RuntimeError) as caught:
                    module.request(url, "secret", "POST")
                message = str(caught.exception)
                self.assertTrue(message.startswith(f"Chrome Web Store API POST returned HTTP 400{expected}."))
                self.assertIn("Developer Dashboard", message)
                self.assertNotIn("secret", message)

    def test_skip_already_published(self):
        self.assertEqual(module.decide(status("3.13.1"), "3.13.1"), "skip")

    def test_skip_already_submitted(self):
        self.assertEqual(module.decide(status(submitted="3.13.1"), "3.13.1"), "skip")

    def test_ignore_historical_cancelled_submission(self):
        data = status(submitted="3.8.0")
        data["submittedItemRevisionStatus"]["state"] = "CANCELLED"
        self.assertEqual(module.decide(data, "3.13.1"), "upload")

    def test_submit_newer_version(self):
        self.assertEqual(module.decide(status(), "3.13.1"), "upload")

    def test_reject_older_version(self):
        with self.assertRaises(RuntimeError):
            module.decide(status("3.15.0"), "3.13.1")

    def test_reject_parallel_submissions(self):
        with self.assertRaises(RuntimeError):
            module.decide(status(submitted="3.10.0"), "3.13.1")

    def test_reject_takedown(self):
        with self.assertRaises(RuntimeError):
            module.decide(status(taken_down=True), "3.13.1")


if __name__ == "__main__":
    unittest.main()
