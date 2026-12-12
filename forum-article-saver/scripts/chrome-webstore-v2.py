#!/usr/bin/env python3
"""Chrome Web Store V2 publisher. Does not output credentials or API response bodies."""
import argparse
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
import zipfile

PUBLISHER = "b3fca490-b79d-4e84-990e-0695fef2ce64"
ITEM = "meeidfhagnjhdnbpikinacccpdmdogop"
BASE = f"https://chromewebstore.googleapis.com/v2/publishers/{PUBLISHER}/items/{ITEM}"
UPLOAD = f"https://chromewebstore.googleapis.com/upload/v2/publishers/{PUBLISHER}/items/{ITEM}:upload"


def request(url, token, method="GET", body=None, content_type=None):
    headers = {"Authorization": f"Bearer {token}", "Accept": "application/json"}
    if content_type:
        headers["Content-Type"] = content_type
    req = urllib.request.Request(url, data=body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=90) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        summary = f"Chrome Web Store API {method} returned HTTP {error.code}"
        if url == BASE + ":publish":
            # Only expose canonical Google RPC statuses, never free-form messages or details.
            with error:
                try:
                    payload = json.loads(error.read(65536))
                except (ValueError, RecursionError):
                    payload = None
            api_error = payload.get("error") if isinstance(payload, dict) else None
            status = api_error.get("status") if isinstance(api_error, dict) else None
            if status in ("INVALID_ARGUMENT", "FAILED_PRECONDITION", "PERMISSION_DENIED",
                          "UNAUTHENTICATED", "RESOURCE_EXHAUSTED", "ALREADY_EXISTS",
                          "ABORTED", "UNAVAILABLE", "INTERNAL"):
                summary += f" ({status})"
            # Classify store feedback without printing account data or raw API text.
            if isinstance(api_error, dict):
                message = str(api_error.get("message", "")).lower()
                hints = [label for label, terms in (
                    ("listing", ("listing", "description", "screenshot", "icon")),
                    ("privacy", ("privacy", "data usage", "disclosure")),
                    ("permissions", ("permission", "justification")),
                    ("account", ("email", "verification", "trader")),
                    ("distribution", ("distribution", "region", "country", "visibility")),
                    ("warning", ("warning",)),
                    ("request fields", ("invalid json", "unknown name", "publishtype", "deployinfo")),
                ) if any(term in message for term in terms)]
                if hints:
                    summary += ". Check " + ", ".join(hints)
            if error.code == 400:
                summary += ". Open the item in the Chrome Web Store Developer Dashboard to inspect submission warnings and required actions."
        raise RuntimeError(summary) from None


def versions(status, field):
    return [x.get("crxVersion") for x in (status.get(field) or {}).get("distributionChannels", []) if x.get("crxVersion")]


def package_version(filename):
    with zipfile.ZipFile(filename) as archive:
        manifest = json.loads(archive.read("manifest.json"))
    version = manifest["version"]
    if not re.fullmatch(r"\d+(?:\.\d+){2,3}", version):
        raise ValueError("Invalid manifest version")
    return version


def decide(status, version):
    published = versions(status, "publishedItemRevisionStatus")
    submitted = versions(status, "submittedItemRevisionStatus")
    submission_state = (status.get("submittedItemRevisionStatus") or {}).get("state")
    pending = submission_state in ("PENDING_REVIEW", "STAGED")
    if version in published or (pending and version in submitted):
        return "skip"
    if pending and submitted and any(x != version for x in submitted):
        raise RuntimeError("Another version is already submitted; resolve it in the dashboard")
    if published and tuple(map(int, version.split("."))) <= max(tuple(map(int, v.split("."))) for v in published):
        raise RuntimeError("Version is not newer than the published Chrome version")
    if status.get("takenDown"):
        raise RuntimeError("The item is taken down; manual review is required")
    return "upload"


def get_token():
    """Use a signed OAuth JWT from the JSON key, without IAM token impersonation."""
    token = os.environ.get("CHROME_WEBSTORE_ACCESS_TOKEN")
    if token:
        return token
    raw = os.environ.get("CHROME_WEBSTORE_SERVICE_ACCOUNT_JSON")
    if not raw:
        raise RuntimeError("Missing Chrome Web Store service-account credentials")
    try:
        from google.oauth2 import service_account
        from google.auth.transport.requests import Request
        info = json.loads(raw)
        credentials = service_account.Credentials.from_service_account_info(
            info, scopes=["https://www.googleapis.com/auth/chromewebstore"]
        )
        credentials.refresh(Request())
    except (ValueError, KeyError, TypeError) as error:
        raise RuntimeError("Service account JSON is invalid") from None
    if not credentials.token:
        raise RuntimeError("Google did not issue an OAuth access token")
    return credentials.token


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--file", required=True)
    parser.add_argument("--mode", choices=["check", "submit"], default="check")
    args = parser.parse_args()
    version = package_version(args.file)
    token = get_token()
    before = request(BASE + ":fetchStatus", token)
    decision = decide(before, version)
    print(f"Chrome Web Store: package {version}; action {decision}")
    if decision == "skip":
        return
    if args.mode == "check":
        print("Read-only verification complete; no upload or publication requested")
        return
    with open(args.file, "rb") as f:
        uploaded = request(UPLOAD, token, "POST", f.read(), "application/zip")
    state = uploaded.get("uploadState")
    print("Upload state:", state)
    if state in ("UPLOAD_IN_PROGRESS", "IN_PROGRESS"):
        for _ in range(24):
            time.sleep(5)
            latest = request(BASE + ":fetchStatus", token)
            state = latest.get("lastAsyncUploadState")
            if state not in ("UPLOAD_IN_PROGRESS", "IN_PROGRESS"):
                break
    if state not in ("SUCCEEDED",):
        raise RuntimeError(f"Upload did not complete successfully: {state}")
    published = request(BASE + ":publish", token, "POST", b'{"publishType":"DEFAULT_PUBLISH","blockOnWarnings":true}', "application/json")
    print("Submission accepted. Store state:", published.get("state", "unknown"))
    final = request(BASE + ":fetchStatus", token)
    print("Published versions:", ", ".join(versions(final, "publishedItemRevisionStatus")) or "none")
    print("Submitted versions:", ", ".join(versions(final, "submittedItemRevisionStatus")) or "none")
    print("Review and publication may still be pending in the Chrome Web Store dashboard")


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, ValueError, KeyError, zipfile.BadZipFile) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        sys.exit(1)
