"""Build frontend/src/data/benchmark.json from the committed CSVs (single source of truth).

Values marked source="notebook-output" are copied from printed notebook cell outputs (the
underlying per-image numbers for those experiments were not saved as CSV).
"""
import csv
import json
from pathlib import Path
from statistics import mean, median, pstdev

ROOT = Path(__file__).resolve().parents[1]
rows = list(csv.DictReader(open(ROOT / "benchmarks" / "DepthForge_Final_Benchmark.csv", newline="")))
keys = ["MAE", "RMSE", "AbsRel", "Delta1"]
per_image = [
    {"sample": int(r["sample"]), **{f"o_{k}": float(r[f"original_{k}"]) for k in keys},
     **{f"c_{k}": float(r[f"calibrated_{k}"]) for k in keys}}
    for r in rows
]
summary = {k: {"original": mean(p[f"o_{k}"] for p in per_image),
               "calibrated": mean(p[f"c_{k}"] for p in per_image)} for k in keys}
for k in keys:
    o, c = summary[k]["original"], summary[k]["calibrated"]
    summary[k]["change_pct"] = (c - o) / o * 100

scales = [0.8937, 0.9068, 1.2674, 1.0067, 1.0514, 1.0375, 0.8892, 0.9001, 0.7111, 0.7548,
          0.6883, 0.6579, 0.8491, 0.7226, 0.8089, 0.824, 0.7124, 0.8921, 0.9876, 0.7787]
out = {
    "n": len(per_image),
    "calibration_factor": 0.86700934,
    "summary": summary,
    "mae_reduction_pct": (1 - summary["MAE"]["calibrated"] / summary["MAE"]["original"]) * 100,
    "images_improved": sum(p["c_MAE"] < p["o_MAE"] for p in per_image),
    "images_worsened": [p["sample"] for p in per_image if p["c_MAE"] > p["o_MAE"]],
    "per_image": per_image,
    "calibration_scales": {"values": scales, "mean_of_rounded": mean(scales), "median_of_rounded": median(scales),
                           "std_of_rounded": pstdev(scales), "source": "notebook-output (cell 131, 4 d.p.)",
                           "notebook_reported": {"mean": 0.86700934, "median": 0.8691097, "std": 0.1470783}},
    "strategy_selection": {"entries": "32-51 (20 images)", "source": "notebook-output (cell 134)",
                           "mae": {"Original": 0.8968, "Old scale (entry 0, 0.7216)": 0.7291,
                                   "Mean scale (0.8670)": 0.6436, "Median scale (0.8691)": 0.6457}},
    "splits": [
        {"name": "Probe", "start": 0, "end": 1, "role": "Inspect outputs; first single-image scale (0.7216)"},
        {"name": "Old-scale test", "start": 2, "end": 11, "role": "Showed a single-image scale can hurt (positions 8 and 10 of this run, i.e. entries 9 and 11, got worse)"},
        {"name": "Calibration", "start": 12, "end": 31, "role": "Fit factor = mean of 20 per-image median ratios"},
        {"name": "Strategy selection", "start": 32, "end": 51, "role": "Choose mean vs median vs old scale"},
        {"name": "Final evaluation", "start": 52, "end": 101, "role": "Report headline metrics; no tuning on these"},
    ],
}
dst = ROOT / "frontend" / "src" / "data" / "benchmark.json"
dst.parent.mkdir(parents=True, exist_ok=True)
dst.write_text(json.dumps(out, indent=1), encoding="utf-8")
print("wrote", dst, "n =", out["n"], "MAE reduction %.2f%%" % out["mae_reduction_pct"],
      "improved", out["images_improved"], "worse", out["images_worsened"])
