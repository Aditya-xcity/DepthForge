"""Download CC0 sample photos from Wikimedia Commons and record their licence metadata.

Writes samples/public/<id>.jpg (<=1600 px wide thumbnail served by Commons) and
samples/public/ATTRIBUTION.json. Licence fields come from the Commons API at download time;
re-check the file page before redistribution.
"""
import json
import re
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "samples" / "public"
UA = {"User-Agent": "DepthForge-sample-fetch/0.1 (open-source research project)"}

SAMPLES = [
    ("rural-living-room", "Living room of a typical rural house in northeast Brazil.jpg", "indoor",
     "Living room, rural house (Brazil)"),
    ("study-room", "Abbotsford House Study Room.jpg", "indoor", "Study room, Abbotsford House"),
    ("tree-lined-street", "20250318 181205 street trees in Renhuagong 3rd Road.jpg", "outdoor",
     "Tree-lined street (outdoor)"),
]


def api(title: str) -> dict:
    p = {"action": "query", "titles": "File:" + title, "prop": "imageinfo", "iiprop": "url|size|extmetadata",
         "format": "json"}
    req = urllib.request.Request("https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode(p), headers=UA)
    page = next(iter(json.load(urllib.request.urlopen(req))["query"]["pages"].values()))
    return page["imageinfo"][0]


def text(html: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", html or "")).strip()


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    manifest = []
    for sid, title, scene, label in SAMPLES:
        info = api(title)
        m = info["extmetadata"]
        lic = m.get("LicenseShortName", {}).get("value", "")
        if lic != "CC0":
            raise SystemExit(f"{title}: licence is {lic!r}, expected CC0; refusing to use it")
        url = "https://commons.wikimedia.org/wiki/Special:FilePath/" + urllib.parse.quote(title) + "?width=1600"
        data = urllib.request.urlopen(urllib.request.Request(url, headers=UA)).read()
        (OUT / f"{sid}.jpg").write_bytes(data)
        manifest.append({
            "id": sid, "title": label, "scene_type": scene, "file": f"public/{sid}.jpg",
            "commons_title": "File:" + title, "source_url": info["descriptionurl"] if "descriptionurl" in info else
            "https://commons.wikimedia.org/wiki/File:" + urllib.parse.quote(title.replace(" ", "_")),
            "author": text(m.get("Artist", {}).get("value", "")), "license": lic,
            "license_url": m.get("LicenseUrl", {}).get("value", ""),
            "original_size": [info["width"], info["height"]], "downloaded_bytes": len(data),
        })
        print(sid, len(data) // 1024, "KB", lic, "|", manifest[-1]["author"][:40])
    (OUT / "ATTRIBUTION.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__":
    main()
