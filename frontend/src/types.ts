export type ModelKey = "relative" | "metric";
export type SceneType = "indoor" | "outdoor" | "unknown";
export type ViewKind = "points" | "mesh";
export type Budget = "low" | "balanced" | "high";

export interface Health {
  status: string;
  version: string;
  mode: "auto" | "cpu" | "cuda" | "demo" | "static";
  device: string;
  loaded_models: string[];
  weights_cached: Record<string, boolean>;
  limits: { max_upload_mb: number; max_pixels: number; formats: string[] };
  assets?: { research_ply?: boolean };
}

export interface SampleInfo {
  id: string;
  title: string;
  scene_type: SceneType;
  thumb_url: string;
  public?: boolean;
  attribution?: { author: string; license: string; source_url: string; license_url: string };
}

export interface ImageInfo {
  image_id: string;
  name: string;
  width: number;
  height: number;
  original_size: [number, number];
  scene_type: SceneType;
  preview_url: string;
  sample_id?: string;
}

export interface ReconParams {
  model: ModelKey;
  calibrated: boolean;
  scene_type: SceneType;
  fov: number;
  max_side: number;
  step: number;
  max_rel_jump: number | null;
  grazing_deg: number | null;
  smooth: boolean;
  drop_isolated_points: boolean;
  relative_offset: number;
}

export interface ReconStats {
  reconstruction_id: string;
  image_id: string;
  params: ReconParams;
  model: { key: ModelKey; hf_repo: string; kind: string };
  calibration: { requested: boolean; applied: boolean; factor: number | null; domain: string };
  unit: "m" | "arbitrary";
  warnings: string[];
  timings: { inference_ms: number; reconstruction_ms: number; depth_cache_hit: boolean };
  source: "model" | "precomputed";
  device: string;
  depth: { min: number; max: number; median: number; unit: string; shape: [number, number] };
  input: { width: number; height: number; original_size: [number, number] };
  mesh: { vertex_count: number; face_count: number; removed_faces_discontinuity: number; removed_faces_grazing: number };
  points: { count: number };
  bbox: { width: number; height: number; depth: number; unit: string; note: string };
  depth_url: string;
}

export interface ParsedGeometry {
  positions: Float32Array; // viewer frame, Y-up
  colors: Uint8Array; // RGB
  indices: Uint32Array | null;
  vertexCount: number;
  faceCount: number;
  bboxMin: [number, number, number];
  bboxMax: [number, number, number];
}

export const BUDGETS: Record<Budget, number> = { low: 50_000, balanced: 120_000, high: 300_000 };

export const DEFAULT_PARAMS: ReconParams = {
  model: "metric", calibrated: true, scene_type: "indoor", fov: 75, max_side: 768, step: 2,
  max_rel_jump: 0.08, grazing_deg: null, smooth: false, drop_isolated_points: false, relative_offset: 0.5,
};
