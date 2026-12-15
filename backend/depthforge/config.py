"""Static configuration: model registry, calibration constants, limits.

The calibration factor and its provenance come from the research notebook
(`notebooks/01_depth_estimation.stripped.ipynb`, cells 131-132) and are
cross-checked against `benchmarks/DepthForge_Final_Benchmark.csv` by the tests.
"""
from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]

# Mean of per-image median-ratio scales (GT median / predicted median) over
# NYU Depth V2 (HF mirror `vikhyatk/nyu_depth_v2`, split "validation") entries 12..31.
CALIBRATION_FACTOR: float = 0.86700934
CALIBRATION_DOMAIN = "indoor"  # metric-indoor model on indoor scenes only

DEFAULT_RELATIVE_OFFSET = 0.5  # notebook cell 80: distance = 1 / (norm + 0.5)
DEFAULT_FOV_DEG = 75.0  # notebook default horizontal FOV (an assumption, not read from EXIF)


@dataclass(frozen=True)
class ModelSpec:
    key: str
    hf_repo: str
    kind: str  # "relative" | "metric"
    title: str
    description: str
    license: str
    approx_download_mb: int


MODELS: dict[str, ModelSpec] = {
    "relative": ModelSpec(
        key="relative",
        hf_repo="depth-anything/Depth-Anything-V2-Small-hf",
        kind="relative",
        title="Depth Anything V2 Small (relative)",
        description="Relative inverse depth. The output has no physical unit; DepthForge maps it "
        "to distance = 1/(normalised + offset) exactly as in the research notebook.",
        license="Apache-2.0",
        approx_download_mb=99,
    ),
    "metric": ModelSpec(
        key="metric",
        hf_repo="depth-anything/Depth-Anything-V2-Metric-Indoor-Small-hf",
        kind="metric",
        title="Depth Anything V2 Metric Indoor Small",
        description="Metric depth in metres, fine-tuned for indoor scenes. The calibration factor "
        "is only meaningful for this model on indoor imagery.",
        license="Apache-2.0 per the upstream Metric-Hypersim-Small card and README (the -hf conversion card declares none)",
        approx_download_mb=99,
    ),
}


def _env_int(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, default))
    except ValueError:
        return default


@dataclass(frozen=True)
class Limits:
    max_upload_bytes: int = _env_int("DEPTHFORGE_MAX_UPLOAD_MB", 15) * 1024 * 1024
    max_pixels: int = _env_int("DEPTHFORGE_MAX_PIXELS", 40_000_000)
    max_inference_side: int = 2048
    min_inference_side: int = 128
    default_inference_side: int = _env_int("DEPTHFORGE_INFERENCE_SIDE", 1024)
    max_images_in_memory: int = 8
    allowed_formats: tuple[str, ...] = ("PNG", "JPEG", "WEBP")


LIMITS = Limits()
