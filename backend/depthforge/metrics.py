"""Depth evaluation metrics, identical in definition to notebook cells 139-145."""
from __future__ import annotations

import numpy as np


def valid_mask(pred: np.ndarray, gt: np.ndarray) -> np.ndarray:
    return np.isfinite(gt) & np.isfinite(pred) & (gt > 0) & (pred > 0)


def mae(p, a) -> float:
    return float(np.mean(np.abs(p - a)))


def rmse(p, a) -> float:
    return float(np.sqrt(np.mean((p - a) ** 2)))


def absrel(p, a) -> float:
    return float(np.mean(np.abs(p - a) / a))


def delta1(p, a, thr: float = 1.25) -> float:
    ratio = np.maximum(p / a, a / p)
    return float(np.mean(ratio < thr))


def evaluate_depth(pred: np.ndarray, gt: np.ndarray) -> dict[str, float]:
    """MAE, RMSE, AbsRel, Delta1 over valid pixels (gt > 0, pred > 0, finite)."""
    pred = np.asarray(pred, dtype=np.float64)
    gt = np.asarray(gt, dtype=np.float64)
    if pred.shape != gt.shape:
        raise ValueError(f"shape mismatch: {pred.shape} vs {gt.shape}")
    m = valid_mask(pred, gt)
    if not m.any():
        raise ValueError("no valid pixels to evaluate")
    p, a = pred[m], gt[m]
    return {"MAE": mae(p, a), "RMSE": rmse(p, a), "AbsRel": absrel(p, a), "Delta1": delta1(p, a)}


def median_scale(pred: np.ndarray, gt: np.ndarray) -> float:
    """Per-image median-ratio scale used to derive the calibration factor (notebook cell 131)."""
    pred = np.asarray(pred, dtype=np.float64)
    gt = np.asarray(gt, dtype=np.float64)
    m = valid_mask(pred, gt)
    if not m.any():
        raise ValueError("no valid pixels")
    return float(np.median(gt[m]) / np.median(pred[m]))
