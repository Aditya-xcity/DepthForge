"""Run the real models once on the bundled sample images and store the raw outputs.

These .npz files power DEPTHFORGE_MODE=demo (no model weights needed). They are the unmodified
model outputs (float16) - calibration/normalisation are applied at request time.

    backend\\.venv\\Scripts\\python scripts\\precompute_samples.py
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from PIL import Image  # noqa: E402

from depthforge.depth import PRECOMPUTED_DIR, DepthEngine, save_precomputed, sha256_bytes  # noqa: E402

MAX_SIDE = 768


def main() -> None:
    engine = DepthEngine(mode="cpu")
    manifest = json.loads((ROOT / "samples" / "samples.json").read_text(encoding="utf-8"))
    for s in manifest:
        path = ROOT / "samples" / s["file"]
        raw_bytes = path.read_bytes()
        h = sha256_bytes(raw_bytes)
        img = Image.open(path).convert("RGB")
        for model in ("relative", "metric"):
            out = PRECOMPUTED_DIR / f"{h[:16]}_{model}.npz"
            if out.exists() and "--force" not in sys.argv:
                print(f"{s['id']:>14} {model:>8} exists, skipped (use --force)")
                continue
            r = engine.estimate(img, h, model, MAX_SIDE)
            save_precomputed(out, r.depth)
            print(f"{s['id']:>14} {model:>8} shape={r.depth.shape} "
                  f"range=[{r.depth.min():.3f},{r.depth.max():.3f}] {r.inference_ms:.0f} ms -> {out.name}")


if __name__ == "__main__":
    main()
