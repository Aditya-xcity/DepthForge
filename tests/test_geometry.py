import numpy as np
import pytest

from depthforge import geometry as G
from depthforge.config import CALIBRATION_FACTOR


def test_normalize_range_and_constant():
    d = np.array([[2.0, 4.0], [6.0, 10.0]], dtype=np.float32)
    n = G.normalize_depth(d)
    assert n.min() == pytest.approx(0.0) and n.max() == pytest.approx(1.0, abs=1e-6)
    assert np.all(G.normalize_depth(np.full((3, 3), 5.0)) == 0)


def test_normalize_handles_nan_and_rejects_all_nan():
    d = np.array([[1.0, np.nan], [3.0, 5.0]], dtype=np.float32)
    n = G.normalize_depth(d)
    assert n[0, 0] == 0 and n[1, 1] == pytest.approx(1.0, abs=1e-6)
    with pytest.raises(ValueError):
        G.normalize_depth(np.full((2, 2), np.nan))


def test_relative_to_distance_matches_notebook_formula():
    n = np.array([0.0, 0.5, 1.0], dtype=np.float32)
    assert np.allclose(G.relative_to_distance(n, 0.5), [2.0, 1.0, 1 / 1.5])
    with pytest.raises(ValueError):
        G.relative_to_distance(n, 0)


def test_calibration_scales_and_validates():
    d = np.array([[1.0, 2.0]], dtype=np.float32)
    assert np.allclose(G.apply_calibration(d), d * CALIBRATION_FACTOR)
    assert CALIBRATION_FACTOR == pytest.approx(0.86700934)
    for bad in (0, -1, float("nan")):
        with pytest.raises(ValueError):
            G.apply_calibration(d, bad)


def test_focal_matches_notebook_table():
    # notebook cell 103: width 1672 -> 45:2018.28, 60:1447.99, 75:1089.5, 90:836.0
    for fov, f in [(45, 2018.28), (60, 1447.99), (75, 1089.5), (90, 836.0)]:
        assert G.focal_from_hfov(1672, fov) == pytest.approx(f, abs=0.01)
    with pytest.raises(ValueError):
        G.focal_from_hfov(100, 0.5)


def test_back_projection_pinhole_geometry():
    h, w = 4, 8
    depth = np.full((h, w), 2.0, dtype=np.float32)
    X, Y, Z = G.back_project(depth, 90.0, step=1)  # fx = w/2
    assert X.shape == (h, w)
    assert np.all(Z == 2.0)
    assert X[0, w // 2] == pytest.approx(0.0)  # principal column
    assert Y[h // 2, 0] == pytest.approx(0.0)  # principal row
    # at hfov=90, the left image edge (u=0) is at x = -z
    assert X[0, 0] == pytest.approx(-2.0)
    assert X[0, 1] - X[0, 0] == pytest.approx(0.5)  # 1px = z/fx = 2/4


def test_back_projection_step_equals_strided_full():
    rng = np.random.default_rng(0)
    d = rng.uniform(1, 3, (20, 30)).astype(np.float32)
    Xf, Yf, Zf = G.back_project(d, 70.0, 1)
    Xs, Ys, Zs = G.back_project(d, 70.0, 4)
    assert np.allclose(Xs, Xf[::4, ::4]) and np.allclose(Ys, Yf[::4, ::4]) and np.allclose(Zs, Zf[::4, ::4])


def test_fov_scales_width_not_depth():
    d = np.full((10, 20), 3.0, dtype=np.float32)
    widths = []
    for fov in (45, 60, 90):
        X, _, Z = G.back_project(d, fov)
        widths.append(np.ptp(X))
        assert np.ptp(Z) == 0
    assert widths[0] < widths[1] < widths[2]


def test_viewer_frame_flip():
    X, Y, Z = np.array([[1.0]]), np.array([[2.0]]), np.array([[3.0]])
    assert G.camera_to_viewer(X, Y, Z).tolist() == [[1.0, -2.0, -3.0]]


def test_back_project_validation():
    with pytest.raises(ValueError):
        G.back_project(np.zeros((3,)), 75)
    with pytest.raises(ValueError):
        G.back_project(np.ones((3, 3)), 75, step=0)
