"""Guards for what may be published via GitHub Pages (docs/)."""
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SAMPLES = json.loads((ROOT / "samples" / "samples.json").read_text(encoding="utf-8"))
ATTR = {a["id"]: a for a in json.loads((ROOT / "samples" / "public" / "ATTRIBUTION.json").read_text(encoding="utf-8"))}


def test_every_public_sample_is_cc0_with_attribution():
    public = [s for s in SAMPLES if s.get("public")]
    assert public, "static demo needs at least one public sample"
    for s in public:
        a = ATTR[s["id"]]
        assert a["license"] == "CC0" and a["author"] and a["source_url"].startswith("https://commons.wikimedia.org/")
        assert (ROOT / "samples" / s["file"]).exists()


def test_private_samples_never_appear_under_docs_or_public_demo_data():
    local = ROOT / "samples" / "samples.local.json"
    entries = SAMPLES + (json.loads(local.read_text(encoding="utf-8")) if local.exists() else [])
    private = [ROOT / "samples" / s["file"] for s in entries if not s.get("public")]
    bad_hashes = [p.stem for p in private]
    bad_names = {p.name.lower() for p in private} | {"cozy", "lakeside"}
    digests = {hashlib.sha256(p.read_bytes()).hexdigest() for p in private if p.exists()}
    scanned = 0
    for base in (ROOT / "docs", ROOT / "frontend" / "public" / "demo"):
        for f in base.rglob("*"):
            if not f.is_file():
                continue
            scanned += 1
            assert not any(n in f.name.lower() for n in bad_names), f"private asset name in published tree: {f}"
            if f.suffix.lower() in {".png", ".jpg", ".jpeg", ".pdf"}:
                assert hashlib.sha256(f.read_bytes()).hexdigest() not in digests, f"private image published: {f}"
    assert scanned > 10


def test_manifest_tracked_in_git_is_public_only():
    assert all(s.get("public") for s in SAMPLES), "samples.json is committed; private entries belong in samples.local.json"


def test_no_large_or_forbidden_files_in_pages_tree():
    forbidden = {".safetensors", ".pth", ".pt", ".ipynb", ".npz"}
    total = 0
    for f in (ROOT / "docs").rglob("*"):
        if f.is_file():
            assert f.suffix.lower() not in forbidden, f"forbidden file type in docs/: {f}"
            assert f.stat().st_size < 25 * 1024 * 1024, f"file too large for GitHub (soft limit): {f}"
            total += f.stat().st_size
    assert total < 50 * 1024 * 1024, "docs/ is unexpectedly large (GitHub Pages recommends < 1 GB; we stay far smaller)"
