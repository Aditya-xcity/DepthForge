# DepthForge

**Single-image 3D reconstruction from monocular depth estimation.** A research prototype built into a CPU-friendly application, with an interactive static demo that runs entirely in the browser.

**Interactive demo:** <https://aditya-xcity.github.io/DepthForge/> *(pending: not yet published. GitHub Pages is not enabled until the repository owner approves; see [Deploying the demo](#deploying-the-demo-to-github-pages).)*

![DepthForge workspace](docs/screenshots/03-workspace-points-light.png)

DepthForge takes one photograph, estimates a depth map with a pretrained [Depth Anything V2](https://github.com/DepthAnything/Depth-Anything-V2) model, back-projects it through a pinhole camera, and lets you explore the result as an RGB point cloud or triangle mesh. It exports PLY and GLB files.

It began as a Colab notebook in which I measured how a metric indoor depth model behaves on NYU Depth V2 and derived a simple post-training scale calibration. This repository packages that work, keeps its evaluation data and limits visible, and adds a local application plus a public static demo.

> **What this is not.** DepthForge does not train a new neural network. It uses pretrained models plus one fitted scale factor. It reconstructs only the visible surface of one photo; hidden surfaces are not recovered. Real-world dimensions are estimates that have **not** been validated against physical measurements. The benchmark measures depth-map accuracy, not 3D reconstruction accuracy.

| Dark appearance | Mesh with wireframe and grid | Research page |
|---|---|---|
| ![dark](docs/screenshots/03b-workspace-points-dark.png) | ![mesh](docs/screenshots/04b-mesh-wireframe-grid.png) | ![research](docs/screenshots/06-research.png) |

More: [landing page](docs/screenshots/01-landing-light.png) · [empty workspace](docs/screenshots/02-empty-workspace.png) · [before/after compare](docs/screenshots/05-compare-before-after.png) · [settings](docs/screenshots/07-settings-dark.png) · [mobile](docs/screenshots/10-mobile-workspace.png) · [tablet](docs/screenshots/11-tablet.png) · [outdoor sample, calibration refused](docs/screenshots/23-local-outdoor-warning.png) · [real CPU upload](docs/screenshots/26-local-cpu-upload.png) · [no-WebGL fallback](docs/screenshots/13-webgl-fallback.png)

---

## Features

- **Two models:** Depth Anything V2 Small (relative) and Metric-Indoor-Small, on CPU (CUDA optional), loaded lazily and reused.
- **Guarded calibration:** the research-derived factor (0.86700934) is applied only to the metric model on indoor scenes. Otherwise the server skips it and says so; the UI disables the control and explains why.
- **Interactive viewer:** points and mesh, orbit/pan/zoom, wireframe, reference grid, orientation axes, fullscreen, adjustable point size, preview quality and field of view. It renders on demand, caps pixel ratio, draws a random subset of points while you move, and disposes GPU buffers explicitly.
- **Before/after compare:** drag a divider between the photo and its depth map.
- **Exports:** PLY and GLB at full export density (local app); PLY in the static demo.
- **Library:** reconstructions are saved in your browser (IndexedDB): name, date, thumbnail, settings, and the image or sample reference. Geometry is rebuilt on reopen; it is never stored.
- **Settings:** light / dark / system, default view and preview quality, performance mode, reduced motion, model status, storage.
- **Research page:** methodology, dataset splits, before/after results, every image plotted, limitations. All numbers derive from the benchmark CSV.
- **Static demo:** the same interface on GitHub Pages with no server (see below).

## Quick start (Windows)

```powershell
# Demo mode: no model weights, bundled sample images only
.\scripts\start.ps1 -Mode demo

# CPU mode: your own images (downloads ~100 MB of weights per model on first use)
.\scripts\start.ps1                # or double-click start.bat
```

Open <http://127.0.0.1:8000>. The script creates `backend\.venv`, installs dependencies, builds the frontend if needed, and serves the API and UI from one port.

Requirements: Python 3.10+ (developed on 3.14), Node 18+ (developed on 24). `-Mode cuda` or `-Mode auto` enable a GPU if present (untested here).

```powershell
.\scripts\start.ps1 -Mode cpu -Dev   # + Vite dev server with hot reload on :5173 (proxies /api)
```

Manual setup:

```powershell
python -m venv backend\.venv
backend\.venv\Scripts\python -m pip install -r backend\requirements-dev.txt
cd frontend; npm install; npm run build; cd ..
$env:DEPTHFORGE_MODE = "cpu"          # cpu | cuda | auto | demo
cd backend; ..\backend\.venv\Scripts\python -m uvicorn depthforge.api:app --port 8000
```

## Using the local application

1. Pick a sample, drop an image (PNG/JPEG/WebP, up to 15 MB and 40 MP) or use **Import**. EXIF orientation is honoured.
2. Choose **Metric** or **Relative**, and the scene type. Calibration is available only for metric + indoor.
3. Adjust field of view, geometry density and the discontinuity filter. These reuse the cached depth and rebuild in tens of milliseconds; they do not re-run the model.
4. Export from the toolbar. The Inspector holds all parameters; experimental toggles (bilateral smoothing, grazing-triangle and isolated-point removal) change appearance only and are not validated accuracy improvements.

## Static demo (GitHub Pages)

`docs/index.html` is a build of the same React/TypeScript/Three.js interface in which the Python backend is replaced by a browser adapter:

| Layer | What happens | Real or precomputed |
|---|---|---|
| Depth estimation | Depth Anything V2 outputs for three CC0 sample photos, computed once with the real models on CPU and shipped as 16-bit depth PNGs | **Precomputed** (clearly labelled) |
| Geometry | Back-projection, calibration, grid meshing and filtering rebuilt in the browser by a TypeScript port of the Python engine | **Real-time, client-side** |
| Rendering | Three.js | **Real-time, client-side** |
| Custom photos | Not available (no model runs in the browser); the UI says so and links to the local app | n/a |

The port is verified against the Python engine on 36 parameter combinations: vertex, face and point counts are identical in all 36, and estimated extents differ by at most 0.012 % (float32 vs float64 rounding). Controls that exist in the demo (calibration, FOV, density, discontinuity threshold, grazing filter, preview quality, point size, wireframe) all change its output; bilateral smoothing and GLB export need the local app and are hidden or disabled.

Build, serve under a project subpath, and test it locally:

```powershell
cd frontend
npm run build:pages          # typecheck + vite build --mode pages + publish into ..\docs
npm run preview:pages        # http://127.0.0.1:4173/DepthForge/  (mimics the GitHub project page)
npm run e2e:static           # 44 browser checks against that URL, with no backend running
```

`build:pages` replaces only `docs/assets` and `docs/demo` and the generated entry files. Existing documentation in `docs/` is not touched. Regenerate the sample data with `scripts/fetch_public_samples.py`, `scripts/precompute_samples.py` and `scripts/build_static_demo.py`.

### Deploying the demo to GitHub Pages

Nothing has been pushed or published. After reviewing and merging to `main`:

1. Repository **Settings → Pages**.
2. **Source:** Deploy from a branch. **Branch:** `main`. **Folder:** `/docs`. Save.
3. Wait for the first build; the site will be at **<https://aditya-xcity.github.io/DepthForge/>** (derived from the remote `Aditya-xcity/DepthForge`; confirm in the Pages settings once enabled, and make the repository public if it is not).

Branch deployment is used because the build is committed and reproducible, so no CI is needed. An optional manual-only workflow, `.github/workflows/pages.yml`, rebuilds from source and deploys through GitHub Actions instead (Settings → Pages → Source: GitHub Actions). It never runs unless started by hand.

**Publication blockers** that remain: see [Licensing](#licensing-and-attribution).

## Architecture

```mermaid
flowchart LR
  subgraph Frontend [React + TypeScript + Three.js]
    UI[Workspace, Library, Gallery,<br/>Research, Settings] --> A{backend adapter}
    UI --> V[Viewer3D<br/>on-demand render, LOD,<br/>DPR cap, disposal]
  end
  A -- local --> API
  A -- static --> S[precomputed depth PNGs<br/>+ TS geometry engine]
  subgraph Backend [FastAPI]
    API[api.py] --> P[pipeline.py<br/>calibration guard, caches]
    P --> D[depth.py<br/>lazy HF pipelines]
    P --> M[meshing.py / geometry.py]
    API --> E[exporters.py]
  end
  D -.-> W[(model weights<br/>HF cache)]
  D -.-> PC[(samples/precomputed)]
```

```
backend/depthforge/   config · geometry · meshing · metrics · exporters · depth · pipeline · api
frontend/src/         backend/(local, static adapters) · lib/(geometry TS port, library, settings)
                      viewer/ · components/ · pages/ · shell/
frontend/e2e/         Playwright suites (static, local, CPU) using the system Edge
samples/              CC0 sample photos with attribution
docs/                 GitHub Pages site (index.html, assets/, demo/) + reports and screenshots
benchmarks/ notebooks/ tests/ scripts/
```

**Technology:** Python, FastAPI, PyTorch, Hugging Face Transformers, NumPy, OpenCV, trimesh · React 18, TypeScript, Vite, Three.js, lucide icons · pytest, Playwright. System font stacks only (no fonts bundled).

## Mathematical foundations

Image size *W×H*, pixel *(u, v)*, depth *Z*, horizontal field of view *θ*.

```
f = W / (2 tan(θ/2));   fx = fy = f;   (cx, cy) = (W/2, H/2)
X = (u − cx) · Z / f;   Y = (v − cy) · Z / f
```

Exports use a Y-up frame `(X, −Y, −Z)` (glTF/Three.js). FOV is an assumption (default 75°); it scales X and Y, never Z. Relative depth maps to `Z = 1 / (n + 0.5)` (arbitrary units). Metric calibration is `Z' = s·Z`, where `s` is the mean of per-image ratios `median(G)/median(P)` over 20 calibration images: **s = 0.86700934**. A triangle is removed when `(max Z − min Z)/mean Z ≥ τ` (default τ = 0.08). Metrics: MAE, RMSE, AbsRel, δ1 (<1.25) over valid pixels. Geometry is only ever removed, never invented.

## Research results (verified)

Source: `benchmarks/DepthForge_Final_Benchmark.csv`, 50 NYU Depth V2 entries (indices 52–101) not used to fit or select the calibration; re-derived by `tests/test_metrics_and_research.py`.

| Metric | Original | Calibrated | Change |
|---|---:|---:|---:|
| MAE (m) ↓ | 0.491805 | 0.296092 | −39.8 % (−39.79 %) |
| RMSE (m) ↓ | 0.560209 | 0.388002 | −30.7 % |
| AbsRel ↓ | 0.279055 | 0.165502 | −40.7 % |
| δ1 ↑ | 0.580150 | 0.784794 | +35.3 % |

48 of 50 images improved in MAE (entries 67 and 100 got worse). 102 distinct dataset entries were used overall: probe 0–1, old-scale test 2–11, **calibration 12–31**, **strategy selection 32–51**, **final evaluation 52–101** (disjoint index ranges). Full methodology, failure analysis and caveats: [docs/RESEARCH_REPORT.md](docs/RESEARCH_REPORT.md).

## Performance

Measured on a Dell Latitude 7480 (i5-6300U, Intel HD 520, 8 GB, Windows 10), Edge, headless.

| | Before redesign | After redesign |
|---|---:|---:|
| Orbit interaction, 37–44k points (rAF cadence, D3D11 HD 520) | 60.4 fps | 58.0 fps |
| JS app chunk (minified / gzip) | 213.6 kB / 68.5 kB | 258.5 kB / 81.1 kB |
| Three.js chunk | 463.1 kB / 116.9 kB | 469.2 kB / 118.5 kB |
| CSS | 11.0 kB / 3.2 kB | 25.1 kB / 6.4 kB |
| Sample → rendered points (demo mode, one click) | not measured | 0.9 s |

The ML engine is unchanged, so the earlier inference numbers still describe it: CPU inference 3.4-3.8 s warm on a quiet machine, about 16 s for the first request (model load), geometry rebuild after a parameter change 130-160 ms, backend memory about 1.07 GB with both models loaded. A later run in this phase (`docs/bench_api_phase2.txt`, CC0 samples, 1920 px inputs) was noisier: warm inference 2.5-9.0 s and cold first request 18.6 s, with the browser tooling and other processes competing for the same two cores, and geometry rebuilds of 66-130 ms (stride 2) and 250-550 ms (every pixel, about 390-440k vertices). Through the new UI, a real photo upload rendered in 8.0 s warm-model / 30.5 s cold (inference 5.1 s and 7.4 s respectively). Single runs on one laptop; treat them as indicative, not as a benchmark. The only backend change is EXIF orientation handling during upload validation.

Static build: the app plus demo data in `docs/` is 4.2 MB (of which 3.4 MB is demo data); the largest single code file is the Three.js chunk (469 kB). Screenshots are additional.

## Tests

```powershell
backend\.venv\Scripts\python -m pytest -q          # 69 tests: engine, API, research figures, publication guards
cd frontend; npm run typecheck
node e2e/run.mjs                                   # local app (demo mode, backend on :8000): 28 checks
node e2e/cpu.mjs http://127.0.0.1:8001 ../docs/screenshots <exif.jpg>   # real upload + inference
npm run e2e:static                                 # static demo: 44 checks
```

Recorded results and what was not tested are in [docs/DEVELOPMENT_LOG.md](docs/DEVELOPMENT_LOG.md).

## Limitations

- Pretrained models plus one scalar; not a trained component and not a novelty claim.
- Calibration was fitted on indoor NYU scenes and is refused elsewhere. The indoor metric model saturates near 20 m on outdoor images.
- 50 evaluation images, one dataset mirror, no confidence intervals; scene-level leakage between neighbouring NYU frames was not checked. Some images stay badly wrong after calibration.
- Single view: only visible surfaces exist; assumed FOV means width and height are unvalidated.
- The static demo cannot process new images; the browser never runs the model.
- Tested on Edge/Chromium on Windows 10 only. CUDA, Firefox, Safari, macOS and Linux are untested.
- Single-user, in-memory local server; not hardened for public hosting.

## Licensing and attribution

Code: MIT (`LICENSE`). Full details in [docs/THIRD_PARTY_NOTICES.md](docs/THIRD_PARTY_NOTICES.md).

- **Public sample photos:** three CC0 images from Wikimedia Commons (Wilfredo Rodríguez, Michael D Beckwith, Saimmx); licences verified through the Commons API at download time and recorded in `samples/public/ATTRIBUTION.json`.
- **Models:** downloaded from Hugging Face at run time and not redistributed. Relative Small: Apache-2.0 on its card. Metric-Indoor-Small: the `-hf` conversion card declares no licence, while the original checkpoint's card and the upstream README declare Apache-2.0 for the Small models.
- **Precomputed depth maps** in the public demo are derived outputs of those models for CC0 photos.
- **Datasets:** NYU Depth V2 is used only for evaluation; no NYU images or depth maps are included, only error metrics computed by the author. The Hugging Face mirror declares no licence and the original terms were not independently verified.

Review details and residual caveats are in the publication review of [docs/THIRD_PARTY_NOTICES.md](docs/THIRD_PARTY_NOTICES.md). The author-supplied early sample images of unknown provenance are not part of this repository.

## Reproducibility

Benchmark numbers: `scripts/build_benchmark_json.py` (CSV → JSON). Static data: `scripts/fetch_public_samples.py` → `precompute_samples.py` → `build_static_demo.py`. The Colab notebook (171 MB with outputs) is kept locally in `notebooks/original/` (git-ignored); `notebooks/01_depth_estimation.stripped.ipynb` keeps the code and text outputs. The Colab evaluation was not re-executed here; figures were verified against the saved CSV and notebook outputs.

## Roadmap

Outdoor evaluation with a proper held-out set; bootstrap confidence intervals and scene-disjoint splits; per-image scale from a reference distance; EXIF focal length; quantised/ONNX CPU inference; a clearly labelled generative mode for occlusions, kept separate from measured geometry.

## Credit

Created by Aditya Bhardwaj. Depth Anything V2: L. Yang et al., NeurIPS 2024 ([arXiv:2406.09414](https://arxiv.org/abs/2406.09414)). NYU Depth V2: N. Silberman et al., ECCV 2012.
