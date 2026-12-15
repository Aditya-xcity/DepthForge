"""FastAPI application. Run from `backend/`:  uvicorn depthforge.api:app --port 8000"""
from __future__ import annotations

import io
import json
import struct
import threading
import uuid
from collections import OrderedDict
from typing import Literal

import cv2
import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from fastapi.staticfiles import StaticFiles
from PIL import Image
from pydantic import BaseModel, Field

from . import __version__
from .config import CALIBRATION_DOMAIN, CALIBRATION_FACTOR, LIMITS, MODELS, REPO_ROOT
from .depth import DepthEngine, DepthUnavailable
from .exporters import to_glb_bytes, to_ply_bytes
from .meshing import Geometry
from .pipeline import ImageStore, ReconParams, Reconstructor, StoredImage, make_stored_image, resolve_depth

SceneType = Literal["indoor", "outdoor", "unknown"]
ModelKey = Literal["relative", "metric"]

app = FastAPI(title="DepthForge API", version=__version__,
              description="Monocular depth estimation and single-image 3D reconstruction.")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition"],
)

engine = DepthEngine()
store = ImageStore()
recon = Reconstructor(engine, store)
_lock = threading.RLock()
_recons: "OrderedDict[str, dict]" = OrderedDict()
MAX_RECONS = 32


def _samples() -> list[dict]:
    """Public samples plus an optional, git-ignored samples.local.json (private images kept on this machine)."""
    out: list[dict] = []
    for name in ("samples.json", "samples.local.json"):
        p = REPO_ROOT / "samples" / name
        if p.exists():
            out += [e for e in json.loads(p.read_text(encoding="utf-8")) if (REPO_ROOT / "samples" / e["file"]).exists()]
    return out


# --------------------------------------------------------------------------- schemas ---
class ReconRequest(BaseModel):
    image_id: str
    model: ModelKey = "metric"
    calibrated: bool = True
    scene_type: SceneType = "indoor"
    fov: float = Field(75.0, ge=1.0, le=170.0, description="horizontal field of view, degrees")
    relative_offset: float = Field(0.5, gt=0.0, le=10.0)
    max_side: int = Field(LIMITS.default_inference_side, ge=LIMITS.min_inference_side,
                          le=LIMITS.max_inference_side)
    step: int = Field(4, ge=1, le=32, description="grid stride for full/export density")
    max_rel_jump: float | None = Field(0.08, gt=0.0, le=10.0,
                                       description="depth-discontinuity threshold (null = off)")
    grazing_deg: float | None = Field(None, ge=5.0, le=89.9)
    smooth: bool = False
    drop_isolated_points: bool = False

    def params(self) -> ReconParams:
        d = self.model_dump(exclude={"image_id"})
        return ReconParams(**d)


class DepthRequest(BaseModel):
    image_id: str
    model: ModelKey = "metric"
    calibrated: bool = True
    scene_type: SceneType = "indoor"
    max_side: int = Field(LIMITS.default_inference_side, ge=LIMITS.min_inference_side,
                          le=LIMITS.max_inference_side)
    relative_offset: float = Field(0.5, gt=0.0, le=10.0)
    smooth: bool = False


# --------------------------------------------------------------------------- helpers ---
def _image(image_id: str) -> StoredImage:
    with _lock:
        it = store.get(image_id)
    if it is None:
        raise HTTPException(404, "unknown image_id (expired or never uploaded)")
    return it


def _png(arr_rgb: np.ndarray, fmt: str = "PNG") -> bytes:
    buf = io.BytesIO()
    Image.fromarray(arr_rgb).save(buf, fmt, **({"quality": 85} if fmt == "JPEG" else {}))
    return buf.getvalue()


def _guard(fn):
    try:
        return fn()
    except DepthUnavailable as e:
        raise HTTPException(503, str(e)) from None
    except ValueError as e:
        raise HTTPException(422, str(e)) from None


def _bbox(g: Geometry, unit: str) -> dict:
    ex = g.extents()
    return {
        "width": ex[0], "height": ex[1], "depth": ex[2], "unit": unit,
        "note": "Model-estimated extents; not verified against physical measurements."
        if unit == "m" else "Arbitrary units (relative depth).",
    }


def pack_geometry(g: Geometry) -> bytes:
    """[u32 header_len][JSON header, space padded to 4][f32 xyz][u8 rgb, padded to 4][u32 indices]."""
    n, f = g.vertex_count, g.face_count
    if n:
        lo, hi = g.positions.min(axis=0).tolist(), g.positions.max(axis=0).tolist()
    else:
        lo = hi = [0, 0, 0]
    head = json.dumps({"vertexCount": n, "faceCount": f, "bboxMin": lo, "bboxMax": hi}).encode()
    head += b" " * ((-len(head)) % 4)
    col = g.colors.tobytes()
    col += b"\0" * ((-len(col)) % 4)
    parts = [struct.pack("<I", len(head)), head, g.positions.astype("<f4").tobytes(), col]
    if g.faces is not None:
        parts.append(g.faces.astype("<u4").tobytes())
    return b"".join(parts)


# --------------------------------------------------------------------------- routes ---
@app.get("/api/health")
def health():
    info = {
        "status": "ok",
        "version": __version__,
        "mode": engine.mode,
        "device": engine.device if engine.mode != "demo" else "none",
        "loaded_models": engine.loaded_models(),
        "weights_cached": {k: engine.weights_cached(k) for k in MODELS} if engine.mode != "demo" else {},
        "assets": {"research_ply": (REPO_ROOT / "outputs" / "DepthForge_Calibrated.ply").exists()},
        "limits": {"max_upload_mb": LIMITS.max_upload_bytes // (1024 * 1024),
                   "max_pixels": LIMITS.max_pixels, "formats": list(LIMITS.allowed_formats)},
    }
    return info


@app.get("/api/models")
def models():
    return {
        "calibration": {"factor": CALIBRATION_FACTOR, "domain": CALIBRATION_DOMAIN,
                        "applies_to": "metric",
                        "note": "Global scale derived on NYU Depth V2 (indoor). Not valid for outdoor scenes."},
        "models": [
            {"key": m.key, "hf_repo": m.hf_repo, "kind": m.kind, "title": m.title,
             "description": m.description, "license": m.license,
             "approx_download_mb": m.approx_download_mb,
             "loaded": m.key in engine.loaded_models(),
             "weights_cached": engine.weights_cached(m.key) if engine.mode != "demo" else False,
             "available": engine.mode != "demo"}
            for m in MODELS.values()
        ],
    }


@app.get("/api/samples")
def samples():
    return [{"id": s["id"], "title": s["title"], "scene_type": s["scene_type"], "public": s.get("public", False),
             "image_url": f"/api/samples/{s['id']}/image"} for s in _samples()]


def _sample(sample_id: str) -> dict:
    for s in _samples():
        if s["id"] == sample_id:
            return s
    raise HTTPException(404, "unknown sample")


@app.get("/api/samples/{sample_id}/image")
def sample_image(sample_id: str):
    s = _sample(sample_id)
    img = Image.open(REPO_ROOT / "samples" / s["file"]).convert("RGB")
    img.thumbnail((640, 640))
    return Response(_png(np.asarray(img), "JPEG"), media_type="image/jpeg",
                    headers={"Cache-Control": "max-age=3600"})


@app.get("/api/assets/research-cloud.ply")
def research_cloud():
    """The notebook's calibrated point cloud (Z-up notebook frame): lets the viewer be tested
    independently of model inference."""
    p = REPO_ROOT / "outputs" / "DepthForge_Calibrated.ply"
    if not p.exists():
        raise HTTPException(404, "research PLY not found")
    return Response(p.read_bytes(), media_type="application/octet-stream",
                    headers={"Cache-Control": "max-age=3600"})


def _register(item: StoredImage) -> dict:
    with _lock:
        store.put(item)
    return {"image_id": item.image_id, "name": item.name, "width": item.image.width,
            "height": item.image.height, "original_size": list(item.original_size),
            "scene_type": item.scene_type, "sha256": item.sha256[:16],
            "preview_url": f"/api/images/{item.image_id}/preview.jpg"}


@app.post("/api/samples/{sample_id}/load")
def load_sample(sample_id: str):
    s = _sample(sample_id)
    data = (REPO_ROOT / "samples" / s["file"]).read_bytes()
    item = _guard(lambda: make_stored_image(data, s["title"], uuid.uuid4().hex, s["scene_type"]))
    return _register(item)


@app.post("/api/images")
async def upload_image(file: UploadFile = File(...), scene_type: SceneType = Form("indoor")):
    data = await file.read(LIMITS.max_upload_bytes + 1)
    item = _guard(lambda: make_stored_image(data, file.filename or "upload", uuid.uuid4().hex, scene_type))
    return _register(item)


@app.get("/api/images/{image_id}/preview.jpg")
def image_preview(image_id: str):
    img = _image(image_id).image.copy()
    img.thumbnail((1024, 1024))
    return Response(_png(np.asarray(img), "JPEG"), media_type="image/jpeg")


def _depth_summary(raw, resolved) -> dict:
    d = resolved.depth
    return {"min": float(d.min()), "max": float(d.max()), "median": float(np.median(d)),
            "unit": resolved.unit, "shape": [int(d.shape[0]), int(d.shape[1])]}


@app.post("/api/depth")
def estimate_depth(req: DepthRequest):
    item = _image(req.image_id)

    def run():
        p = ReconParams(model=req.model, calibrated=req.calibrated, scene_type=req.scene_type,
                        max_side=req.max_side, relative_offset=req.relative_offset, smooth=req.smooth)
        p.validate()
        raw, hit = recon.raw_depth(item, req.model, req.max_side)
        resolved = resolve_depth(raw, p)
        q = (f"model={req.model}&calibrated={str(req.calibrated).lower()}&scene_type={req.scene_type}"
             f"&max_side={req.max_side}&relative_offset={req.relative_offset}&smooth={str(req.smooth).lower()}")
        return {
            "image_id": req.image_id, "model": req.model, "depth": _depth_summary(raw, resolved),
            "calibration": {"requested": req.calibrated, "applied": resolved.calibration_applied,
                            "factor": resolved.calibration_factor},
            "warnings": resolved.warnings,
            "timings": {"inference_ms": 0.0 if hit else raw.inference_ms, "depth_cache_hit": hit},
            "source": raw.source, "device": raw.device,
            "depth_url": f"/api/images/{req.image_id}/depth.png?{q}",
        }

    return _guard(run)


@app.get("/api/images/{image_id}/depth.png")
def depth_png(image_id: str, model: ModelKey = "metric", calibrated: bool = True,
              scene_type: SceneType = "indoor", max_side: int = Query(LIMITS.default_inference_side,
              ge=LIMITS.min_inference_side, le=LIMITS.max_inference_side),
              relative_offset: float = Query(0.5, gt=0), smooth: bool = False):
    item = _image(image_id)

    def run():
        p = ReconParams(model=model, calibrated=calibrated, scene_type=scene_type, max_side=max_side,
                        relative_offset=relative_offset, smooth=smooth)
        p.validate()
        raw, _ = recon.raw_depth(item, model, max_side)
        d = resolve_depth(raw, p).depth
        lo, hi = np.percentile(d, [1, 99])
        near = 1.0 - np.clip((d - lo) / max(hi - lo, 1e-9), 0, 1)  # near = bright
        col = cv2.applyColorMap((near * 255).astype(np.uint8), cv2.COLORMAP_INFERNO)[:, :, ::-1]
        return Response(_png(np.ascontiguousarray(col)), media_type="image/png")

    return _guard(run)


@app.post("/api/reconstructions")
def create_reconstruction(req: ReconRequest):
    item = _image(req.image_id)

    def run():
        p = req.params()
        mesh_g, resolved, raw, timings, hit = recon.reconstruct(item, p, mesh=True)
        pts_g, *_ = recon.reconstruct(item, p, mesh=False)
        rid = uuid.uuid4().hex[:12]
        stats = {
            "reconstruction_id": rid,
            "image_id": req.image_id,
            "params": req.model_dump(exclude={"image_id"}),
            "model": {"key": req.model, "hf_repo": MODELS[req.model].hf_repo,
                      "kind": MODELS[req.model].kind},
            "calibration": {"requested": req.calibrated, "applied": resolved.calibration_applied,
                            "factor": resolved.calibration_factor, "domain": CALIBRATION_DOMAIN},
            "unit": resolved.unit,
            "warnings": resolved.warnings,
            "timings": {**{k: round(v, 1) for k, v in timings.items()}, "depth_cache_hit": hit},
            "source": raw.source,
            "device": raw.device,
            "depth": _depth_summary(raw, resolved),
            "input": {"width": int(resolved.depth.shape[1]), "height": int(resolved.depth.shape[0]),
                      "original_size": list(item.original_size)},
            "mesh": {"vertex_count": mesh_g.vertex_count, "face_count": mesh_g.face_count,
                     "removed_faces_discontinuity": mesh_g.removed_faces_discontinuity,
                     "removed_faces_grazing": mesh_g.removed_faces_grazing},
            "points": {"count": pts_g.vertex_count},
            "bbox": _bbox(mesh_g, resolved.unit),
            "depth_url": f"/api/images/{req.image_id}/depth.png?model={req.model}"
                         f"&calibrated={str(req.calibrated).lower()}&scene_type={req.scene_type}"
                         f"&max_side={req.max_side}&relative_offset={req.relative_offset}"
                         f"&smooth={str(req.smooth).lower()}",
        }
        with _lock:
            _recons[rid] = {"req": req, "stats": stats}
            while len(_recons) > MAX_RECONS:
                _recons.popitem(last=False)
        return stats

    return _guard(run)


def _get_recon(rid: str) -> dict:
    with _lock:
        r = _recons.get(rid)
    if r is None:
        raise HTTPException(404, "unknown reconstruction_id")
    return r


@app.get("/api/reconstructions/{rid}")
def get_reconstruction(rid: str):
    return _get_recon(rid)["stats"]


def _step_for_budget(g_full_count: int, base_step: int, max_points: int) -> int:
    """Smallest stride >= base_step keeping roughly <= max_points vertices."""
    if g_full_count <= max_points:
        return base_step
    return max(base_step, int(np.ceil(base_step * np.sqrt(g_full_count / max_points))))


@app.get("/api/reconstructions/{rid}/geometry")
def geometry(rid: str, kind: Literal["points", "mesh"] = "points",
             max_points: int = Query(120_000, ge=1_000, le=2_000_000)):
    """Compact binary geometry for the viewer. Density adapts to `max_points`; the stored
    reconstruction (full density) is untouched and remains available for export."""
    r = _get_recon(rid)
    req: ReconRequest = r["req"]
    item = _image(req.image_id)
    full = r["stats"]["mesh"]["vertex_count"] if kind == "mesh" else r["stats"]["points"]["count"]
    step = _step_for_budget(full, req.step, max_points)

    def run():
        g, *_ = recon.reconstruct(item, req.params(), mesh=(kind == "mesh"), step=step)
        return Response(pack_geometry(g), media_type="application/octet-stream",
                        headers={"X-Preview-Step": str(step), "X-Vertex-Count": str(g.vertex_count),
                                 "X-Face-Count": str(g.face_count)})

    return _guard(run)


@app.get("/api/reconstructions/{rid}/download")
def download(rid: str, kind: Literal["points", "mesh"] = "mesh", format: Literal["ply", "glb"] = "ply",
             step: int | None = Query(None, ge=1, le=32, description="override export stride")):
    r = _get_recon(rid)
    req: ReconRequest = r["req"]
    item = _image(req.image_id)

    def run():
        g, *_ = recon.reconstruct(item, req.params(), mesh=(kind == "mesh"), step=step)
        body = to_ply_bytes(g) if format == "ply" else to_glb_bytes(g)
        mt = "application/octet-stream" if format == "ply" else "model/gltf-binary"
        name = f"depthforge_{kind}_{rid}.{format}"
        return Response(body, media_type=mt, headers={"Content-Disposition": f'attachment; filename="{name}"'})

    return _guard(run)


# Serve the built frontend (if present) from the same origin: one process, one port.
_dist = REPO_ROOT / "frontend" / "dist"
if _dist.exists():
    app.mount("/", StaticFiles(directory=_dist, html=True), name="frontend")
