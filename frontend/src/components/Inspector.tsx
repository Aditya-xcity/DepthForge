import { ChevronRight } from "lucide-react";
import { Section, Segmented, Slider, Switch } from "./ui";
import type { Budget, ModelKey, ReconParams, ReconStats, SceneType } from "../types";
import { CALIBRATION_FACTOR } from "../lib/geometry";

const ms = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${v.toFixed(0)} ms`);
const n = (v: number) => v.toLocaleString("en-US");

interface Props {
  params: ReconParams; patch: (p: Partial<ReconParams>) => void;
  eligible: boolean; staticMode: boolean; localDemo: boolean;
  budget: Budget; onBudget: (b: Budget) => void;
  pointSize: number; onPointSize: (v: number) => void;
  wireframe: boolean; onWireframe: (b: boolean) => void; kindIsMesh: boolean;
  stats: ReconStats | null; budgetPoints: number;
}

export default function Inspector(p: Props) {
  const { params, patch, eligible } = p;
  const calibNote = eligible
    ? "Fitted on indoor NYU Depth V2 images; lowered MAE on 50 held-out entries. Not a guarantee for your photo."
    : params.model === "relative" ? "Relative depth has no physical unit, so calibration does not apply."
      : "Disabled: the factor was derived on indoor scenes only, and the indoor metric model is unreliable outdoors.";
  return (
    <aside className="inspector" aria-label="Inspector" data-testid="inspector">
      <Section title="Depth model">
        <div className="row"><Segmented<ModelKey> label="Model" value={params.model} onChange={(m) => patch({ model: m })}
          options={[{ value: "metric", label: "Metric", tip: "Distances in metres (indoor-trained)" }, { value: "relative", label: "Relative", tip: "Unit-less relative depth" }]} /></div>
        <div className="row"><Segmented<SceneType> label="Scene type" value={params.scene_type} onChange={(s) => patch({ scene_type: s })}
          options={[{ value: "indoor", label: "Indoor" }, { value: "outdoor", label: "Outdoor" }, { value: "unknown", label: "Unknown" }]} /></div>
        <Switch id="calib" label={`Calibration ×${CALIBRATION_FACTOR.toFixed(4)}`} checked={params.calibrated && eligible} disabled={!eligible}
          onChange={(v) => patch({ calibrated: v })} tip="One global scale factor fitted on 20 NYU Depth V2 indoor images." />
        <p className="help" data-testid="calib-note">{calibNote}</p>
        <Slider id="maxside" label="Depth map size" min={384} max={1280} step={128} value={params.max_side} disabled={p.staticMode || p.localDemo}
          onCommit={(v) => patch({ max_side: v })} format={(v) => `${v} px`}
          tip={p.staticMode || p.localDemo ? "Fixed: the bundled depth maps were precomputed at 768 px." : "Longest side of the depth map. The model runs at ~518 px internally, so larger values upsample (no new detail) and only add geometry cost."} />
      </Section>

      <Section title="Camera & geometry">
        <Slider id="fov" label="Field of view" min={30} max={120} step={1} value={params.fov} onCommit={(v) => patch({ fov: v })} format={(v) => `${v}°`}
          tip="Horizontal FOV is unknown for most photos (75° is an assumption). It scales width and height, not depth." />
        <Slider id="step" label="Geometry density" min={1} max={16} step={1} value={params.step} onCommit={(v) => patch({ step: v })}
          format={(v) => (v === 1 ? "every pixel" : `1 in ${v}`)} tip="Sampling stride used for exports. The on-screen preview is capped separately." />
        <Switch id="jump-on" label="Depth discontinuity filter" checked={params.max_rel_jump !== null} onChange={(v) => patch({ max_rel_jump: v ? 0.08 : null })}
          tip="Removes triangles that span large relative depth jumps (stretched sheets at object edges). Creates holes at occlusions." />
        <Slider id="jump" label="Threshold" min={0.02} max={0.6} step={0.01} value={params.max_rel_jump ?? 0.08} disabled={params.max_rel_jump === null}
          onCommit={(v) => patch({ max_rel_jump: v })} format={(v) => v.toFixed(2)} tip="Lower removes more triangles." />
      </Section>

      <Section title="Viewer" hint="no re-inference">
        <Slider id="psize" label="Point size" min={1} max={8} step={0.5} value={p.pointSize} onCommit={p.onPointSize} format={(v) => `${v} px`} />
        <div className="row col"><span className="lab"><span>Preview quality</span><output>{n(p.budgetPoints)} pts max</output></span>
          <Segmented<Budget> label="Preview quality" value={p.budget} onChange={p.onBudget} testPrefix="budget"
            options={[{ value: "low", label: "Low" }, { value: "balanced", label: "Medium" }, { value: "high", label: "High" }]} /></div>
        <Switch id="wire" label="Wireframe" checked={p.wireframe} onChange={p.onWireframe} disabled={!p.kindIsMesh} desc={p.kindIsMesh ? undefined : "Available in mesh view"} />
      </Section>

      <section className="insp-sec">
        <details className="adv">
          <summary><ChevronRight size={15} /> Advanced &amp; experimental</summary>
          {!p.staticMode && <Switch id="smooth" label="Bilateral depth smoothing" checked={params.smooth} onChange={(v) => patch({ smooth: v })} tip="Reduces noise; does not improve measured accuracy." />}
          <Switch id="graze" label="Remove grazing triangles" checked={params.grazing_deg !== null} onChange={(v) => patch({ grazing_deg: v ? 80 : null })} tip="Drops triangles whose normal is >80° from the view ray." />
          <Switch id="iso" label="Drop isolated points" checked={params.drop_isolated_points} onChange={(v) => patch({ drop_isolated_points: v })} tip="Point clouds only: removes flying pixels not attached to any valid face." />
          <p className="help">These change how geometry looks. They are not validated depth-accuracy improvements.</p>
        </details>
      </section>

      <Section title="Statistics">
        {p.stats ? <Stats s={p.stats} /> : <p className="help">Run a reconstruction to see timings, counts and estimated scene size.</p>}
      </Section>
    </aside>
  );
}

function Stats({ s }: { s: ReconStats }) {
  const t = s.timings;
  const u = s.bbox.unit === "m" ? "m" : "units";
  return (
    <div data-testid="stats" aria-live="polite">
      <dl className="stats-grid">
        <dt>Source</dt><dd data-testid="stat-source">{s.source === "precomputed" ? "Precomputed model output" : `Live inference (${s.device})`}</dd>
        <dt>Calibration</dt><dd data-testid="stat-calibration">{s.calibration.applied ? `applied ×${s.calibration.factor?.toFixed(4)}` : s.calibration.requested ? "not applicable" : "off"}</dd>
        <dt>Inference</dt><dd data-testid="stat-inference">{t.depth_cache_hit ? "cached (not re-run)" : s.source === "precomputed" ? "n/a (precomputed)" : ms(t.inference_ms)}</dd>
        <dt>Geometry</dt><dd data-testid="stat-recon">{ms(t.reconstruction_ms)}</dd>
        <dt>Mesh (export)</dt><dd data-testid="stat-mesh">{n(s.mesh.vertex_count)} v · {n(s.mesh.face_count)} f</dd>
        <dt>Points (export)</dt><dd data-testid="stat-points">{n(s.points.count)}</dd>
        <dt>Removed faces</dt><dd>{n(s.mesh.removed_faces_discontinuity)}{s.mesh.removed_faces_grazing ? ` + ${n(s.mesh.removed_faces_grazing)} grazing` : ""}</dd>
        <dt>Est. size</dt><dd data-testid="stat-bbox">{s.bbox.width.toFixed(2)} × {s.bbox.height.toFixed(2)} × {s.bbox.depth.toFixed(2)} {u}</dd>
        <dt>Depth range</dt><dd>{s.depth.min.toFixed(2)}–{s.depth.max.toFixed(2)} {s.depth.unit === "m" ? "m" : "(arb.)"}</dd>
        <dt>Depth map</dt><dd>{s.input.width}×{s.input.height}</dd>
      </dl>
      <p className="help">{s.bbox.note} Real-world dimensions depend on the assumed field of view and have not been validated against physical measurements.</p>
      {s.warnings.map((w) => <p key={w} className="help" style={{ color: "var(--warn-text)" }} data-testid="warning">⚠ {w}</p>)}
    </div>
  );
}
