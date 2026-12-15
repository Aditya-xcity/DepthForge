"""Measure real end-to-end API timings against a running backend (CPU mode).

    python scripts/bench_api.py http://127.0.0.1:8001
"""
import json
import sys
import time
import urllib.request
import uuid
from pathlib import Path

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000"
ROOT = Path(__file__).resolve().parents[1]


def call(method, path, body=None, headers=None):
    req = urllib.request.Request(BASE + path, data=body, method=method, headers=headers or {})
    t = time.perf_counter()
    with urllib.request.urlopen(req) as r:
        data = r.read()
    return data, (time.perf_counter() - t) * 1000


def upload(path: Path, scene: str):
    b = uuid.uuid4().hex
    body = (f"--{b}\r\nContent-Disposition: form-data; name=\"scene_type\"\r\n\r\n{scene}\r\n"
            f"--{b}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{path.name}\"\r\n"
            f"Content-Type: image/jpeg\r\n\r\n").encode() + path.read_bytes() + f"\r\n--{b}--\r\n".encode()
    data, ms = call("POST", "/api/images", body, {"Content-Type": f"multipart/form-data; boundary={b}"})
    return json.loads(data), ms


def recon(image_id, **kw):
    body = json.dumps({"image_id": image_id, **kw}).encode()
    data, ms = call("POST", "/api/reconstructions", body, {"Content-Type": "application/json"})
    return json.loads(data), ms


rows = []
for fname, scene in [("public/study-room.jpg", "indoor"), ("public/tree-lined-street.jpg", "outdoor")]:
    img, up_ms = upload(ROOT / "samples" / fname, scene)
    print(f"\n{fname}: upload {up_ms:.0f} ms, stored {img['width']}x{img['height']} (orig {img['original_size']})")
    for model in ("metric", "relative"):
        for label, kw in [("cold/first", dict(max_side=768)), ("same depth, FOV 60", dict(max_side=768, fov=60)),
                          ("same depth, stride 1", dict(max_side=768, step=1))]:
            s, ms = recon(img["image_id"], model=model, scene_type=scene, step=kw.pop("step", 2), **kw)
            t = s["timings"]
            print(f"  {model:8} {label:22} wall {ms:7.0f} ms | inference {t['inference_ms']:7.0f} | recon {t['reconstruction_ms']:6.0f} | "
                  f"cache={t['depth_cache_hit']} | mesh {s['mesh']['vertex_count']:,}v/{s['mesh']['face_count']:,}f | "
                  f"bbox {s['bbox']['width']:.2f}x{s['bbox']['height']:.2f}x{s['bbox']['depth']:.2f} {s['bbox']['unit']}")
            rows.append({"image": fname, "model": model, "case": label, "wall_ms": ms, **t})
    s, _ = recon(img["image_id"], model="metric", scene_type=scene, max_side=1280, step=4)
    print(f"  metric   max_side=1280 (new size)   inference {s['timings']['inference_ms']:.0f} ms")
    g, ms = call("GET", f"/api/reconstructions/{s['reconstruction_id']}/geometry?kind=mesh&max_points=50000")
    print(f"  geometry fetch (50k budget): {ms:.0f} ms, {len(g)/1e6:.2f} MB")
    d, ms = call("GET", f"/api/reconstructions/{s['reconstruction_id']}/download?kind=mesh&format=glb&step=1")
    print(f"  full-density mesh GLB export (stride 1): {ms:.0f} ms, {len(d)/1e6:.1f} MB")
print("\n" + json.dumps(rows[:1]))
