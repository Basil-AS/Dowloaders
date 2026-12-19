#!/usr/bin/env python3
"""Verify all three WXT release archives before publishing them in GitHub."""
import json
from pathlib import Path
from zipfile import ZipFile

root = Path(__file__).resolve().parents[1]
version = json.loads((root / "package.json").read_text(encoding="utf-8"))["version"]


def verify(part: str) -> None:
    filename = f"forum-article-saver-{version}-{part}.zip"
    path = root / "dist" / filename
    if not path.is_file() or path.stat().st_size == 0:
        raise RuntimeError(f"Missing or empty: {path}")
    with ZipFile(path) as archive:
        corrupt = archive.testzip()
        if corrupt:
            raise RuntimeError(f"{filename}: corrupt member {corrupt}")
        names = set(archive.namelist())
        if part == "sources":
            required = {"package.json", "package-lock.json", "BUILD.md", "wxt.config.ts",
                        "third_party/chatgpt-export.LICENSE", "third_party/gitingest.LICENSE"}
            missing = required - names
            if missing:
                raise RuntimeError(f"{filename}: missing source files: {sorted(missing)}")
            metadata = json.loads(archive.read("package.json"))
        else:
            if "manifest.json" not in names:
                raise RuntimeError(f"{filename}: missing manifest.json")
            metadata = json.loads(archive.read("manifest.json"))
            if not any(name.endswith(".js") for name in names):
                raise RuntimeError(f"{filename}: missing JavaScript bundles")
        if part != "sources":
            if metadata.get("default_locale") != "en":
                raise RuntimeError(f"{filename}: missing default_locale=en")
            if metadata.get("name") != "__MSG_extensionName__":
                raise RuntimeError(f"{filename}: manifest name is not localized")
            if metadata.get("description") != "__MSG_extensionDescription__":
                raise RuntimeError(f"{filename}: manifest description is not localized")
            for locale in ("en", "ru"):
                locale_path = f"_locales/{locale}/messages.json"
                if locale_path not in names:
                    raise RuntimeError(f"{filename}: missing {locale_path}")
                messages = json.loads(archive.read(locale_path))
                for key, limit in (("extensionName", 45), ("extensionDescription", 132)):
                    value = messages.get(key, {}).get("message", "")
                    # Chrome validates UTF-16 code units, the same as JavaScript String.length.
                    length = len(value.encode("utf-16-le")) // 2
                    if not value.strip() or length > limit:
                        raise RuntimeError(
                            f"{filename}: {locale} {key} has {length} characters (max {limit})"
                        )
        if metadata.get("version") != version:
            raise RuntimeError(
                f"{filename}: bundled version {metadata.get('version')!r} != {version!r}"
            )
        print(f"OK {filename}: {path.stat().st_size} bytes, {len(names)} members")


for part_name in ("chrome", "firefox", "sources"):
    verify(part_name)
