import type { Health, ImageInfo, ParsedGeometry, ReconParams, ReconStats, SampleInfo } from "../types";
import { ApiError, type Backend } from "./types";

async function check(r: Response): Promise<Response> {
  if (r.ok) return r;
  let msg = `${r.status} ${r.statusText}`;
  try {
    const j = await r.json();
    if (typeof j.detail === "string") msg = j.detail;
    else if (Array.isArray(j.detail)) msg = j.detail.map((d: { loc?: string[]; msg: string }) => `${d.loc?.slice(1).join(".")}: ${d.msg}`).join("; ");
  } catch { /* non-JSON body */ }
  throw new ApiError(r.status, msg);
}
const json = async <T,>(r: Response): Promise<T> => (await check(r)).json() as Promise<T>;

/** Layout: [u32 headerLen][JSON header][f32 xyz][u8 rgb padded to 4][u32 indices]. */
export function parseGeometryBuffer(buf: ArrayBuffer): ParsedGeometry {
  const hl = new DataView(buf).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
  const n: number = head.vertexCount, f: number = head.faceCount;
  let off = 4 + hl;
  const positions = new Float32Array(buf, off, n * 3); off += n * 12;
  const colors = new Uint8Array(buf, off, n * 3); off += n * 3 + ((4 - ((n * 3) % 4)) % 4);
  const indices = f > 0 ? new Uint32Array(buf, off, f * 3) : null;
  return { positions, colors, indices, vertexCount: n, faceCount: f, bboxMin: head.bboxMin, bboxMax: head.bboxMax };
}

export const localBackend: Backend = {
  kind: "local",
  canUpload: true,
  formats: ["ply", "glb"],
  health: (signal) => fetch("/api/health", { signal }).then((r) => json<Health>(r)),
  async samples() {
    const s = await fetch("/api/samples").then((r) => json<(Omit<SampleInfo, "thumb_url"> & { image_url: string })[]>(r));
    return s.map(({ image_url, ...rest }) => ({ ...rest, thumb_url: image_url }));
  },
  async openSample(id) {
    const i = await fetch(`/api/samples/${id}/load`, { method: "POST" }).then((r) => json<ImageInfo>(r));
    return { ...i, sample_id: id };
  },
  upload(file, scene) {
    const f = new FormData();
    f.append("file", file);
    f.append("scene_type", scene);
    return fetch("/api/images", { method: "POST", body: f }).then((r) => json<ImageInfo>(r));
  },
  reconstruct: (img: ImageInfo, p: ReconParams, signal?: AbortSignal) =>
    fetch("/api/reconstructions", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image_id: img.image_id, ...p }), signal,
    }).then((r) => json<ReconStats>(r)),
  async geometry(rid, kind, maxPoints, signal) {
    const r = await check(await fetch(`/api/reconstructions/${rid}/geometry?kind=${kind}&max_points=${maxPoints}`, { signal }));
    return { g: parseGeometryBuffer(await r.arrayBuffer()), step: Number(r.headers.get("x-preview-step") ?? 1) };
  },
  async download(rid, kind, format) {
    const r = await check(await fetch(`/api/reconstructions/${rid}/download?kind=${kind}&format=${format}`));
    return { blob: await r.blob(), filename: `depthforge_${kind}_${rid}.${format}` };
  },
  researchPly: () => fetch("/api/assets/research-cloud.ply").then(async (r) => (await check(r)).arrayBuffer()),
};
