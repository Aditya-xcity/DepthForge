"""Grid point-cloud / triangle-mesh construction from a depth map.

The topology is the notebook's: every `step`-th pixel becomes a vertex and each grid cell is split
into two triangles. Faces spanning a large *relative* depth jump are removed (notebook
`refine_mesh`). Vectorised here (the notebook used Python loops).

Nothing here invents geometry: faces/points are only ever removed, never added. Surfaces hidden
from the camera are NOT reconstructed.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from .geometry import back_project, camera_to_viewer


@dataclass
class Geometry:
    positions: np.ndarray  # (N, 3) float32, viewer frame
    colors: np.ndarray  # (N, 3) uint8
    faces: np.ndarray | None  # (F, 3) uint32 or None for a point cloud
    grid_shape: tuple[int, int]
    removed_faces_discontinuity: int = 0
    removed_faces_grazing: int = 0

    @property
    def vertex_count(self) -> int:
        return int(self.positions.shape[0])

    @property
    def face_count(self) -> int:
        return 0 if self.faces is None else int(self.faces.shape[0])

    def extents(self) -> list[float]:
        if self.vertex_count == 0:
            return [0.0, 0.0, 0.0]
        return (self.positions.max(axis=0) - self.positions.min(axis=0)).astype(float).tolist()


def grid_faces(rows: int, cols: int) -> np.ndarray:
    """Two triangles per grid cell, wound so normals face the viewer (+z in the viewer frame)."""
    if rows < 2 or cols < 2:
        return np.zeros((0, 3), dtype=np.uint32)
    idx = np.arange(rows * cols, dtype=np.uint32).reshape(rows, cols)
    a, b, d, e = idx[:-1, :-1], idx[:-1, 1:], idx[1:, :-1], idx[1:, 1:]
    t1 = np.stack([a, d, b], axis=-1).reshape(-1, 3)
    t2 = np.stack([b, d, e], axis=-1).reshape(-1, 3)
    return np.concatenate([t1, t2], axis=0)


def relative_discontinuity(z: np.ndarray, faces: np.ndarray) -> np.ndarray:
    """(max - min) / mean of the depths at each face's three vertices (notebook `refine_mesh`)."""
    fz = z[faces]
    return (fz.max(axis=1) - fz.min(axis=1)) / np.maximum(fz.mean(axis=1), 1e-9)


def grazing_cosine(cam_xyz: np.ndarray, faces: np.ndarray) -> np.ndarray:
    """|cos| of the angle between each face normal and its viewing ray (camera frame)."""
    p0, p1, p2 = cam_xyz[faces[:, 0]], cam_xyz[faces[:, 1]], cam_xyz[faces[:, 2]]
    n = np.cross(p1 - p0, p2 - p0)
    c = (p0 + p1 + p2) / 3.0
    nn = np.linalg.norm(n, axis=1)
    cn = np.linalg.norm(c, axis=1)
    with np.errstate(divide="ignore", invalid="ignore"):
        cos = np.abs(np.einsum("ij,ij->i", n, c)) / (nn * cn)
    return np.nan_to_num(cos, nan=0.0)


def build_geometry(
    depth: np.ndarray,
    rgb: np.ndarray,
    hfov_deg: float,
    step: int = 4,
    *,
    mesh: bool = True,
    max_rel_jump: float | None = 0.08,
    grazing_deg: float | None = None,
    drop_isolated_points: bool = False,
    compact: bool = True,
) -> Geometry:
    """Build a point cloud (mesh=False) or triangle mesh (mesh=True) from a depth map.

    max_rel_jump        faces with (max-min)/mean depth >= this are removed (None disables).
    grazing_deg         optional: remove faces whose normal is more than this angle from the
                        viewing ray (stretched, grazing triangles). None disables.
    drop_isolated_points  point clouds only: keep only points that belong to >= 1 valid face.
    compact             mesh only: drop vertices no face references.
    """
    depth = np.asarray(depth, dtype=np.float32)
    if rgb.ndim != 3 or rgb.shape[2] != 3 or rgb.shape[:2] != depth.shape:
        raise ValueError(f"rgb {rgb.shape} must be HxWx3 matching depth {depth.shape}")
    X, Y, Z = back_project(depth, hfov_deg, step)
    rows, cols = Z.shape
    colors = np.ascontiguousarray(rgb[::step, ::step]).reshape(-1, 3).astype(np.uint8)
    z = Z.ravel()
    ok = np.isfinite(z) & (z > 0)

    need_faces = mesh or drop_isolated_points
    faces = None
    rm_disc = rm_graze = 0
    if need_faces:
        faces = grid_faces(rows, cols)
        keep = ok[faces].all(axis=1)
        if max_rel_jump is not None and np.isfinite(max_rel_jump):
            zs = np.where(ok, z, 1.0)
            good = relative_discontinuity(zs, faces) < max_rel_jump
            rm_disc = int((keep & ~good).sum())
            keep &= good
        if grazing_deg is not None:
            cam = np.stack([X.ravel(), Y.ravel(), np.where(ok, z, 1.0)], axis=1)
            cos_ok = grazing_cosine(cam, faces) >= np.cos(np.radians(grazing_deg))
            rm_graze = int((keep & ~cos_ok).sum())
            keep &= cos_ok
        faces = faces[keep]

    pos = camera_to_viewer(X, Y, Z)

    if not mesh:
        sel = ok.copy()
        if drop_isolated_points and faces is not None:
            used = np.zeros(z.shape[0], dtype=bool)
            used[faces.ravel()] = True
            sel &= used
        return Geometry(pos[sel], colors[sel], None, (rows, cols), rm_disc, rm_graze)

    if compact:
        used = np.zeros(z.shape[0], dtype=bool)
        used[faces.ravel()] = True
        remap = np.cumsum(used, dtype=np.int64) - 1
        pos, colors = pos[used], colors[used]
        faces = remap[faces].astype(np.uint32)
    return Geometry(pos, colors, faces.astype(np.uint32), (rows, cols), rm_disc, rm_graze)


def mesh_quality(g: Geometry) -> dict[str, float]:
    """Simple triangle-quality descriptors (used by the quality experiments)."""
    if g.faces is None or g.face_count == 0:
        return {}
    p = g.positions.astype(np.float64)
    t = g.faces
    e = np.stack(
        [
            np.linalg.norm(p[t[:, 1]] - p[t[:, 0]], axis=1),
            np.linalg.norm(p[t[:, 2]] - p[t[:, 1]], axis=1),
            np.linalg.norm(p[t[:, 0]] - p[t[:, 2]], axis=1),
        ],
        axis=1,
    )
    longest = e.max(axis=1)
    return {
        "edge_mean": float(e.mean()),
        "edge_p99": float(np.percentile(longest, 99)),
        "edge_max": float(longest.max()),
        "aspect_median": float(np.median(longest / np.maximum(e.min(axis=1), 1e-9))),
    }
