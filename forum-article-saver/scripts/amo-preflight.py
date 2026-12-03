#!/usr/bin/env python3
"""Read-only AMO preflight for an existing listed Firefox extension."""
import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

BASE = "https://addons.mozilla.org/api/v5/addons/addon/forum-article-saver/"
GUID = "forum-article-saver@basil-as.github.io"


def b64(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def token():
    now = int(time.time())
    header = b64(b'{"alg":"HS256","typ":"JWT"}')
    payload = b64(json.dumps({
        "iss": os.environ["AMO_JWT_ISSUER"],
        "iat": now,
        "exp": now + 60,
        "jti": secrets.token_hex(16),
    }, separators=(",", ":")).encode())
    message = f"{header}.{payload}"
    signature = hmac.new(
        os.environ["AMO_JWT_SECRET"].encode(), message.encode(), hashlib.sha256
    ).digest()
    return f"{message}.{b64(signature)}"


def get(path=""):
    request = Request(BASE + path, headers={
        "Authorization": "JWT " + token(),
        "Accept": "application/json",
        "User-Agent": "Dowloaders-FAS-GitHub-Actions",
    })
    try:
        with urlopen(request, timeout=30) as response:
            return json.load(response)
    except HTTPError as exc:
        raise SystemExit(f"AMO preflight failed: HTTP {exc.code}") from None
    except URLError:
        raise SystemExit("AMO preflight failed: network error") from None


def output(submit, message):
    print(message)
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as file:
        file.write(f"submit={str(submit).lower()}\n")
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as file:
        file.write(message + "\n")


def main():
    if not all(os.environ.get(key) for key in ("AMO_JWT_ISSUER", "AMO_JWT_SECRET")):
        raise SystemExit("Missing AMO_JWT_ISSUER or AMO_JWT_SECRET repository secret")
    version = os.environ["VERSION"]
    if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version):
        raise SystemExit("Expected a numeric MAJOR.MINOR.PATCH version")
    addon = get()
    if addon.get("guid") != GUID:
        raise SystemExit("AMO add-on GUID does not match the repository manifest")

    # This filter requires developer permissions; it includes pending versions
    # and detects collisions with versions previously signed as unlisted.
    page = 1
    while True:
        data = get(f"versions/?filter=all_with_unlisted&page={page}")
        for item in data["results"]:
            if item["version"] == version:
                if item["channel"] != "listed":
                    raise SystemExit(f"AMO version {version} already exists in a non-listed channel; bump the version")
                status = (item.get("file") or {}).get("status", "unknown")
                output(False, f"AMO listed version {version} already exists (file status: {status}); no upload.")
                return
        if not data["next"]:
            break
        page += 1
    output(True, f"AMO ownership verified; listed version {version} is not present and can be submitted.")


if __name__ == "__main__":
    main()
