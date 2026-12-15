"""Depth inference: lazily-loaded, cached Hugging Face pipelines + a weight-free demo mode.

Modes (env DEPTHFORGE_MODE):
  auto  : CUDA if available else CPU (default)
  cpu   : force CPU
  cuda  : require CUDA
  demo  : never load model weights; only the bundled sample images (precomputed raw model
          outputs in samples/precomputed/) can be reconstructed.
"""
from __future__ import annotations

import hashlib
import os
import threading
import time
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from PIL import Image

from .config import MODELS, REPO_ROOT

PRECOMPUTED_DIR = REPO_ROOT / "samples" / "precomputed"


class DepthUnavailable(RuntimeError):
    """Raised when the requested depth cannot be produced in the current mode."""


@dataclass
class RawDepth:
    depth: np.ndarray  # float32 HxW, the model's raw output at the (possibly resized) input size
    model_key: str
    inference_ms: float
    source: str  # "model" | "precomputed"
    device: str


def sha256_bytes(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def resize_for_inference(img: Image.Image, max_side: int) -> Image.Image:
    w, h = img.size
    s = max(w, h)
    if s <= max_side:
        return img
    k = max_side / s
    return img.resize((max(1, round(w * k)), max(1, round(h * k))), Image.LANCZOS)


class DepthEngine:
    def __init__(self, mode: str | None = None):
        self.mode = (mode or os.environ.get("DEPTHFORGE_MODE", "auto")).lower()
        if self.mode not in {"auto", "cpu", "cuda", "demo"}:
            raise ValueError(f"invalid DEPTHFORGE_MODE: {self.mode}")
        self._pipes: dict[str, object] = {}
        self._lock = threading.Lock()  # one inference at a time on low-end hardware
        self._precomputed: dict[tuple[str, str], np.ndarray] = {}

    # ---- device -------------------------------------------------------------------------
    @property
    def device(self) -> str:
        if self.mode == "demo":
            return "none"
        if self.mode == "cpu":
            return "cpu"
        import torch

        if self.mode == "cuda":
            if not torch.cuda.is_available():
                raise DepthUnavailable("DEPTHFORGE_MODE=cuda but CUDA is not available")
            return "cuda"
        return "cuda" if torch.cuda.is_available() else "cpu"

    def loaded_models(self) -> list[str]:
        return sorted(self._pipes)

    def weights_cached(self, model_key: str) -> bool:
        """True if the weights are already in the local Hugging Face cache (no network)."""
        try:
            from huggingface_hub import try_to_load_from_cache

            r = try_to_load_from_cache(MODELS[model_key].hf_repo, "model.safetensors")
            return isinstance(r, str)
        except Exception:
            return False

    # ---- precomputed demo data ------------------------------------------------------------
    def _load_precomputed(self, image_hash: str, model_key: str) -> np.ndarray | None:
        key = (image_hash, model_key)
        if key in self._precomputed:
            return self._precomputed[key]
        p = PRECOMPUTED_DIR / f"{image_hash[:16]}_{model_key}.npz"
        if not p.exists():
            return None
        with np.load(p) as z:
            arr = z["depth"].astype(np.float32)
        self._precomputed[key] = arr
        return arr

    def has_precomputed(self, image_hash: str, model_key: str) -> bool:
        return (PRECOMPUTED_DIR / f"{image_hash[:16]}_{model_key}.npz").exists()

    # ---- inference --------------------------------------------------------------------------
    def _get_pipe(self, model_key: str):
        if model_key in self._pipes:
            return self._pipes[model_key]
        from transformers import pipeline  # heavy import, deferred

        spec = MODELS[model_key]
        dev = self.device
        self._pipes[model_key] = pipeline(
            task="depth-estimation", model=spec.hf_repo, device=0 if dev == "cuda" else -1
        )
        return self._pipes[model_key]

    def estimate(self, image: Image.Image, image_hash: str, model_key: str, max_side: int) -> RawDepth:
        if model_key not in MODELS:
            raise ValueError(f"unknown model '{model_key}'")
        if self.mode == "demo":
            arr = self._load_precomputed(image_hash, model_key)
            if arr is None:
                raise DepthUnavailable(
                    "Demo mode only supports the bundled sample images. "
                    "Start the backend with DEPTHFORGE_MODE=cpu to use your own images "
                    "(downloads ~100 MB of model weights on first use)."
                )
            return RawDepth(arr, model_key, 0.0, "precomputed", "none")

        import torch

        img = resize_for_inference(image.convert("RGB"), max_side)
        with self._lock:
            pipe = self._get_pipe(model_key)
            t0 = time.perf_counter()
            with torch.inference_mode():
                pred = pipe(img)
            ms = (time.perf_counter() - t0) * 1000.0
        depth = pred["predicted_depth"].detach().cpu().numpy().astype(np.float32)
        depth = np.squeeze(depth)
        if depth.shape != (img.height, img.width):  # pipeline normally returns input size
            import cv2

            depth = cv2.resize(depth, (img.width, img.height), interpolation=cv2.INTER_LINEAR)
        return RawDepth(depth, model_key, ms, "model", self.device)


def save_precomputed(path: Path, depth: np.ndarray) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(path, depth=depth.astype(np.float16))
