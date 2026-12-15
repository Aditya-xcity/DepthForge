# Third-party notices

DepthForge's own code is MIT-licensed (`LICENSE`). Licences below were read from installed package metadata
(`importlib.metadata` / `node_modules/*/package.json`) or from the Hugging Face model-card API on 2026-12-15.
**Anything marked "not verified" needs a manual check before redistribution.**

## Models (downloaded at runtime from Hugging Face; not stored in this repo)

| Model | Declared licence | Notes |
|---|---|---|
| `depth-anything/Depth-Anything-V2-Small-hf` | Apache-2.0 (HF model card) | Relative depth |
| `depth-anything/Depth-Anything-V2-Metric-Indoor-Small-hf` | None on the conversion card; **Apache-2.0** on the original checkpoint card and upstream README | Card says fine-tuned on synthetic Hypersim. See the publication review below |

Please cite: Yang et al., *Depth Anything V2*, NeurIPS 2024 (arXiv:2406.09414).

## Datasets

| Dataset | Use | Status |
|---|---|---|
| NYU Depth V2 (Silberman et al., 2012), HF mirror `vikhyatk/nyu_depth_v2` | evaluation only | Mirror declares no licence; **not verified**. No NYU images or depth maps are included in this repo (only aggregate per-image metrics) |
| Hypersim (Apple) | fine-tuning data of the metric model (per its model card) | Not used or redistributed by DepthForge |

## Bundled sample images

`samples/*.png` (user-supplied; filenames suggest AI-generated illustrations). **Provenance and licence not verified.** Confirm you may redistribute them, or replace them, before publishing the repository.

## Python dependencies (versions installed during development)

| Package | Version | Licence |
|---|---|---|
| FastAPI | 0.168.1 | MIT |
| Uvicorn | 0.57.0 | BSD-3-Clause |
| python-multipart | 0.0.34 | Apache-2.0 |
| NumPy | 2.4.0 | BSD-3-Clause (+ bundled permissive components) |
| Pillow | 12.0.0 | MIT-CMU |
| opencv-python | 4.13.0.92 | Apache-2.0 |
| trimesh | 5.2.5 | MIT |
| PyTorch | 2.11.0 | BSD-3-Clause |
| transformers | 5.27.1 | Apache-2.0 |
| huggingface-hub | 2.7.0 | Apache-2.0 |
| pytest / httpx / SciPy (dev) | 9.2.0 / 0.29.0 / 1.17.1 | MIT / BSD-3-Clause / BSD-3-Clause |

## JavaScript dependencies

React 18.3.1 (MIT), React DOM 18.3.1 (MIT), three 0.170.0 (MIT), Vite 5.4.21 (MIT), @vitejs/plugin-react 4.7.0 (MIT),
TypeScript 5.9.3 (Apache-2.0), playwright-core 1.66.0 (Apache-2.0, dev/test only).

---

## Update: static demo and redesign (branch `feature/apple-native-ui`)

### Public sample photographs (published in the GitHub Pages demo)

All three are **CC0 1.0** per the Wikimedia Commons API at download time (`scripts/fetch_public_samples.py` refuses anything that is not CC0). Credit is not legally required for CC0 but is given. The file pages should be re-checked before publishing.

| Sample | Commons file | Author | Licence |
|---|---|---|---|
| Living room (indoor) | File:Living room of a typical rural house in northeast Brazil.jpg | Wilfredo Rodriguez (Wilfredor) | CC0 |
| Study room (indoor) | File:Abbotsford House Study Room.jpg | Michael D Beckwith | CC0 |
| Tree-lined street (outdoor) | File:20250318 181205 street trees in Renhuagong 3rd Road.jpg | Saimmx | CC0 |

Machine-readable record: `samples/public/ATTRIBUTION.json`. The photographs are resized (<= 1024 px on the web, <= 1920 px in `samples/public/`) and JPEG re-encoded.

### Derived data shipped in `docs/demo/`

Depth maps are the raw outputs of the two Depth Anything V2 models for the CC0 photos above, quantised to 16 bits and stored as PNG; colourised depth previews; a manifest and a parity-reference file. These are derivative outputs of models whose redistribution terms are noted above.

### Additional front-end dependencies

lucide-react 0.468.0 (ISC; icons are bundled by tree-shaking). **No fonts are bundled**: the interface uses system font stacks (`-apple-system`, `Segoe UI Variable`, `system-ui`, ...). No SF Pro or SF Symbols assets are included or redistributed. The DepthForge mark is an original drawing.

### Excluded early samples

Two early sample images of unknown provenance, files derived from them, and a PDF export embedding them were deliberately left out of this repository and its history.

### Publication review (checked 2026-12-15)

1. **Metric-Indoor-Small (resolved with evidence, residual caveat).** The `-hf` conversion used at run time has no licence field on its model card. The original checkpoint card (`depth-anything/Depth-Anything-V2-Metric-Hypersim-Small`) declares **Apache-2.0**, the upstream README states "Depth-Anything-V2-Small model is under the Apache-2.0 license", and the code repository is Apache-2.0. The `-hf` repository is a conversion of that checkpoint. The demo ships only derived depth maps, not weights. Residual caveat: the conversion card itself is silent.
2. **NYU Depth V2 mirror (low risk, not fully resolved).** The Hugging Face mirror declares no licence and the original dataset's terms were not independently verified. No NYU images, depth maps or weights are in this repository. Only aggregate and per-image error metrics computed by the author are published.
3. **Wikimedia Commons samples (resolved).** Licence status of all three files re-queried through the Commons API: CC0.
4. **Private sample images (resolved by exclusion).** Not present anywhere in this repository's history.
5. **Hypersim.** Mentioned only as the metric model's fine-tuning data per its card; no Hypersim data is used or redistributed.
