"""PLY and GLB export. The PLY writer is dependency-free (binary little-endian)."""
from __future__ import annotations

import numpy as np

from .meshing import Geometry


def to_ply_bytes(g: Geometry) -> bytes:
    n = g.vertex_count
    is_mesh = g.faces is not None
    header = [
        "ply",
        "format binary_little_endian 1.0",
        "comment DepthForge export; frame: x right, y up, z toward viewer",
        f"element vertex {n}",
        "property float x",
        "property float y",
        "property float z",
        "property uchar red",
        "property uchar green",
        "property uchar blue",
    ]
    if is_mesh:
        header += [f"element face {g.face_count}", "property list uchar int vertex_indices"]
    header.append("end_header\n")

    vdt = np.dtype([("p", "<f4", 3), ("c", "u1", 3)])
    v = np.empty(n, dtype=vdt)
    v["p"] = g.positions
    v["c"] = g.colors
    out = ["\n".join(header).encode("ascii"), v.tobytes()]
    if is_mesh:
        fdt = np.dtype([("n", "u1"), ("i", "<i4", 3)])
        f = np.empty(g.face_count, dtype=fdt)
        f["n"] = 3
        f["i"] = g.faces.astype(np.int32)
        out.append(f.tobytes())
    return b"".join(out)


def to_glb_bytes(g: Geometry) -> bytes:
    """GLB via trimesh (vertex colours; point clouds use glTF POINTS primitives)."""
    import trimesh  # imported lazily; optional dependency

    rgba = np.concatenate([g.colors, np.full((g.vertex_count, 1), 255, np.uint8)], axis=1)
    if g.faces is not None:
        m = trimesh.Trimesh(vertices=g.positions, faces=g.faces, vertex_colors=rgba, process=False)
        return trimesh.exchange.gltf.export_glb(m)
    pc = trimesh.PointCloud(vertices=g.positions, colors=rgba)
    return trimesh.exchange.gltf.export_glb(trimesh.Scene(pc))
