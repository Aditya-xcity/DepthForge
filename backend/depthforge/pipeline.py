"""High-level reconstruction: raw depth -> (calibrated) depth -> geometry, with caching."""
from __future__ import annotations

import threading
import time
from collections import OrderedDict
from dataclasses import dataclass, field

import cv2
import numpy as np
from PIL import Image, ImageOps

from .config import (
    CALIBRATION_DOMAIN,
    CALIBRATION_FACTOR,
    DEFAULT_FOV_DEG,
    DEFAULT_RELATIVE_OFFSET,
    LIMITS,
    MODELS,
)
from .depth import DepthEngine, RawDepth, resize_for_inference, sha256_bytes
from .geometry import apply_calibration, normalize_depth, relative_to_distance
from .meshing import Geometry, build_geometry


@dataclass(frozen=True)
class ReconParams:
    model: str = "metric"
    calibrated: bool = True
    scene_type: str = "indoor"  # indoor | outdoor | unknown
    fov: float = DEFAULT_FOV_DEG
    relative_offset: float = DEFAULT_RELATIVE_OFFSET
    max_side: int = LIMITS.default_inference_side
    step: int = 4  # export / full-density stride
    max_rel_jump: float | None = 0.08
    grazing_deg: float | None = None
    smooth: bool = False
    drop_isolated_points: bool = False

    def validate(self) -> None:
        if self.model not in MODELS:
            raise ValueError(f"unknown model '{self.model}'")
        if self.scene_type not in {"indoor", "outdoor", "unknown"}:
            raise ValueError("scene_type must be indoor, outdoor or unknown")
        if not 1.0 <= self.fov <= 170.0:
            raise ValueError("fov must be within [1, 170]")
        if not LIMITS.min_inference_side <= self.max_side <= LIMITS.max_inference_side:
            raise ValueError(
                f"max_side must be within [{LIMITS.min_inference_side}, {LIMITS.max_inference_side}]"
            )
        if not 1 <= self.step <= 32:
            raise ValueError("step must be within [1, 32]")
        if self.max_rel_jump is not None and not 0.0 < self.max_rel_jump <= 10.0:
            raise ValueError("max_rel_jump must be within (0, 10]")
        if self.grazing_deg is not None and not 5.0 <= self.grazing_deg <= 89.9:
            raise ValueError("grazing_deg must be within [5, 89.9]")
        if self.relative_offset <= 0:
            raise ValueError("relative_offset must be > 0")


@dataclass
class ResolvedDepth:
    depth: np.ndarray  # float32, metres (metric) or arbitrary units (relative)
    unit: str  # "m" | "arbitrary"
    calibration_applied: bool
    calibration_factor: float | None
    warnings: list[str] = field(default_factory=list)


def edge_preserving_smooth(depth: np.ndarray, d: int = 9, sigma_color: float = 0.05,
                           sigma_space: float = 7.0) -> np.ndarray:
    """Bilateral filter (notebook cell 92). sigma_color is relative to the maximum depth.

    This only reduces high-frequency noise; it does not make the depth more accurate in general.
    """
    peak = float(np.nanmax(depth))
    if peak <= 0:
        return depth
    f = cv2.bilateralFilter((depth / peak).astype(np.float32), d, sigma_color, sigma_space)
    return (f * peak).astype(np.float32)


def resolve_depth(raw: RawDepth, p: ReconParams) -> ResolvedDepth:
    spec = MODELS[raw.model_key]
    warnings: list[str] = []
    applied = False
    if spec.kind == "relative":
        depth = relative_to_distance(normalize_depth(raw.depth), p.relative_offset)
        unit = "arbitrary"
        if p.calibrated:
            warnings.append("Calibration applies only to the metric model; ignored for relative depth.")
    else:
        depth = raw.depth.astype(np.float32)
        unit = "m"
        if p.calibrated:
            if p.scene_type == CALIBRATION_DOMAIN:
                depth = apply_calibration(depth, CALIBRATION_FACTOR)
                applied = True
            else:
                warnings.append(
                    f"Calibration NOT applied: it was derived on indoor scenes (NYU Depth V2) and "
                    f"scene_type is '{p.scene_type}'."
                )
        if p.scene_type == "outdoor":
            warnings.append("The metric model is trained for indoor scenes; outdoor distances are unreliable.")
    if p.smooth:
        depth = edge_preserving_smooth(depth)
    return ResolvedDepth(depth, unit, applied, CALIBRATION_FACTOR if applied else None, warnings)


@dataclass
class StoredImage:
    image_id: str
    image: Image.Image  # RGB, already downscaled to <= max_inference_side
    sha256: str  # of the original uploaded bytes
    original_size: tuple[int, int]
    name: str
    scene_type: str = "indoor"


class ImageStore:
    """Small LRU of uploaded images plus a cache of raw model outputs (avoids re-inference)."""

    def __init__(self, capacity: int = LIMITS.max_images_in_memory):
        self.capacity = capacity
        self._images: OrderedDict[str, StoredImage] = OrderedDict()
        self._raw: OrderedDict[tuple, RawDepth] = OrderedDict()
        self._lock = threading.Lock()

    def put(self, item: StoredImage) -> None:
        with self._lock:
            self._images[item.image_id] = item
            self._images.move_to_end(item.image_id)
            while len(self._images) > self.capacity:
                old, _ = self._images.popitem(last=False)
                for k in [k for k in self._raw if k[0] == old]:
                    del self._raw[k]

    def get(self, image_id: str) -> StoredImage | None:
        with self._lock:
            item = self._images.get(image_id)
            if item:
                self._images.move_to_end(image_id)
            return item

    def raw_get(self, key: tuple) -> RawDepth | None:
        with self._lock:
            return self._raw.get(key)

    def raw_put(self, key: tuple, value: RawDepth) -> None:
        with self._lock:
            self._raw[key] = value
            while len(self._raw) > self.capacity * 2:
                self._raw.popitem(last=False)


class Reconstructor:
    def __init__(self, engine: DepthEngine, store: ImageStore | None = None):
        self.engine = engine
        self.store = store or ImageStore()

    def raw_depth(self, item: StoredImage, model: str, max_side: int) -> tuple[RawDepth, bool]:
        """Returns (raw depth, cache_hit). Inference only runs on a cache miss."""
        key = (item.image_id, model, max_side if self.engine.mode != "demo" else 0)
        hit = self.store.raw_get(key)
        if hit is not None:
            return hit, True
        raw = self.engine.estimate(item.image, item.sha256, model, max_side)
        self.store.raw_put(key, raw)
        return raw, False

    def reconstruct(self, item: StoredImage, p: ReconParams, *, mesh: bool = True,
                    step: int | None = None):
        """Returns (geometry, resolved depth, rgb used, timings dict, cache_hit)."""
        p.validate()
        raw, hit = self.raw_depth(item, p.model, p.max_side)
        resolved = resolve_depth(raw, p)
        h, w = resolved.depth.shape
        img = item.image
        if img.size != (w, h):
            img = img.resize((w, h), Image.LANCZOS)
        rgb = np.asarray(img.convert("RGB"))
        t0 = time.perf_counter()
        geo: Geometry = build_geometry(
            resolved.depth,
            rgb,
            p.fov,
            step or p.step,
            mesh=mesh,
            max_rel_jump=p.max_rel_jump,
            grazing_deg=p.grazing_deg,
            drop_isolated_points=p.drop_isolated_points,
        )
        timings = {
            "inference_ms": 0.0 if hit else raw.inference_ms,
            "reconstruction_ms": (time.perf_counter() - t0) * 1000.0,
        }
        return geo, resolved, raw, timings, hit


def make_stored_image(image_bytes: bytes, name: str, image_id: str, scene_type: str = "indoor") -> StoredImage:
    """Validate + decode bytes into a StoredImage. Raises ValueError with a user-facing message."""
    if len(image_bytes) > LIMITS.max_upload_bytes:
        raise ValueError(f"file exceeds {LIMITS.max_upload_bytes // (1024 * 1024)} MB limit")
    import io

    Image.MAX_IMAGE_PIXELS = LIMITS.max_pixels
    try:
        probe = Image.open(io.BytesIO(image_bytes))
        fmt = probe.format
        probe.verify()
    except Image.DecompressionBombError:
        raise ValueError("image has too many pixels") from None
    except Exception:
        raise ValueError("file is not a readable image") from None
    if fmt not in LIMITS.allowed_formats:
        raise ValueError(f"unsupported format {fmt}; allowed: {', '.join(LIMITS.allowed_formats)}")
    img = Image.open(io.BytesIO(image_bytes))
    img.load()
    if img.width * img.height > LIMITS.max_pixels:
        raise ValueError("image has too many pixels")
    img = ImageOps.exif_transpose(img)  # honour EXIF orientation (phone photos) so geometry is not sideways
    img = img.convert("RGB")
    original = img.size
    img = resize_for_inference(img, LIMITS.max_inference_side)
    return StoredImage(image_id, img, sha256_bytes(image_bytes), original, name[:120], scene_type)
