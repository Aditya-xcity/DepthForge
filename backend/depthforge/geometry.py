"""Pure-numpy geometry: depth normalisation, calibration, pinhole back-projection.

Coordinate frames
-----------------
camera frame : x right, y down, z forward (depth)   -> what `back_project` returns
viewer frame : x right, y up,  z toward the viewer (camera looks along -z)
               = glTF / Three.js convention.  viewer = (x, -y, -z).
All API exports (PLY, GLB) and the web viewer use the viewer frame.
(The original notebook used a Z-up frame (x, depth, -y); see docs/RESEARCH_REPORT.md.)
"""
from __future__ import annotations

import numpy as np

from .config import CALIBRATION_FACTOR, DEFAULT_RELATIVE_OFFSET


def normalize_depth(depth: np.ndarray, eps: float = 1e-8) -> np.ndarray:
    """Min-max normalise to [0, 1] (notebook `estimate_depth`). Constant maps give zeros."""
    d = np.asarray(depth, dtype=np.float32)
    finite = np.isfinite(d)
    if not finite.any():
        raise ValueError("depth map contains no finite values")
    lo, hi = float(d[finite].min()), float(d[finite].max())
    out = np.zeros_like(d)
    out[finite] = (d[finite] - lo) / (hi - lo + eps)
    return out


def relative_to_distance(normalized: np.ndarray, offset: float = DEFAULT_RELATIVE_OFFSET) -> np.ndarray:
    """Map normalised relative (inverse-depth-like) output to arbitrary-unit distance.

    distance = 1 / (n + offset). The result has NO physical unit.
    """
    if offset <= 0:
        raise ValueError("offset must be > 0")
    return (1.0 / (np.asarray(normalized, dtype=np.float32) + np.float32(offset))).astype(np.float32)


def apply_calibration(depth_m: np.ndarray, factor: float = CALIBRATION_FACTOR) -> np.ndarray:
    """Global scale calibration of metric depth (valid domain: metric-indoor model, indoor scenes)."""
    if not np.isfinite(factor) or factor <= 0:
        raise ValueError("calibration factor must be positive and finite")
    return (np.asarray(depth_m, dtype=np.float32) * np.float32(factor)).astype(np.float32)


def focal_from_hfov(width: int, hfov_deg: float) -> float:
    """fx = w / (2 tan(hfov / 2))  (notebook cell 104)."""
    if not (1.0 <= hfov_deg <= 170.0):
        raise ValueError("hfov must be within [1, 170] degrees")
    return float(width / (2.0 * np.tan(np.radians(hfov_deg) / 2.0)))


def back_project(depth: np.ndarray, hfov_deg: float, step: int = 1):
    """Pinhole back-projection of every `step`-th pixel, in the camera frame.

    X = (u - cx) Z / fx ; Y = (v - cy) Z / fy ; Z = depth ; fy = fx ; (cx, cy) = image centre.
    Striding is applied to pixel coordinates, identical to the notebook's `[::step, ::step]`.
    Returns (X, Y, Z), each of shape (rows, cols).
    """
    d = np.asarray(depth, dtype=np.float32)
    if d.ndim != 2:
        raise ValueError("depth must be a 2-D array")
    if step < 1:
        raise ValueError("step must be >= 1")
    h, w = d.shape
    f = focal_from_hfov(w, hfov_deg)
    cx, cy = w / 2.0, h / 2.0
    u = np.arange(0, w, step, dtype=np.float32)
    v = np.arange(0, h, step, dtype=np.float32)
    Z = d[::step, ::step]
    X = (u[None, :] - cx) * Z / f
    Y = (v[:, None] - cy) * Z / f
    return X, Y, Z


def camera_to_viewer(x: np.ndarray, y: np.ndarray, z: np.ndarray) -> np.ndarray:
    """Stack camera-frame grids into (N, 3) viewer-frame vertices: (x, -y, -z)."""
    return np.stack([x.ravel(), -y.ravel(), -z.ravel()], axis=1).astype(np.float32)
