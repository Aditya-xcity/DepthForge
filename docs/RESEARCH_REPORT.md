# DepthForge technical report: a global scale calibration for indoor metric depth

*Status: engineering report on a small prototype study, not a peer-reviewed paper. Every number below was either re-derived from `benchmarks/DepthForge_Final_Benchmark.csv` (tests: `tests/test_metrics_and_research.py`) or is copied from a printed notebook output and labelled as such.*

## 1. Summary

DepthForge reconstructs 3D geometry from a single image by (1) estimating depth with a **pretrained** Depth Anything V2 model, (2) optionally rescaling metric depth by a **post-training scalar calibration factor**, and (3) back-projecting through a pinhole camera. **No neural network was trained or fine-tuned.** The only fitted quantity is one number, **s = 0.86700934**, estimated from 20 NYU Depth V2 images.

On 50 other NYU Depth V2 entries that were not used for fitting or for choosing between calibration strategies, applying *s* to the metric-indoor model's output lowered mean MAE from 0.4918 m to 0.2961 m (−39.79 %), and 48 of 50 images improved.

This is a modest, standard kind of correction (global scale alignment). It is not claimed to be novel, and it is not claimed to generalise beyond indoor scenes like those in NYU Depth V2.

## 2. Models and data

| Item | Detail |
|---|---|
| Relative model | `depth-anything/Depth-Anything-V2-Small-hf` (Apache-2.0 on its model card) |
| Metric model | `depth-anything/Depth-Anything-V2-Metric-Indoor-Small-hf`. The card states fine-tuning on synthetic **Hypersim** for indoor metric depth; **no licence is declared** on the card |
| Inference | Hugging Face `transformers` depth-estimation pipeline, CPU, native resolution (640×480 for NYU) |
| Evaluation data | NYU Depth V2 via the HF mirror `vikhyatk/nyu_depth_v2`, split `validation`, streamed in stored order and addressed by `skip/take` (the mirror declares no licence) |

## 3. Method

For image *i*, with prediction *Pᵢ* and ground truth *Gᵢ* over valid pixels (finite, *G*>0, *P*>0):

- per-image scale `sᵢ = median(Gᵢ) / median(Pᵢ)`
- calibration factor `s = mean(sᵢ)` over the calibration set
- calibrated prediction `P' = s · P`

Metrics are MAE, RMSE, AbsRel and δ1 (<1.25), computed per image and then averaged (unweighted). Definitions match notebook cells 139–145.

### 3.1 Splits (recovered from the notebook code)

| Split | Entries | n | Notebook cells | Use |
|---|---|---:|---|---|
| Probe | 0–1 | 2 | 117–126 | first look; entry 0 gave s = 0.7216 (median ratio) |
| Old-scale test | 2–11 | 10 | 127–130 | applied s = 0.7216; MAE 0.8916 → 0.5183 (−41.9 %) but 2 of 10 got worse (positions 8 and 10, i.e. entries 9 and 11). Their individual required scales were 1.03 and 0.98, which shows scale varies per image |
| **Calibration** | 12–31 | 20 | 131–132 | scales: mean 0.86700934, median 0.8691097, std 0.1471, range 0.658–1.267 |
| **Strategy selection** | 32–51 | 20 | 133–134 | MAE: none 0.8968, old scale 0.7291, **mean 0.6436**, median 0.6457 → mean scale selected |
| **Final evaluation** | 52–101 | 50 | 135–149 | results below; no tuning |

2 + 10 + 20 + 20 + 50 = **102 distinct entries**, with disjoint index ranges (checked in a test).

*Caveat.* The old-scale test (2–11) and strategy comparison (32–51) were run before the final evaluation and influenced the design (choice of mean over median, rejection of a single-image scale). The final 50 were not used for any of these decisions.

## 4. Results (final evaluation, n = 50)

| Metric | Original | Calibrated | Change |
|---|---:|---:|---:|
| MAE (m) | 0.491805 | 0.296092 | −39.79 % |
| RMSE (m) | 0.560209 | 0.388002 | −30.7 % |
| AbsRel | 0.279055 | 0.165502 | −40.7 % |
| δ1 | 0.580150 | 0.784794 | +35.3 % |

- MAE improved on 48/50 images. Worse: entries **67** (0.420 → 0.645) and **100** (0.273 → 0.277).
- On the calibration set the median-ratio scales averaged below 1 (0.867), i.e. the metric model tended to overestimate depth there; a downward rescale therefore helps on average on this data.

## 5. Failure analysis

- **Persistent failures.** After calibration, entries 55, 56, 70, 86 and 88 still have MAE 0.59–0.86 m and δ1 ≤ 0.113 (entry 88: δ1 = 0.0005). A global factor cannot fix these.
- **Per-image scale spread.** Calibration-set scales span 0.658–1.267 (std 0.147): the best factor differs by scene, so a single constant is a compromise. I did not compute the per-image optimal scale for the two images that got worse (67, 100), so I make no claim about why they got worse.
- **MAE down, RMSE not.** On 4 of 50 images (entries 62, 66, 95, 101) calibration lowered MAE but RMSE rose or stayed flat (e.g. entry 62: MAE 0.304 → 0.283, RMSE 0.445 → 0.482). That is consistent with errors dominated by local structure rather than global scale, but I did not inspect these images to confirm.
- **Not examined:** whether errors concentrate at depth edges, at far range, or on specific surfaces; no qualitative per-image review was performed.

## 6. Limitations and threats to validity

1. **Sample size and uncertainty.** n = 50, one dataset, one split of one mirror. No confidence intervals or significance tests.
2. **Scene correlation.** NYU frames come from a limited number of scenes; neighbouring indices may show the same room. Index-disjoint is not scene-disjoint, so the evaluation may be optimistic.
3. **Calibration vs. evaluation protocol.** The factor comes from *ground-truth-informed* per-image medians; at inference no ground truth exists, so the factor is applied blind.
4. **Domain.** Indoor only. The app disables calibration for outdoor scenes and warns that the indoor metric model is unreliable outdoors (its output saturated near 20 m on the outdoor sample).
5. **Ground truth quality.** NYU depth is sensor-derived with holes and noise; "error" is error relative to that sensor.
6. **Pretraining exposure.** The metric model card cites Hypersim for fine-tuning; the pretraining data of the encoder is large and not audited here, so contamination with NYU-like images cannot be excluded.
7. **Reconstruction accuracy was not measured.** Metrics evaluate *depth maps*. The 3D mesh/point cloud additionally depends on an *assumed* FOV (75°) and on the discontinuity filter, so physical dimensions of reconstructions are unverified.
8. **Timing.** Notebook timings (≈ 4.2 s/image) are from a 2-vCPU Colab VM (AMD EPYC 7B12). Local timings are in the README.

## 7. Reconstruction-quality experiments (visual, not accuracy)

`docs/quality_experiments.md` compares optional mesh filters with the notebook baseline (tau = 0.08, stride 4) on the three public sample photos. On the study-room sample the unfiltered mesh has a longest edge of 4.34 m, which drops to 0.71 m at tau = 0.08 and to 0.41 m at tau = 0.04 (removing 10,248 of 48,514 faces). Adding grazing-angle filtering (75 degrees) on top of tau = 0.08 yields 35,126 faces versus 42,330 for the baseline (7,204 fewer) and reduces the longest edge from 0.71 m to 0.35 m. Bilateral smoothing alters depth by a mean of 0.026 m and also changes which faces pass the filter. On the nearly planar living-room sample the filters barely matter (17 to 230 faces of about 49,700), which is the expected behaviour: they act only where depth jumps.

These filters make meshes *look* cleaner by removing stretched triangles, which creates holes at occlusion boundaries. They do not add information and do **not** improve depth accuracy. Hidden surfaces are not reconstructed.

## 8. Reproducibility

- Data → numbers: `scripts/build_benchmark_json.py` (CSV → JSON used by the Research page); tests in `tests/test_metrics_and_research.py`.
- Original notebook (171 MB with outputs) is kept locally in `notebooks/original/`; `notebooks/01_depth_estimation.stripped.ipynb` keeps the code and text outputs. A Colab PDF export of the notebook is not included.
- **Not independently re-run.** The calibration and evaluation loops need dataset streaming and ~100 inferences. I verified the recorded outputs, not a fresh Colab re-execution. A Colab script to re-run the evaluation is a reasonable next step.

## 9. Intended claims

Supported: a global scale factor fitted on 20 indoor NYU images reduced MAE by 39.8 % on 50 other indoor NYU images for this one pretrained model. Not supported: universal accuracy gains, novelty, outdoor validity, or verified physical reconstruction accuracy.
