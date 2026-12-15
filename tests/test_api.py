import io
import json
import struct

import numpy as np
import pytest
import trimesh
from fastapi.testclient import TestClient
from PIL import Image

from depthforge.api import app

client = TestClient(app)


def load_sample(sample_id):
    r = client.post(f"/api/samples/{sample_id}/load")
    assert r.status_code == 200, r.text
    return r.json()


def parse_geometry(content: bytes):
    (hl,) = struct.unpack_from("<I", content, 0)
    head = json.loads(content[4:4 + hl])
    off = 4 + hl
    n, f = head["vertexCount"], head["faceCount"]
    pos = np.frombuffer(content, "<f4", n * 3, off).reshape(-1, 3)
    off += n * 12
    col = np.frombuffer(content, np.uint8, n * 3, off).reshape(-1, 3)
    off += n * 3 + ((-n * 3) % 4)
    idx = np.frombuffer(content, "<u4", f * 3, off).reshape(-1, 3) if f else None
    return head, pos, col, idx


def test_health_and_models():
    h = client.get("/api/health").json()
    assert h["status"] == "ok" and h["mode"] == "demo" and h["loaded_models"] == []
    m = client.get("/api/models").json()
    assert {x["key"] for x in m["models"]} == {"relative", "metric"}
    assert m["calibration"]["factor"] == pytest.approx(0.86700934)
    assert m["calibration"]["domain"] == "indoor"


def test_samples_listing():
    s = client.get("/api/samples").json()
    ids = {x["id"] for x in s}
    assert {"rural-living-room", "study-room", "tree-lined-street"} <= ids  # private local samples may add more
    public = {x["id"] for x in s if x["public"]}
    assert public == {"rural-living-room", "study-room", "tree-lined-street"}  # only CC0 samples are publishable
    assert client.get(s[0]["image_url"]).headers["content-type"] == "image/jpeg"
    assert client.get("/api/samples/nope/image").status_code == 404


@pytest.mark.parametrize("sample", ["rural-living-room", "study-room", "tree-lined-street"])
@pytest.mark.parametrize("model", ["relative", "metric"])
def test_reconstruct_both_samples_both_models(sample, model):
    img = load_sample(sample)
    r = client.post("/api/reconstructions", json={
        "image_id": img["image_id"], "model": model, "scene_type": img["scene_type"], "step": 4})
    assert r.status_code == 200, r.text
    s = r.json()
    assert s["mesh"]["vertex_count"] > 1000 and s["mesh"]["face_count"] > 1000
    assert s["points"]["count"] >= s["mesh"]["vertex_count"] * 0.9
    assert s["timings"]["reconstruction_ms"] >= 0 and "inference_ms" in s["timings"]
    assert s["bbox"]["width"] > 0 and s["bbox"]["unit"] == ("m" if model == "metric" else "arbitrary")
    assert s["model"]["hf_repo"].startswith("depth-anything/")
    # binary geometry for the viewer
    for kind in ("points", "mesh"):
        g = client.get(f"/api/reconstructions/{s['reconstruction_id']}/geometry?kind={kind}")
        assert g.status_code == 200
        head, pos, col, idx = parse_geometry(g.content)
        assert len(pos) == head["vertexCount"] > 0 and np.isfinite(pos).all()
        assert (idx is not None) == (kind == "mesh")
        if idx is not None:
            assert idx.max() < len(pos)


def test_calibration_applied_indoor_and_never_silently_for_outdoor():
    ind = load_sample("study-room")
    on = client.post("/api/reconstructions", json={"image_id": ind["image_id"], "calibrated": True}).json()
    off = client.post("/api/reconstructions", json={"image_id": ind["image_id"], "calibrated": False}).json()
    assert on["calibration"]["applied"] and on["calibration"]["factor"] == pytest.approx(0.86700934)
    assert not off["calibration"]["applied"]
    assert on["depth"]["max"] == pytest.approx(off["depth"]["max"] * 0.86700934, rel=1e-4)
    assert on["bbox"]["depth"] < off["bbox"]["depth"]

    out = load_sample("tree-lined-street")
    r = client.post("/api/reconstructions", json={
        "image_id": out["image_id"], "calibrated": True, "scene_type": "outdoor"}).json()
    assert r["calibration"]["requested"] and not r["calibration"]["applied"]
    assert any("Calibration NOT applied" in w for w in r["warnings"])
    assert any("outdoor" in w for w in r["warnings"])


def test_calibration_ignored_for_relative_model_with_warning():
    img = load_sample("study-room")
    r = client.post("/api/reconstructions", json={"image_id": img["image_id"], "model": "relative",
                                                  "calibrated": True}).json()
    assert not r["calibration"]["applied"] and r["warnings"]


def test_changing_visual_settings_does_not_rerun_inference():
    img = load_sample("study-room")
    a = client.post("/api/reconstructions", json={"image_id": img["image_id"], "fov": 60}).json()
    b = client.post("/api/reconstructions", json={"image_id": img["image_id"], "fov": 90, "step": 8,
                                                  "max_rel_jump": 0.2}).json()
    assert b["timings"]["depth_cache_hit"] is True
    assert b["bbox"]["width"] > a["bbox"]["width"]  # wider FOV -> wider scene
    assert b["mesh"]["vertex_count"] < a["mesh"]["vertex_count"]


def test_adaptive_preview_budget_and_full_export_density():
    img = load_sample("study-room")
    s = client.post("/api/reconstructions", json={"image_id": img["image_id"], "step": 1}).json()
    rid = s["reconstruction_id"]
    g = client.get(f"/api/reconstructions/{rid}/geometry?kind=points&max_points=20000")
    head, *_ = parse_geometry(g.content)
    assert head["vertexCount"] <= 20000 * 1.2
    assert int(g.headers["x-preview-step"]) > 1
    full = client.get(f"/api/reconstructions/{rid}/download?kind=points&format=ply")
    m = trimesh.load(io.BytesIO(full.content), file_type="ply")
    assert len(m.vertices) == s["points"]["count"] > 100_000  # export keeps full density


def test_downloads_ply_and_glb():
    img = load_sample("study-room")
    s = client.post("/api/reconstructions", json={"image_id": img["image_id"], "step": 6}).json()
    rid = s["reconstruction_id"]
    for kind in ("mesh", "points"):
        ply = client.get(f"/api/reconstructions/{rid}/download?kind={kind}&format=ply")
        assert ply.status_code == 200 and "attachment" in ply.headers["content-disposition"]
        m = trimesh.load(io.BytesIO(ply.content), file_type="ply", process=False)
        assert len(m.vertices) == s["mesh" if kind == "mesh" else "points"].get(
            "vertex_count" if kind == "mesh" else "count")
        glb = client.get(f"/api/reconstructions/{rid}/download?kind={kind}&format=glb")
        assert glb.content[:4] == b"glTF"
    assert client.get(f"/api/reconstructions/{rid}").json()["reconstruction_id"] == rid


def test_depth_endpoint_and_png():
    img = load_sample("study-room")
    d = client.post("/api/depth", json={"image_id": img["image_id"], "model": "metric"}).json()
    assert d["depth"]["unit"] == "m" and d["depth"]["min"] < d["depth"]["max"]
    png = client.get(d["depth_url"])
    assert png.headers["content-type"] == "image/png"
    assert Image.open(io.BytesIO(png.content)).size == (768, 512)


# ------------------------------------------------------------------ validation ---
def _png_bytes(size=(32, 32), fmt="PNG"):
    b = io.BytesIO()
    Image.new("RGB", size, (10, 120, 200)).save(b, fmt)
    return b.getvalue()


def test_upload_rejects_non_image_and_bad_formats():
    r = client.post("/api/images", files={"file": ("x.png", b"not an image", "image/png")})
    assert r.status_code == 422 and "not a readable image" in r.json()["detail"]
    r = client.post("/api/images", files={"file": ("x.gif", _png_bytes(fmt="GIF"), "image/gif")})
    assert r.status_code == 422 and "unsupported format" in r.json()["detail"]
    r = client.post("/api/images", files={"file": ("x.txt", b"", "text/plain")})
    assert r.status_code == 422


def test_upload_rejects_oversize(monkeypatch):
    from depthforge import config, pipeline

    monkeypatch.setattr(pipeline, "LIMITS", config.Limits(max_upload_bytes=1000))
    noise = np.random.default_rng(0).integers(0, 255, (64, 64, 3), dtype=np.uint8)
    b = io.BytesIO()
    Image.fromarray(noise).save(b, "PNG")
    assert len(b.getvalue()) > 1000  # incompressible, so genuinely over the patched limit
    r = client.post("/api/images", files={"file": ("big.png", b.getvalue(), "image/png")})
    assert r.status_code == 422 and "limit" in r.json()["detail"]


def test_valid_upload_then_demo_mode_refuses_inference_on_unknown_image():
    r = client.post("/api/images", files={"file": ("mine.png", _png_bytes((64, 48)), "image/png")},
                    data={"scene_type": "indoor"})
    assert r.status_code == 200
    up = r.json()
    assert (up["width"], up["height"]) == (64, 48)
    assert client.get(up["preview_url"]).status_code == 200
    rr = client.post("/api/reconstructions", json={"image_id": up["image_id"]})
    assert rr.status_code == 503 and "Demo mode" in rr.json()["detail"]


@pytest.mark.parametrize("patch", [
    {"fov": 0.5}, {"fov": 400}, {"step": 0}, {"step": 99}, {"max_side": 10}, {"max_side": 99999},
    {"max_rel_jump": -1}, {"model": "huge"}, {"scene_type": "moon"}, {"relative_offset": 0},
    {"grazing_deg": 1},
])
def test_parameter_validation_returns_422(patch):
    img = load_sample("study-room")
    r = client.post("/api/reconstructions", json={"image_id": img["image_id"], **patch})
    assert r.status_code == 422


def test_unknown_ids_404():
    assert client.post("/api/reconstructions", json={"image_id": "nope"}).status_code == 404
    assert client.get("/api/reconstructions/nope/geometry").status_code == 404
    assert client.get("/api/reconstructions/nope/download").status_code == 404
    assert client.get("/api/images/nope/preview.jpg").status_code == 404
    img = load_sample("study-room")
    s = client.post("/api/reconstructions", json={"image_id": img["image_id"]}).json()
    assert client.get(f"/api/reconstructions/{s['reconstruction_id']}/download?format=obj").status_code == 422


def test_exif_orientation_is_applied_on_upload():
    img = Image.new("RGB", (64, 32), (200, 30, 30))
    exif = Image.Exif()
    exif[0x0112] = 6  # rotate 90 deg CW when displayed
    b = io.BytesIO()
    img.save(b, "JPEG", exif=exif)
    r = client.post("/api/images", files={"file": ("phone.jpg", b.getvalue(), "image/jpeg")})
    assert r.status_code == 200
    up = r.json()
    assert (up["width"], up["height"]) == (32, 64)  # upright, not the raw 64x32 sensor layout
