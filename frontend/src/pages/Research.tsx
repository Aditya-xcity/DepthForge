import { useMemo, useState } from "react";
import data from "../data/benchmark.json";
import Toolbar from "../shell/Toolbar";
import { REPO_URL } from "../backend";

type Row = (typeof data.per_image)[number];
type MK = "MAE" | "RMSE" | "AbsRel" | "Delta1";
const METRICS: { k: MK; label: string; unit: string; lowerBetter: boolean }[] = [
  { k: "MAE", label: "MAE", unit: " m", lowerBetter: true }, { k: "RMSE", label: "RMSE", unit: " m", lowerBetter: true },
  { k: "AbsRel", label: "AbsRel", unit: "", lowerBetter: true }, { k: "Delta1", label: "δ1", unit: "", lowerBetter: false },
];
const S = data.summary as Record<MK, { original: number; calibrated: number; change_pct: number }>;
const total = data.splits.reduce((n, s) => n + (s.end - s.start + 1), 0);
const f3 = (x: number) => x.toFixed(3), f6 = (x: number) => x.toFixed(6);
const SPLIT_COLORS = ["#8e8a82", "#b08a5a", "var(--accent)", "#6b7fa8", "#3f8f6a"];

export default function Research() {
  return (
    <>
      <Toolbar title="Research" />
      <div className="page" data-testid="research-page">
        <article className="ed">
          <p className="eyebrow">Research · NYU Depth V2 · {data.n} held-out images</p>
          <h1>Can one number make a depth model more honest about distance?</h1>
          <p className="lede">DepthForge lifts a photograph into 3D with a pretrained depth network. This page reports a small, carefully bounded experiment: whether a single global scale factor improves the metric model's depth on indoor scenes.</p>
          <div className="stat-row" data-testid="headline-stats">
            <div className="stat"><b data-testid="mae-reduction">{data.mae_reduction_pct.toFixed(2)}<em>%</em></b><span>lower mean absolute error on the final evaluation set</span></div>
            <div className="stat"><b data-testid="improved">{data.images_improved}<em>/{data.n}</em></b><span>images improved after calibration</span></div>
            <div className="stat"><b>{data.calibration_factor}</b><span>calibration factor, fitted on 20 other images</span></div>
          </div>
          <p className="small">No neural network was trained for this. The models are pretrained Depth Anything V2; the only fitted quantity is one scalar.</p>

          <section>
            <h2>The problem</h2>
            <p>A photograph has no depth channel. Monocular depth networks guess one, and the <em>metric</em> variant tries to guess it in metres. On held-out indoor images the uncorrected metric model tends to over-estimate distance (mean absolute error {f3(S.MAE.original)} m). Is that bias systematic enough that a single multiplier reduces it?</p>
          </section>

          <section>
            <h2>The pipeline</h2>
            <div className="pipeline">
              <div><b>Estimate</b><span>Depth Anything V2 predicts a depth value per pixel (Small, CPU).</span></div>
              <div><b>Calibrate</b><span>Metric depth × <code>{data.calibration_factor}</code>, indoor scenes only.</span></div>
              <div><b>Project</b><span><code>X = (u−cₓ)Z/f</code>, with an assumed field of view.</span></div>
              <div><b>Triangulate</b><span>Grid mesh; triangles across large depth jumps are removed.</span></div>
            </div>
            <div className="callout"><b>Two different questions</b>The benchmark below measures <em>depth-map</em> accuracy against sensor ground truth. It does not measure the accuracy of the 3D reconstruction. That also depends on an assumed camera field of view and on filtering, and real-world dimensions of reconstructions have <em>not</em> been independently validated.</div>
          </section>

          <section>
            <h2>Calibration methodology</h2>
            <p>For each calibration image, compute the scale that aligns median predicted depth with median ground-truth depth over valid pixels: <code>sᵢ = median(Gᵢ) / median(Pᵢ)</code>. The calibration factor is the mean of the 20 per-image scales: <b>{data.calibration_factor}</b> (median {data.calibration_scales.notebook_reported.median.toFixed(4)}, std {data.calibration_scales.notebook_reported.std.toFixed(3)}, range {Math.min(...data.calibration_scales.values).toFixed(2)}–{Math.max(...data.calibration_scales.values).toFixed(2)}). At inference there is no ground truth; the factor is applied blindly.</p>
            <Splits />
          </section>

          <section>
            <h2>Before and after</h2>
            <p>Final evaluation on {data.n} images that were not used to fit or to choose the calibration.</p>
            <table className="tbl" data-testid="results-table">
              <thead><tr><th>Metric</th><th>Original</th><th>Calibrated</th><th>Change</th></tr></thead>
              <tbody>{METRICS.map((m) => (
                <tr key={m.k}><td>{m.label}{m.lowerBetter ? " ↓" : " ↑"}</td><td>{f6(S[m.k].original)}</td><td>{f6(S[m.k].calibrated)}</td><td className="good">{S[m.k].change_pct > 0 ? "+" : ""}{S[m.k].change_pct.toFixed(1)}%</td></tr>))}
              </tbody>
            </table>
            <p className="small">Unweighted means of per-image metrics. Worsened images: entries {data.images_worsened.join(" and ")}.</p>
            <h3>Every image</h3>
            <PerImage />
            <h3>Choosing the strategy <span className="muted" style={{ fontWeight: 400 }}>(entries 32–51)</span></h3>
            <Strategy />
          </section>

          <section>
            <h2>Limitations</h2>
            <ul data-testid="limitations">
              <li><b>Not a trained model.</b> This is a post-hoc scale correction of a pretrained network. It is not claimed to be novel.</li>
              <li><b>Narrow domain.</b> Indoor NYU Depth V2 only. DepthForge refuses to apply the factor to outdoor scenes, and the indoor metric model saturates near 20 m outdoors.</li>
              <li><b>Small evaluation.</b> 50 images, one dataset mirror, no confidence intervals. Some images remain badly wrong (entries 55, 56, 70, 86, 88 have δ1 ≤ 0.12 after calibration).</li>
              <li><b>Scene leakage unchecked.</b> Splits are disjoint by index, not verified disjoint by scene.</li>
              <li><b>Global scale only.</b> Per-image optimal scales ranged 0.66–1.27; one constant cannot fit them all. Two of 50 images got worse.</li>
              <li><b>Reconstruction accuracy unvalidated.</b> Field of view is assumed; only visible surfaces exist; no physical measurements were taken.</li>
              <li><b>Ground truth is sensor data</b> with holes and noise.</li>
            </ul>
          </section>

          <section>
            <h2>Reproducibility</h2>
            <p>The per-image numbers above come from <code>benchmarks/DepthForge_Final_Benchmark.csv</code>, converted by <code>scripts/build_benchmark_json.py</code> and re-checked by the test suite. The calibration-set and strategy-selection figures are copied from printed notebook output; the Colab evaluation was not re-executed for this page.</p>
            <p><a href={REPO_URL} target="_blank" rel="noreferrer" style={{ color: "var(--accent)" }}>Source, notebook and full technical report on GitHub →</a></p>
          </section>
        </article>
      </div>
    </>
  );
}

function Splits() {
  const [sel, setSel] = useState(2);
  const s = data.splits[sel];
  return (
    <div data-testid="splits">
      <div className="splits" role="tablist" aria-label="Dataset splits">
        {data.splits.map((x, i) => (
          <button key={x.name} role="tab" aria-selected={sel === i} className={sel === i ? "on" : ""} style={{ flex: x.end - x.start + 1, background: SPLIT_COLORS[i] }}
            onClick={() => setSel(i)} onMouseEnter={() => setSel(i)} aria-label={`${x.name}: entries ${x.start} to ${x.end}`}>{x.end - x.start + 1}</button>
        ))}
      </div>
      <p className="small" style={{ minHeight: 40 }}><b style={{ color: "var(--text)" }}>{s.name}</b> · entries {s.start}–{s.end} ({s.end - s.start + 1} images). {s.role}.</p>
      <p className="small">{total} distinct entries in total; index ranges are disjoint.</p>
    </div>
  );
}

function PerImage() {
  const [mk, setMk] = useState<MK>("MAE");
  const [sort, setSort] = useState<"original" | "entry">("original");
  const [tip, setTip] = useState<{ x: number; y: number; r: Row } | null>(null);
  const m = METRICS.find((x) => x.k === mk)!;
  const rows = useMemo(() => [...data.per_image].sort((a, b) => (sort === "entry" ? a.sample - b.sample : a[`o_${mk}`] - b[`o_${mk}`])), [mk, sort]);
  const worse = new Set<number>(data.images_worsened);
  const W = 860, H = 280, L = 46, R = 10, T = 12, B = 30;
  const max = mk === "Delta1" ? 1 : Math.ceil(Math.max(...rows.flatMap((r) => [r[`o_${mk}`], r[`c_${mk}`]])) * 10) / 10;
  const x = (i: number) => L + ((W - L - R) * (i + 0.5)) / rows.length;
  const y = (v: number) => T + (H - T - B) * (1 - v / max);
  const isWorse = (r: Row) => (m.lowerBetter ? r[`c_${mk}`] > r[`o_${mk}`] : r[`c_${mk}`] < r[`o_${mk}`]);
  return (
    <div>
      <div className="segbar">
        <div className="seg" role="radiogroup" aria-label="Metric">{METRICS.map((x) => <button key={x.k} role="radio" aria-checked={mk === x.k} className={mk === x.k ? "on" : ""} onClick={() => setMk(x.k)} data-testid={`metric-${x.k}`}>{x.label}</button>)}</div>
        <div className="seg" role="radiogroup" aria-label="Sort"><button role="radio" aria-checked={sort === "original"} className={sort === "original" ? "on" : ""} onClick={() => setSort("original")}>Sort by value</button><button role="radio" aria-checked={sort === "entry"} className={sort === "entry" ? "on" : ""} onClick={() => setSort("entry")}>Sort by entry</button></div>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label={`Per-image ${m.label} before and after calibration`} data-testid="dumbbell" onMouseLeave={() => setTip(null)}>
        {[0, 0.25, 0.5, 0.75, 1].map((t) => <g key={t}><line x1={L} x2={W - R} y1={y(t * max)} y2={y(t * max)} stroke="var(--sep)" /><text x={L - 8} y={y(t * max) + 4} textAnchor="end" className="t-ax">{(t * max).toFixed(mk === "Delta1" ? 2 : 2)}</text></g>)}
        {rows.map((r, i) => {
          const bad = isWorse(r);
          return (
            <g key={r.sample} onMouseMove={(e) => setTip({ x: e.clientX, y: e.clientY, r })} onFocus={() => undefined}>
              <line x1={x(i)} x2={x(i)} y1={y(r[`o_${mk}`])} y2={y(r[`c_${mk}`])} stroke={bad ? "var(--text)" : "var(--fill-2)"} strokeWidth={bad ? 2 : 2} />
              <circle cx={x(i)} cy={y(r[`o_${mk}`])} r="3.6" fill="var(--c-orig)" />
              {bad ? <circle cx={x(i)} cy={y(r[`c_${mk}`])} r="4.6" fill="var(--bg)" stroke="var(--text)" strokeWidth="2" /> : <circle cx={x(i)} cy={y(r[`c_${mk}`])} r="3.6" fill="var(--c-cal)" />}
              <rect x={x(i) - 6} y={T} width="12" height={H - T - B} fill="transparent" />
            </g>
          );
        })}
        <text x={(W + L) / 2} y={H - 6} textAnchor="middle" className="t-ax">{rows.length} final-evaluation images ({sort === "entry" ? "by dataset entry" : `by original ${m.label}`})</text>
      </svg>
      <div className="legend"><span><i style={{ background: "var(--c-orig)" }} />Original</span><span><i style={{ background: "var(--c-cal)" }} />Calibrated</span><span><i style={{ background: "var(--bg)", boxShadow: "inset 0 0 0 2px var(--text)" }} />Calibration made it worse (ring)</span></div>
      {tip && <div className="chart-tip" style={{ left: tip.x + 14, top: tip.y + 14 }}>Entry {tip.r.sample}<br />Original {f3(tip.r[`o_${mk}`])}{m.unit}<br />Calibrated {f3(tip.r[`c_${mk}`])}{m.unit}{worse.has(tip.r.sample) && mk === "MAE" ? <><br />worse after calibration</> : null}</div>}
    </div>
  );
}

function Strategy() {
  const entries = Object.entries(data.strategy_selection.mae) as [string, number][];
  const max = Math.max(...entries.map(([, v]) => v)), best = Math.min(...entries.map(([, v]) => v));
  return (
    <div>
      <div className="hbars" data-testid="strategy-bars">
        {entries.map(([k, v]) => (
          <div key={k} className="hbar"><span>{k}</span><span className="bar"><i style={{ width: `${(v / max) * 100}%`, background: v === best ? "var(--accent)" : "var(--c-orig)" }} /></span><span className="mono">{v.toFixed(4)}</span></div>
        ))}
      </div>
      <p className="small">Mean MAE (m) over 20 images, lower is better. Mean scale chosen. Values are printed notebook outputs, not recomputed from CSV; the mean and median scales differ by only 0.002 m on 20 images.</p>
    </div>
  );
}
