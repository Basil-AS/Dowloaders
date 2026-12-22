import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

SCRIPT_PATH = Path(__file__).resolve().parent / "generate-release-sbom.py"
SPEC = importlib.util.spec_from_file_location("generate_release_sbom", SCRIPT_PATH)
assert SPEC and SPEC.loader
MOD = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MOD)


class ReleaseSbomTests(unittest.TestCase):
    def test_generates_spdx_sbom_and_sha256sums_for_release_artifacts(self):
        with tempfile.TemporaryDirectory() as tmp:
            dist = Path(tmp)
            version = json.loads((MOD.ROOT / "package.json").read_text(encoding="utf-8"))["version"]
            for part in ("chrome", "firefox", "sources"):
                (dist / f"forum-article-saver-{version}-{part}.zip").write_bytes(b"zip-" + part.encode())

            sbom_path, sums_path = MOD.generate(MOD.ROOT, dist)
            sbom = json.loads(sbom_path.read_text(encoding="utf-8"))
            self.assertEqual(sbom["spdxVersion"], "SPDX-2.3")
            self.assertEqual(sbom["dataLicense"], "CC0-1.0")
            self.assertEqual(sbom["SPDXID"], "SPDXRef-DOCUMENT")
            names = {pkg["name"] for pkg in sbom["packages"]}
            self.assertIn("forum-article-saver", names)
            self.assertIn("preact", names)
            self.assertIn("@toon-format/toon", names)
            # Ensure no local filesystem paths leak into SBOM.
            raw = sbom_path.read_text(encoding="utf-8")
            self.assertNotIn("/home/", raw)

            lines = sums_path.read_text(encoding="utf-8").strip().splitlines()
            self.assertEqual(len(lines), 4)
            for line in lines:
                digest, fname = line.split("  ", 1)
                self.assertEqual(len(digest), 64)
                self.assertTrue((dist / fname).is_file())


if __name__ == "__main__":
    unittest.main()
