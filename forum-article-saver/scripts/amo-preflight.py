#!/usr/bin/env python3
"""Read-only authenticated AMO v5 preflight and post-submit verification."""
import argparse
import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import Request, urlopen

GUID = "forum-article-saver@basil-as.github.io"
BASE = "https://addons.mozilla.org/api/v5/addons/addon/" + quote(GUID, safe="") + "/"
MAX_PAGES = 100


def b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def token() -> str:
    now = int(time.time())
    header = b64(b'{"alg":"HS256","typ":"JWT"}')
    payload = b64(json.dumps({
        "iss": os.environ["AMO_JWT_ISSUER"].strip(),
        "iat": now,
        "exp": now + 60,
        "jti": secrets.token_hex(16),
    }, separators=(",", ":")).encode())
    signing_input = f"{header}.{payload}"
    signature = hmac.new(
        os.environ["AMO_JWT_SECRET"].strip().encode(),
        signing_input.encode(), hashlib.sha256,
    ).digest()
    return f"{signing_input}.{b64(signature)}"


def _safe_error_detail(exc: HTTPError) -> str:
    try:
        raw = exc.read(512).decode("utf-8", errors="replace").strip()
    except Exception:
        return ""
    if not raw:
        return ""
    try:
        parsed = json.loads(raw)
        if isinstance(parsed, dict) and isinstance(parsed.get("detail"), str):
            return f" — {parsed['detail'][:200]}"
    except ValueError:
        pass
    ctype = (exc.headers.get("Content-Type") if exc.headers else "") or "unknown"
    return f" (non-JSON {ctype.split(';')[0].strip()})"


def get(path: str = "") -> dict:
    request = Request(BASE + path, headers={
        "Authorization": "JWT " + token(),
        "Accept": "application/json",
        "User-Agent": "Basil-AS-Forum-Article-Saver-CI",
    })
    endpoint = "versions" if path.startswith("versions") else "addon"
    try:
        with urlopen(request, timeout=30) as response:
            data = json.load(response)
    except HTTPError as exc:
        detail = _safe_error_detail(exc)
        raise RuntimeError(
            f"AMO API rejected {endpoint} request: HTTP {exc.code}{detail} (verify API credentials and add-on ownership)"
        ) from None
    except (URLError, TimeoutError) as exc:
        raise RuntimeError("AMO API unavailable: network/timeout error") from exc
    except (ValueError, UnicodeError) as exc:
        raise RuntimeError("AMO API did not return valid JSON") from exc
    if not isinstance(data, dict):
        raise RuntimeError("AMO API returned a non-object JSON response")
    return data


def numeric_version(version: str) -> tuple[int, int, int]:
    if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version):
        raise ValueError(f"Expected a numeric MAJOR.MINOR.PATCH version; got {version!r}")
    return tuple(map(int, version.split(".")))


def versions() -> list[dict]:
    result: list[dict] = []
    for page in range(1, MAX_PAGES + 1):
        data = get(f"versions/?filter=all_with_unlisted&page_size=100&page={page}")
        items = data.get("results")
        if not isinstance(items, list):
            raise RuntimeError("AMO versions API returned no results list")
        for item in items:
            if (
                not isinstance(item, dict)
                or not isinstance(item.get("version"), str)
                or item.get("channel") not in ("listed", "unlisted", "enterprise")
            ):
                raise RuntimeError("AMO versions API returned an unrecognized version record")
            result.append(item)
        nxt = data.get("next")
        if nxt is None:
            return result
        if not isinstance(nxt, str) or not nxt.startswith("https://addons.mozilla.org/api/v5/"):
            raise RuntimeError("AMO versions pagination returned an untrusted next URL")
    raise RuntimeError(f"AMO version history exceeds {MAX_PAGES} pages; refusing an incomplete check")


def classify(requested: str, all_versions: list[dict]) -> tuple[bool, str]:
    target = numeric_version(requested)
    for item in all_versions:
        if item["version"] != requested:
            continue
        if item["channel"] != "listed":
            raise RuntimeError(
                f"AMO version {requested} already exists in the {item['channel']} channel; choose a fresh version"
            )
        status = (item.get("file") or {}).get("status", "unknown")
        return False, f"AMO listed version {requested} already exists (file status: {status}); upload skipped."
    earlier_listed = [
        numeric_version(x["version"])
        for x in all_versions
        if x["channel"] == "listed" and re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", x["version"])
    ]
    if earlier_listed and target <= max(earlier_listed):
        latest = ".".join(map(str, max(earlier_listed)))
        raise RuntimeError(
            f"Version {requested} is not newer than the existing listed version {latest}; bump package version"
        )
    return True, f"AMO ownership and history verified: listed version {requested} is available for upload."


def write_summary(message: str, submit: bool | None = None) -> None:
    print(message, flush=True)
    if submit is not None and os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as file:
            file.write(f"submit={str(submit).lower()}\n")
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as file:
            file.write(message + "\n")


def check_addon() -> None:
    addon = get()
    if addon.get("guid") != GUID:
        raise RuntimeError("AMO add-on GUID mismatch: refusing to upload to a different extension")


def run(version: str, verify_submission: bool = False) -> None:
    numeric_version(version)
    if not all(os.environ.get(key) for key in ("AMO_JWT_ISSUER", "AMO_JWT_SECRET")):
        raise RuntimeError("Missing AMO_JWT_ISSUER or AMO_JWT_SECRET GitHub Actions secret")
    check_addon()
    if not verify_submission:
        can_submit, explanation = classify(version, versions())
        write_summary(explanation, can_submit)
        return
    for attempt in range(10):
        matches = [x for x in versions() if x["version"] == version]
        if matches:
            for item in matches:
                if item["channel"] != "listed":
                    raise RuntimeError("AMO returned this version on an unexpected channel")
                info = item.get("file") or {}
                write_summary(
                    f"AMO confirmed listed submission {version} (file status: {info.get('status', 'unknown')}). "
                    "Mozilla review/publication may still be pending."
                )
                return
        if attempt != 9:
            time.sleep(6)
    raise RuntimeError(
        f"web-ext completed but AMO versions API did not confirm {version}; check Developer Hub before retrying"
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--verify-submission", action="store_true")
    args = parser.parse_args()
    try:
        run(os.environ["VERSION"], args.verify_submission)
    except (RuntimeError, ValueError, KeyError) as exc:
        print(f"AMO preflight error: {exc}", file=sys.stderr)
        raise SystemExit(1) from None


if __name__ == "__main__":
    main()
