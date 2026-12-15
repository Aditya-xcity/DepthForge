"""Real-weights integration test. Opt-in: DEPTHFORGE_RUN_MODEL_TESTS=1 (needs cached/downloaded weights)."""
import os

import numpy as np
import pytest
from PIL import Image

from depthforge.config import REPO_ROOT
from depthforge.depth import DepthEngine, sha256_bytes

pytestmark = [pytest.mark.model, pytest.mark.skipif(
    os.environ.get("DEPTHFORGE_RUN_MODEL_TESTS") != "1", reason="set DEPTHFORGE_RUN_MODEL_TESTS=1")]

SAMPLES = ["public/study-room.jpg", "public/tree-lined-street.jpg"]


@pytest.mark.parametrize("fname", SAMPLES)
def test_model_matches_precomputed_and_is_reused(fname):
    path = REPO_ROOT / "samples" / fname
    h = sha256_bytes(path.read_bytes())
    img = Image.open(path).convert("RGB")
    eng = DepthEngine(mode="cpu")
    r = eng.estimate(img, h, "metric", 768)
    assert r.source == "model" and r.depth.ndim == 2 and max(r.depth.shape) == 768 and np.isfinite(r.depth).all()
    pre = DepthEngine(mode="demo").estimate(img, h, "metric", 768)
    assert np.abs(r.depth - pre.depth).max() < 0.05  # float16 storage tolerance
    assert eng.loaded_models() == ["metric"]
    pipe_before = eng._pipes["metric"]
    eng.estimate(img, h, "metric", 768)
    assert eng._pipes["metric"] is pipe_before  # lazily loaded once, then reused
