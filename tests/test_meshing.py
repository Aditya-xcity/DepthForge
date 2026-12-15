import numpy as np
import pytest

from depthforge.meshing import build_geometry, grid_faces, mesh_quality


def rgb_for(depth):
    return np.full((*depth.shape, 3), 128, dtype=np.uint8)


def test_grid_face_count():
    assert grid_faces(5, 7).shape == (2 * 4 * 6, 3)
    assert grid_faces(1, 7).shape == (0, 3)


def test_flat_plane_mesh_counts_and_winding_faces_camera():
    d = np.full((16, 24), 2.0, dtype=np.float32)
    g = build_geometry(d, rgb_for(d), 75.0, step=1, mesh=True, max_rel_jump=0.08)
    assert g.vertex_count == 16 * 24
    assert g.face_count == 2 * 15 * 23
    p, f = g.positions, g.faces
    n = np.cross(p[f[:, 1]] - p[f[:, 0]], p[f[:, 2]] - p[f[:, 0]])
    # viewer frame: surface at z=-2, camera at origin => front faces have +z normals
    assert np.all(n[:, 2] > 0)
    assert np.allclose(p[:, 2], -2.0)


def test_discontinuity_filter_removes_depth_step():
    d = np.full((10, 10), 1.0, dtype=np.float32)
    d[:, 5:] = 3.0  # big step
    kept_all = build_geometry(d, rgb_for(d), 75.0, 1, max_rel_jump=None, compact=False)
    filt = build_geometry(d, rgb_for(d), 75.0, 1, max_rel_jump=0.08, compact=False)
    assert filt.face_count < kept_all.face_count
    assert filt.removed_faces_discontinuity > 0
    # only the cells straddling the step are removed: 9 rows * 2 triangles
    assert kept_all.face_count - filt.face_count == 9 * 2


def test_grazing_filter_removes_stretched_triangles():
    # a surface nearly parallel to the viewing ray: depth grows fast along x
    d = np.tile(np.linspace(1.0, 40.0, 40, dtype=np.float32), (10, 1))
    base = build_geometry(d, rgb_for(d), 75.0, 1, max_rel_jump=None)
    graz = build_geometry(d, rgb_for(d), 75.0, 1, max_rel_jump=None, grazing_deg=80.0)
    assert graz.face_count < base.face_count
    assert graz.removed_faces_grazing > 0


def test_compaction_leaves_no_unreferenced_vertices():
    d = np.full((12, 12), 1.0, dtype=np.float32)
    d[:, 6:] = 5.0
    g = build_geometry(d, rgb_for(d), 75.0, 1, max_rel_jump=0.05, compact=True)
    assert np.unique(g.faces).size == g.vertex_count
    assert g.faces.max() == g.vertex_count - 1


def test_point_cloud_counts_step_and_invalid_depth():
    d = np.full((20, 20), 2.0, dtype=np.float32)
    d[0, 0] = np.nan
    d[1, 1] = 0.0
    g = build_geometry(d, rgb_for(d), 75.0, 1, mesh=False)
    assert g.faces is None and g.vertex_count == 400 - 2
    g4 = build_geometry(np.full((20, 20), 2.0, np.float32), rgb_for(d), 75.0, 4, mesh=False)
    assert g4.vertex_count == 25


def test_isolated_point_filter_drops_flying_pixels():
    d = np.full((9, 9), 2.0, dtype=np.float32)
    d[4, 4] = 30.0  # a single flying pixel
    keep = build_geometry(d, rgb_for(d), 75.0, 1, mesh=False)
    drop = build_geometry(d, rgb_for(d), 75.0, 1, mesh=False, drop_isolated_points=True)
    assert keep.vertex_count == 81
    assert drop.vertex_count == 80


def test_colors_follow_vertices_and_rgb_shape_validation():
    d = np.full((4, 4), 2.0, dtype=np.float32)
    rgb = np.arange(48, dtype=np.uint8).reshape(4, 4, 3)
    g = build_geometry(d, rgb, 75.0, 1, mesh=False)
    assert np.array_equal(g.colors, rgb.reshape(-1, 3))
    with pytest.raises(ValueError):
        build_geometry(d, np.zeros((3, 3, 3), np.uint8), 75.0, 1)


def test_no_geometry_is_invented_faces_only_removed():
    d = np.random.default_rng(1).uniform(1, 2, (30, 30)).astype(np.float32)
    full = build_geometry(d, rgb_for(d), 75.0, 1, max_rel_jump=None, compact=False)
    filt = build_geometry(d, rgb_for(d), 75.0, 1, max_rel_jump=0.05, grazing_deg=70.0, compact=False)
    assert filt.face_count <= full.face_count
    assert mesh_quality(filt)["edge_max"] <= mesh_quality(full)["edge_max"] + 1e-6
