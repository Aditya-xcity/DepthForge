"""Build the data for the static (GitHub Pages) demo from the REAL precomputed model outputs.

For every `public: true` sample it writes, under frontend/public/demo/<id>/ :
  image.jpg                 display image (<=1024 px long side)
  thumb.jpg                 480 px thumbnail
  depth_<model>.png         raw model depth, quantised to uint16 over [min, max] and packed into R (high byte)
                            and G (low byte) so a browser canvas can decode it losslessly
  depthvis_<model>.jpg      colourised depth (same algorithm as the backend's depth.png; scale-invariant)
and frontend/public/demo/manifest.json (sizes, ranges, attribution) and parity.json (reference
vertex/face counts computed by the Python engine from the *decoded* PNG, used to validate the TS port).
"""
import json
import os
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
os.environ["DEPTHFORGE_MODE"] = "demo"
from depthforge.config import CALIBRATION_FACTOR  # noqa: E402
from depthforge.depth import PRECOMPUTED_DIR, sha256_bytes  # noqa: E402
from depthforge.geometry import apply_calibration, normalize_depth, relative_to_distance  # noqa: E402
from depthforge.meshing import build_geometry  # noqa: E402

OUT = ROOT / "frontend" / "public" / "demo"
PARITY_CASES = [
    dict(fov=75.0, step=4, max_rel_jump=0.08, grazing_deg=None),
    dict(fov=60.0, step=2, max_rel_jump=0.04, grazing_deg=None),
    dict(fov=90.0, step=3, max_rel_jump=0.08, grazing_deg=80.0),
    dict(fov=75.0, step=4, max_rel_jump=None, grazing_deg=None),
]


def pack(depth: np.ndarray):
    lo, hi = float(depth.min()), float(depth.max())
    q = np.round((depth - lo) / max(hi - lo, 1e-12) * 65535).astype(np.uint16)
    rgb = np.zeros((*depth.shape, 3), np.uint8)
    rgb[..., 0], rgb[..., 1] = q >> 8, q & 255
    return rgb, lo, hi


def unpack(png: Path, lo: float, hi: float) -> np.ndarray:
    a = np.asarray(Image.open(png).convert("RGB")).astype(np.uint32)
    return (((a[..., 0] << 8) | a[..., 1]).astype(np.float32) / 65535.0) * (hi - lo) + lo


def depthvis(d: np.ndarray) -> np.ndarray:
    lo, hi = np.percentile(d, [1, 99])
    near = 1.0 - np.clip((d - lo) / max(hi - lo, 1e-9), 0, 1)
    return np.ascontiguousarray(cv2.applyColorMap((near * 255).astype(np.uint8), cv2.COLORMAP_INFERNO)[:, :, ::-1])


def main() -> None:
    samples = json.loads((ROOT / "samples" / "samples.json").read_text(encoding="utf-8"))
    attribution = {a["id"]: a for a in json.loads((ROOT / "samples" / "public" / "ATTRIBUTION.json").read_text(encoding="utf-8"))}
    manifest, parity = [], []
    for s in [x for x in samples if x.get("public")]:
        d = OUT / s["id"]
        d.mkdir(parents=True, exist_ok=True)
        src = ROOT / "samples" / s["file"]
        h = sha256_bytes(src.read_bytes())
        img = Image.open(src).convert("RGB")
        disp = img.copy()
        disp.thumbnail((1024, 1024), Image.LANCZOS)
        disp.save(d / "image.jpg", quality=84, optimize=True)
        th = img.copy()
        th.thumbnail((480, 480), Image.LANCZOS)
        th.save(d / "thumb.jpg", quality=80, optimize=True)
        entry = {"id": s["id"], "title": s["title"], "scene_type": s["scene_type"], "image": f"demo/{s['id']}/image.jpg",
                 "thumb": f"demo/{s['id']}/thumb.jpg", "attribution": attribution[s["id"]], "models": {}}
        for model in ("relative", "metric"):
            with np.load(PRECOMPUTED_DIR / f"{h[:16]}_{model}.npz") as z:
                depth = z["depth"].astype(np.float32)
            rgb, lo, hi = pack(depth)
            Image.fromarray(rgb).save(d / f"depth_{model}.png", optimize=True)
            Image.fromarray(depthvis(depth)).save(d / f"depthvis_{model}.jpg", quality=82)
            entry["models"][model] = {"file": f"demo/{s['id']}/depth_{model}.png", "vis": f"demo/{s['id']}/depthvis_{model}.jpg",
                                      "min": lo, "max": hi, "width": depth.shape[1], "height": depth.shape[0]}
            # parity references from the quantised data the browser will actually decode
            dq = unpack(d / f"depth_{model}.png", lo, hi)
            rgbimg = np.asarray(img.resize((depth.shape[1], depth.shape[0]), Image.LANCZOS))
            for calibrated in ([False, True] if model == "metric" else [False]):
                dd = relative_to_distance(normalize_depth(dq), 0.5) if model == "relative" else dq
                if calibrated:
                    dd = apply_calibration(dd, CALIBRATION_FACTOR)
                for c in PARITY_CASES:
                    gm = build_geometry(dd, rgbimg, c["fov"], c["step"], mesh=True, max_rel_jump=c["max_rel_jump"], grazing_deg=c["grazing_deg"])
                    gp = build_geometry(dd, rgbimg, c["fov"], c["step"], mesh=False, max_rel_jump=c["max_rel_jump"], grazing_deg=c["grazing_deg"])
                    parity.append({"sample": s["id"], "model": model, "calibrated": calibrated, **c, "mesh_vertices": gm.vertex_count,
                                   "mesh_faces": gm.face_count, "points": gp.vertex_count,
                                   "extents": [round(x, 4) for x in gm.extents()]})
        manifest.append(entry)
        print(s["id"], "ok")
    (OUT / "manifest.json").write_text(json.dumps({"calibration_factor": CALIBRATION_FACTOR, "samples": manifest}, indent=1, ensure_ascii=False), encoding="utf-8")
    (OUT / "parity.json").write_text(json.dumps(parity, indent=1), encoding="utf-8")
    total = sum(p.stat().st_size for p in OUT.rglob("*") if p.is_file())
    print(f"demo data: {total/1e6:.2f} MB, {len(parity)} parity cases")


if __name__ == "__main__":
    main()
