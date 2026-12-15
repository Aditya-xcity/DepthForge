"""Metric definitions + verification of the documented research figures against the CSV files."""
import csv
from pathlib import Path

import numpy as np
import pytest

from depthforge import metrics as M
from depthforge.config import CALIBRATION_FACTOR

ROOT = Path(__file__).resolve().parents[1]
FINAL = ROOT / "benchmarks" / "DepthForge_Final_Benchmark.csv"
MAE_ONLY = ROOT / "benchmarks" / "DepthForge_Benchmark.csv"


def test_notebook_toy_examples():
    a = np.array([5, 5, 5, 5.0])
    assert M.rmse(np.array([6, 6, 6, 6.0]), a) == 1.0
    assert M.rmse(np.array([5, 5, 5, 9.0]), a) == 2.0
    assert M.absrel(np.array([2, 11.0]), np.array([1, 10.0])) == pytest.approx(0.55)
    assert M.delta1(np.array([4, 4.4, 3.5, 6.0]), np.array([4, 4, 4, 4.0])) == 0.75


def test_evaluate_depth_masks_invalid_and_checks_shape():
    gt = np.array([[1.0, 0.0], [np.nan, 2.0]])
    pr = np.array([[1.5, 3.0], [2.0, 2.0]])
    r = M.evaluate_depth(pr, gt)
    assert r["MAE"] == pytest.approx(0.25)  # only pixels (0,0) and (1,1)
    with pytest.raises(ValueError):
        M.evaluate_depth(np.ones((2, 2)), np.ones((3, 3)))
    with pytest.raises(ValueError):
        M.evaluate_depth(np.ones((2, 2)), np.zeros((2, 2)))


def test_perfect_prediction_metrics():
    a = np.random.default_rng(0).uniform(1, 5, (10, 10))
    r = M.evaluate_depth(a, a)
    assert r == {"MAE": 0.0, "RMSE": 0.0, "AbsRel": 0.0, "Delta1": 1.0}


def test_median_scale_recovers_known_factor():
    gt = np.random.default_rng(2).uniform(1, 4, (20, 20))
    assert M.median_scale(gt / 0.8, gt) == pytest.approx(0.8)


def _rows():
    with open(FINAL, newline="") as f:
        return list(csv.DictReader(f))


def _mean(rows, k):
    return float(np.mean([float(r[k]) for r in rows]))


def test_final_benchmark_matches_documented_numbers():
    rows = _rows()
    assert len(rows) == 50
    assert [int(r["sample"]) for r in rows] == list(range(52, 102))
    expected = {
        "original_MAE": 0.491805, "original_RMSE": 0.560209, "original_AbsRel": 0.279055,
        "original_Delta1": 0.580150, "calibrated_MAE": 0.296092, "calibrated_RMSE": 0.388002,
        "calibrated_AbsRel": 0.165502, "calibrated_Delta1": 0.784794,
    }
    for k, v in expected.items():
        assert _mean(rows, k) == pytest.approx(v, abs=5e-7), k


def test_mae_reduction_and_images_improved():
    rows = _rows()
    o, c = _mean(rows, "original_MAE"), _mean(rows, "calibrated_MAE")
    assert (1 - c / o) * 100 == pytest.approx(39.79, abs=0.01)
    assert sum(float(r["calibrated_MAE"]) < float(r["original_MAE"]) for r in rows) == 48
    worse = [int(r["sample"]) for r in rows if float(r["calibrated_MAE"]) > float(r["original_MAE"])]
    assert worse == [67, 100]


def test_mae_only_csv_is_consistent_with_final_csv():
    final = {int(r["sample"]): r for r in _rows()}
    with open(MAE_ONLY, newline="") as f:
        for r in csv.DictReader(f):
            s = int(r["sample_index"])
            assert float(r["original_mae"]) == pytest.approx(float(final[s]["original_MAE"]), rel=1e-6)
            assert float(r["corrected_mae"]) == pytest.approx(float(final[s]["calibrated_MAE"]), rel=1e-6)


def test_experiment_split_is_disjoint_and_totals_102():
    # notebook: probe 0-1, old-scale 2-11, calibration 12-31, strategy selection 32-51, final 52-101
    splits = {"probe": range(0, 2), "old_scale": range(2, 12), "calibration": range(12, 32),
              "selection": range(32, 52), "final": range(52, 102)}
    seen = [i for r in splits.values() for i in r]
    assert len(seen) == len(set(seen)) == 102


def test_calibration_factor_consistent_with_notebook_scales():
    # per-image median-ratio scales printed in notebook cell 131 (entries 12..31), 4 d.p.
    scales = [0.8937, 0.9068, 1.2674, 1.0067, 1.0514, 1.0375, 0.8892, 0.9001, 0.7111, 0.7548,
              0.6883, 0.6579, 0.8491, 0.7226, 0.8089, 0.824, 0.7124, 0.8921, 0.9876, 0.7787]
    assert np.mean(scales) == pytest.approx(CALIBRATION_FACTOR, abs=1e-4)
    assert np.median(scales) == pytest.approx(0.8691097, abs=1e-4)
