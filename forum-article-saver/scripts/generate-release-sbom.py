#!/usr/bin/env python3
"""Generate SPDX 2.3 SBOM and SHA256SUMS.txt for Forum & Article Saver release artifacts."""
import base64
import datetime
import hashlib
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"


def spdx_id(raw: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9.-]+", "-", raw).strip("-")
    return f"SPDXRef-Package-{cleaned or 'pkg'}"


def sri_to_sha512(integrity: str) -> str | None:
    if not isinstance(integrity, str) or not integrity.startswith("sha512-"):
        return None
    try:
        return base64.b64decode(integrity.split("-", 1)[1]).hex()
    except Exception:
        return None


def build_sbom(root: Path = ROOT) -> dict:
    pkg = json.loads((root / "package.json").read_text(encoding="utf-8"))
    lock = json.loads((root / "package-lock.json").read_text(encoding="utf-8"))
    version = pkg["version"]
    created = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    packages: list[dict] = [
        {
            "name": pkg["name"],
            "SPDXID": "SPDXRef-Package-root",
            "versionInfo": version,
            "downloadLocation": f"https://github.com/Basil-AS/Dowloaders/releases/tag/fas-v{version}",
            "filesAnalyzed": False,
            "licenseConcluded": "NOASSERTION",
            "licenseDeclared": "NOASSERTION",
            "copyrightText": "NOASSERTION",
        }
    ]
    relationships: list[dict] = [
        {
            "spdxElementId": "SPDXRef-DOCUMENT",
            "relationshipType": "DESCRIBES",
            "relatedSpdxElement": "SPDXRef-Package-root",
        }
    ]

    seen_ids: set[str] = {"SPDXRef-Package-root"}
    for pkg_path, meta in sorted(lock.get("packages", {}).items()):
        if not pkg_path or meta.get("dev"):
            continue
        name = meta.get("name") or pkg_path.split("node_modules/")[-1]
        ver = meta.get("version") or "0.0.0"
        base_id = spdx_id(f"{name}-{ver}")
        unique_id = base_id
        suffix = 1
        while unique_id in seen_ids:
            suffix += 1
            unique_id = f"{base_id}-{suffix}"
        seen_ids.add(unique_id)

        entry: dict = {
            "name": name,
            "SPDXID": unique_id,
            "versionInfo": ver,
            "downloadLocation": meta.get("resolved") or "NOASSERTION",
            "filesAnalyzed": False,
            "licenseConcluded": meta.get("license") or "NOASSERTION",
            "licenseDeclared": meta.get("license") or "NOASSERTION",
            "copyrightText": "NOASSERTION",
        }
        sha512 = sri_to_sha512(meta.get("integrity", ""))
        if sha512:
            entry["checksums"] = [{"algorithm": "SHA512", "checksumValue": sha512}]
        packages.append(entry)
        relationships.append(
            {
                "spdxElementId": "SPDXRef-Package-root",
                "relationshipType": "DEPENDS_ON",
                "relatedSpdxElement": unique_id,
            }
        )

    return {
        "spdxVersion": "SPDX-2.3",
        "dataLicense": "CC0-1.0",
        "SPDXID": "SPDXRef-DOCUMENT",
        "name": f"{pkg['name']}-{version}",
        "documentNamespace": f"https://github.com/Basil-AS/Dowloaders/releases/tag/fas-v{version}#spdx",
        "creationInfo": {
            "created": created,
            "creators": ["Tool: generate-release-sbom.py"],
        },
        "packages": packages,
        "relationships": relationships,
    }


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def generate(root: Path = ROOT, dist: Path = DIST) -> tuple[Path, Path]:
    dist.mkdir(parents=True, exist_ok=True)
    sbom = build_sbom(root)
    version = json.loads((root / "package.json").read_text(encoding="utf-8"))["version"]
    sbom_path = dist / f"forum-article-saver-{version}-sbom.spdx.json"
    sbom_path.write_text(json.dumps(sbom, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    artifacts = [
        f"forum-article-saver-{version}-chrome.zip",
        f"forum-article-saver-{version}-firefox.zip",
        f"forum-article-saver-{version}-sources.zip",
        sbom_path.name,
    ]
    lines: list[str] = []
    for name in artifacts:
        target = dist / name
        if not target.is_file() or target.stat().st_size == 0:
            raise RuntimeError(f"Missing or empty release artifact: {target}")
        lines.append(f"{sha256_file(target)}  {name}")

    sums_path = dist / "SHA256SUMS.txt"
    sums_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"OK {sbom_path.name}: {len(sbom['packages'])} packages")
    print(f"OK {sums_path.name}: {len(lines)} checksums")
    return sbom_path, sums_path


if __name__ == "__main__":
    generate()
