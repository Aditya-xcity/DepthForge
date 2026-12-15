import type { Health, ImageInfo, ParsedGeometry, ReconParams, ReconStats, SampleInfo, SceneType, ViewKind } from "../types";

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** Everything the UI needs from "the engine". Two adapters implement it:
 *  - local : FastAPI backend (real CPU/CUDA inference, uploads, GLB export)
 *  - static: GitHub Pages demo (precomputed depth maps + geometry rebuilt in the browser) */
export interface Backend {
  kind: "local" | "static";
  canUpload: boolean;
  formats: ("ply" | "glb")[];
  health(signal?: AbortSignal): Promise<Health>;
  samples(): Promise<SampleInfo[]>;
  openSample(id: string): Promise<ImageInfo>;
  upload(file: File, scene: SceneType): Promise<ImageInfo>;
  reconstruct(img: ImageInfo, p: ReconParams, signal?: AbortSignal): Promise<ReconStats>;
  geometry(rid: string, kind: ViewKind, maxPoints: number, signal?: AbortSignal): Promise<{ g: ParsedGeometry; step: number }>;
  download(rid: string, kind: ViewKind, format: "ply" | "glb"): Promise<{ blob: Blob; filename: string }>;
  researchPly?(): Promise<ArrayBuffer>;
}

export const stepForBudget = (fullCount: number, baseStep: number, maxPoints: number) =>
  fullCount <= maxPoints ? baseStep : Math.max(baseStep, Math.ceil(baseStep * Math.sqrt(fullCount / maxPoints)));
