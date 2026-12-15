/**
 * Static adapter for the GitHub Pages demo. No server, no model weights.
 *  - depth: REAL precomputed Depth Anything V2 outputs (public/demo/<sample>/depth_*.png, 16-bit packed)
 *  - geometry: rebuilt here in the browser with the TS port of the Python engine (lib/geometry.ts)
 * Custom-image inference is not available (and is not faked).
 */
import type { ImageInfo, ReconParams, ReconStats, SampleInfo } from "../types";
import { ApiError, stepForBudget, type Backend } from "./types";
import { CALIBRATION_FACTOR, applyCalibration, buildGeometry, normalizeDepth, relativeToDistance, toPlyBlob } from "../lib/geometry";

interface ManifestModel { file: string; vis: string; min: number; max: number; width: number; height: number }
interface ManifestSample { id: string; title: string; scene_type: SampleInfo["scene_type"]; image: string; thumb: string; attribution: NonNullable<SampleInfo["attribution"]>; models: Record<"relative" | "metric", ManifestModel> }
interface Manifest { samples: ManifestSample[] }

const url = (p: string) => new URL(p, document.baseURI).toString();
let manifestP: Promise<Manifest> | null = null;
const manifest = (): Promise<Manifest> => (manifestP ??= fetch(url("demo/manifest.json")).then((r) => { if (!r.ok) throw new ApiError(r.status, "demo manifest missing"); return r.json(); }));

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new ApiError(404, `failed to load ${src}`)); i.src = src; });
}
const toRGBA = (img: HTMLImageElement, w: number, h: number) => {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const x = c.getContext("2d", { willReadFrequently: true })!; x.drawImage(img, 0, 0, w, h);
  return x.getImageData(0, 0, w, h);
};

const rawCache = new Map<string, { depth: Float32Array; w: number; h: number }>();
const rgbaCache = new Map<string, Uint8ClampedArray>();

async function raw(s: ManifestSample, model: "relative" | "metric") {
  const key = `${s.id}|${model}`;
  const hit = rawCache.get(key);
  if (hit) return { ...hit, hit: true };
  const m = s.models[model];
  const d = toRGBA(await loadImage(url(m.file)), m.width, m.height).data;
  const depth = new Float32Array(m.width * m.height);
  for (let i = 0; i < depth.length; i++) depth[i] = (((d[i * 4] << 8) | d[i * 4 + 1]) / 65535) * (m.max - m.min) + m.min;
  const v = { depth, w: m.width, h: m.height };
  rawCache.set(key, v);
  return { ...v, hit: false };
}

interface Rec { p: ReconParams; depth: Float32Array; w: number; h: number; rgba: Uint8ClampedArray; stats: ReconStats }
const recs = new Map<string, Rec>();
let counter = 0;

const median = (a: Float32Array) => { const c = Float32Array.from(a).sort(); return c[c.length >> 1]; };

export const staticBackend: Backend = {
  kind: "static",
  canUpload: false,
  formats: ["ply"],
  async health() {
    return { status: "ok", version: "static", mode: "static", device: "browser", loaded_models: [], weights_cached: {}, limits: { max_upload_mb: 0, max_pixels: 0, formats: [] } };
  },
  async samples() {
    return (await manifest()).samples.map((s) => ({ id: s.id, title: s.title, scene_type: s.scene_type, thumb_url: url(s.thumb), public: true, attribution: s.attribution }));
  },
  async openSample(id) {
    const s = (await manifest()).samples.find((x) => x.id === id);
    if (!s) throw new ApiError(404, "unknown sample");
    const img = await loadImage(url(s.image));
    return { image_id: s.id, sample_id: s.id, name: s.title, width: img.naturalWidth, height: img.naturalHeight, original_size: [img.naturalWidth, img.naturalHeight], scene_type: s.scene_type, preview_url: url(s.image) };
  },
  async upload() {
    throw new ApiError(501, "Custom images need real model inference, which is not available in the static demo. Run DepthForge locally to use your own photos.");
  },
  async reconstruct(img: ImageInfo, p: ReconParams): Promise<ReconStats> {
    const s = (await manifest()).samples.find((x) => x.id === img.image_id);
    if (!s) throw new ApiError(404, "unknown sample");
    const r = await raw(s, p.model);
    let rgba = rgbaCache.get(s.id);
    if (!rgba) { rgba = toRGBA(await loadImage(url(s.image)), r.w, r.h).data; rgbaCache.set(s.id, rgba); }

    const warnings: string[] = [];
    let depth = p.model === "relative" ? relativeToDistance(normalizeDepth(r.depth), p.relative_offset) : r.depth;
    let applied = false;
    if (p.model === "relative") {
      if (p.calibrated) warnings.push("Calibration applies only to the metric model; ignored for relative depth.");
    } else {
      if (p.calibrated) {
        if (p.scene_type === "indoor") { depth = applyCalibration(depth); applied = true; }
        else warnings.push(`Calibration NOT applied: it was derived on indoor scenes (NYU Depth V2) and scene_type is '${p.scene_type}'.`);
      }
      if (p.scene_type === "outdoor") warnings.push("The metric model is trained for indoor scenes; outdoor distances are unreliable.");
    }
    const t0 = performance.now();
    const opts = { fov: p.fov, step: p.step, maxRelJump: p.max_rel_jump, grazingDeg: p.grazing_deg, dropIsolated: p.drop_isolated_points };
    const mesh = buildGeometry(depth, r.w, r.h, rgba, { ...opts, mesh: true });
    const pts = buildGeometry(depth, r.w, r.h, rgba, { ...opts, mesh: false });
    const ms = performance.now() - t0;
    let dmin = Infinity, dmax = -Infinity;
    for (let i = 0; i < depth.length; i++) { if (depth[i] < dmin) dmin = depth[i]; if (depth[i] > dmax) dmax = depth[i]; }
    const rid = `s${++counter}`;
    const unit = p.model === "metric" ? "m" : "arbitrary";
    const stats: ReconStats = {
      reconstruction_id: rid, image_id: img.image_id, params: p,
      model: { key: p.model, hf_repo: p.model === "metric" ? "depth-anything/Depth-Anything-V2-Metric-Indoor-Small-hf" : "depth-anything/Depth-Anything-V2-Small-hf", kind: p.model },
      calibration: { requested: p.calibrated, applied, factor: applied ? CALIBRATION_FACTOR : null, domain: "indoor" },
      unit, warnings,
      timings: { inference_ms: 0, reconstruction_ms: ms, depth_cache_hit: r.hit },
      source: "precomputed", device: "precomputed depth · geometry rebuilt in browser",
      depth: { min: dmin, max: dmax, median: median(depth), unit: unit === "m" ? "m" : "arbitrary", shape: [r.h, r.w] },
      input: { width: r.w, height: r.h, original_size: img.original_size },
      mesh: { vertex_count: mesh.vertexCount, face_count: mesh.faceCount, removed_faces_discontinuity: mesh.removedDiscontinuity, removed_faces_grazing: mesh.removedGrazing },
      points: { count: pts.vertexCount },
      bbox: {
        width: mesh.bboxMax[0] - mesh.bboxMin[0], height: mesh.bboxMax[1] - mesh.bboxMin[1], depth: mesh.bboxMax[2] - mesh.bboxMin[2], unit,
        note: unit === "m" ? "Model-estimated extents; not verified against physical measurements." : "Arbitrary units (relative depth).",
      },
      depth_url: url(s.models[p.model].vis),
    };
    recs.set(rid, { p, depth, w: r.w, h: r.h, rgba, stats });
    if (recs.size > 24) recs.delete(recs.keys().next().value as string);
    return stats;
  },
  async geometry(rid, kind, maxPoints) {
    const r = recs.get(rid);
    if (!r) throw new ApiError(404, "unknown reconstruction");
    const full = kind === "mesh" ? r.stats.mesh.vertex_count : r.stats.points.count;
    const step = stepForBudget(full, r.p.step, maxPoints);
    const g = buildGeometry(r.depth, r.w, r.h, r.rgba, { fov: r.p.fov, step, mesh: kind === "mesh", maxRelJump: r.p.max_rel_jump, grazingDeg: r.p.grazing_deg, dropIsolated: r.p.drop_isolated_points });
    return { g, step };
  },
  async download(rid, kind, format) {
    if (format !== "ply") throw new ApiError(501, "GLB export needs the local application.");
    const r = recs.get(rid);
    if (!r) throw new ApiError(404, "unknown reconstruction");
    const g = buildGeometry(r.depth, r.w, r.h, r.rgba, { fov: r.p.fov, step: r.p.step, mesh: kind === "mesh", maxRelJump: r.p.max_rel_jump, grazingDeg: r.p.grazing_deg, dropIsolated: r.p.drop_isolated_points });
    return { blob: toPlyBlob(g), filename: `depthforge_${r.stats.image_id}_${kind}.ply` };
  },
};
