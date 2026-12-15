import io
from pathlib import Path

import numpy as np
import pytest
import trimesh

from depthforge.exporters import to_glb_bytes, to_ply_bytes
from depthforge.meshing import build_geometry

ROOT = Path(__file__).resolve().parents[1]


def _geo(mesh: bool):
    rng = np.random.default_rng(3)
    d = rng.uniform(1.5, 2.0, (12, 16)).astype(np.float32)
    rgb = rng.integers(0, 255, (12, 16, 3), dtype=np.uint8)
    return build_geometry(d, rgb, 75.0, 1, mesh=mesh, max_rel_jump=None), rgb


def test_ply_point_cloud_roundtrip():
    g, rgb = _geo(False)
    m = trimesh.load(io.BytesIO(to_ply_bytes(g)), file_type="ply")
    assert len(m.vertices) == g.vertex_count
    assert np.allclose(m.vertices, g.positions, atol=1e-6)
    assert np.array_equal(np.asarray(m.colors)[:, :3], g.colors)


def test_ply_mesh_roundtrip():
    g, _ = _geo(True)
    m = trimesh.load(io.BytesIO(to_ply_bytes(g)), file_type="ply", process=False)
    assert len(m.vertices) == g.vertex_count and len(m.faces) == g.face_count
    assert np.array_equal(m.faces, g.faces)
    assert np.array_equal(m.visual.vertex_colors[:, :3], g.colors)


def test_glb_mesh_and_points_load():
    for mesh in (True, False):
        g, _ = _geo(mesh)
        data = to_glb_bytes(g)
        assert data[:4] == b"glTF"
        scene = trimesh.load(io.BytesIO(data), file_type="glb")
        geoms = list(scene.geometry.values())
        assert len(geoms) == 1
        assert len(geoms[0].vertices) == g.vertex_count
        if mesh:
            assert len(geoms[0].faces) == g.face_count


@pytest.mark.skipif(not (ROOT / "outputs" / "DepthForge_Calibrated.ply").exists(), reason="local-only research PLY (not redistributed)")
def test_notebook_ply_is_loadable_for_viewer_tests():
    """The research PLY (63,315 points, notebook Z-up frame) must stay loadable."""
    m = trimesh.load(ROOT / "outputs" / "DepthForge_Calibrated.ply")
    assert len(m.vertices) == 63315
    assert np.allclose(m.extents, [4.45554295, 3.27988893, 2.57233642], atol=1e-3)  # notebook cell 155
