/**
 * TypeScript port of backend/depthforge/{geometry,meshing}.py used by the static (GitHub Pages) demo
 * to rebuild geometry in the browser from the precomputed depth maps. Same maths, same frame
 * conventions (viewer frame: x right, y up, z toward viewer). Parity with the Python engine is
 * checked by e2e/static.mjs against reference counts in public/demo/parity.json.
 */
import type { ParsedGeometry } from "../types";

export const CALIBRATION_FACTOR = 0.86700934;

export function normalizeDepth(d: Float32Array): Float32Array {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < d.length; i++) { const v = d[i]; if (Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } }
  if (!Number.isFinite(lo)) throw new Error("depth map contains no finite values");
  const out = new Float32Array(d.length);
  const den = hi - lo + 1e-8;
  for (let i = 0; i < d.length; i++) out[i] = Number.isFinite(d[i]) ? (d[i] - lo) / den : 0;
  return out;
}

export const relativeToDistance = (n: Float32Array, offset = 0.5): Float32Array => n.map((v) => 1 / (v + offset));
export const applyCalibration = (d: Float32Array, f = CALIBRATION_FACTOR): Float32Array => d.map((v) => v * f);
export const focalFromHfov = (w: number, fov: number) => w / (2 * Math.tan((fov * Math.PI) / 360));

export interface BuildOptions {
  fov: number; step: number; mesh: boolean;
  maxRelJump: number | null; grazingDeg: number | null; dropIsolated?: boolean; compact?: boolean;
}
export interface BuiltGeometry extends ParsedGeometry { removedDiscontinuity: number; removedGrazing: number }

export function buildGeometry(depth: Float32Array, w: number, h: number, rgba: Uint8ClampedArray, o: BuildOptions): BuiltGeometry {
  const { step } = o;
  const cols = Math.ceil(w / step), rows = Math.ceil(h / step), n = rows * cols;
  const f = focalFromHfov(w, o.fov), cx = w / 2, cy = h / 2;
  const cam = new Float32Array(n * 3); // camera frame (x, y down, z forward)
  const ok = new Uint8Array(n);
  const colors = new Uint8Array(n * 3);
  for (let r = 0; r < rows; r++) {
    const v = r * step;
    for (let c = 0; c < cols; c++) {
      const u = c * step, i = r * cols + c, z = depth[v * w + u];
      cam[i * 3] = ((u - cx) * z) / f; cam[i * 3 + 1] = ((v - cy) * z) / f; cam[i * 3 + 2] = z;
      ok[i] = Number.isFinite(z) && z > 0 ? 1 : 0;
      const p = (v * w + u) * 4;
      colors[i * 3] = rgba[p]; colors[i * 3 + 1] = rgba[p + 1]; colors[i * 3 + 2] = rgba[p + 2];
    }
  }
  const needFaces = o.mesh || !!o.dropIsolated;
  let faces = new Uint32Array(0);
  let rmDisc = 0, rmGraze = 0;
  if (needFaces && rows > 1 && cols > 1) {
    const buf = new Uint32Array((rows - 1) * (cols - 1) * 6);
    let m = 0;
    const cosLimit = o.grazingDeg === null ? -1 : Math.cos((o.grazingDeg * Math.PI) / 180);
    const tri = (a: number, b: number, c: number) => {
      if (!(ok[a] && ok[b] && ok[c])) return;
      const za = cam[a * 3 + 2], zb = cam[b * 3 + 2], zc = cam[c * 3 + 2];
      if (o.maxRelJump !== null) {
        const mx = Math.max(za, zb, zc), mn = Math.min(za, zb, zc), mean = (za + zb + zc) / 3;
        if (!((mx - mn) / Math.max(mean, 1e-9) < o.maxRelJump)) { rmDisc++; return; }
      }
      if (o.grazingDeg !== null) {
        const ax = cam[a * 3], ay = cam[a * 3 + 1], bx = cam[b * 3], by = cam[b * 3 + 1], bz = zb, cxx = cam[c * 3], cyy = cam[c * 3 + 1];
        const e1x = bx - ax, e1y = by - ay, e1z = bz - za, e2x = cxx - ax, e2y = cyy - ay, e2z = zc - za;
        const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
        const gx = (ax + bx + cxx) / 3, gy = (ay + by + cyy) / 3, gz = (za + zb + zc) / 3;
        const nn = Math.hypot(nx, ny, nz), gn = Math.hypot(gx, gy, gz);
        const cos = nn > 0 && gn > 0 ? Math.abs(nx * gx + ny * gy + nz * gz) / (nn * gn) : 0;
        if (!(cos >= cosLimit)) { rmGraze++; return; }
      }
      buf[m++] = a; buf[m++] = b; buf[m++] = c;
    };
    for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c, b = a + 1, d = a + cols, e = d + 1;
      tri(a, d, b); tri(b, d, e);
    }
    faces = buf.slice(0, m);
  }

  const sel = new Uint8Array(n); // vertices to keep
  if (o.mesh) {
    if (o.compact !== false) for (let i = 0; i < faces.length; i++) sel[faces[i]] = 1; else sel.fill(1);
  } else {
    for (let i = 0; i < n; i++) sel[i] = ok[i];
    if (o.dropIsolated) { const used = new Uint8Array(n); for (let i = 0; i < faces.length; i++) used[faces[i]] = 1; for (let i = 0; i < n; i++) sel[i] &= used[i]; }
  }
  const remap = new Int32Array(n);
  let k = 0;
  for (let i = 0; i < n; i++) remap[i] = sel[i] ? k++ : -1;
  const positions = new Float32Array(k * 3), outColors = new Uint8Array(k * 3);
  const min: [number, number, number] = [Infinity, Infinity, Infinity], max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) {
    const j = remap[i];
    if (j < 0) continue;
    const p = [cam[i * 3], -cam[i * 3 + 1], -cam[i * 3 + 2]];
    for (let a = 0; a < 3; a++) { positions[j * 3 + a] = p[a]; if (p[a] < min[a]) min[a] = p[a]; if (p[a] > max[a]) max[a] = p[a]; }
    outColors[j * 3] = colors[i * 3]; outColors[j * 3 + 1] = colors[i * 3 + 1]; outColors[j * 3 + 2] = colors[i * 3 + 2];
  }
  let indices: Uint32Array | null = null;
  if (o.mesh) { indices = new Uint32Array(faces.length); for (let i = 0; i < faces.length; i++) indices[i] = remap[faces[i]]; }
  return { positions, colors: outColors, indices, vertexCount: k, faceCount: o.mesh ? faces.length / 3 : 0, bboxMin: min, bboxMax: max, removedDiscontinuity: rmDisc, removedGrazing: rmGraze };
}

/** Binary little-endian PLY identical in layout to backend/depthforge/exporters.py. */
export function toPlyBlob(g: ParsedGeometry): Blob {
  const mesh = !!g.indices;
  const header = ["ply", "format binary_little_endian 1.0", "comment DepthForge export; frame: x right, y up, z toward viewer",
    `element vertex ${g.vertexCount}`, "property float x", "property float y", "property float z",
    "property uchar red", "property uchar green", "property uchar blue",
    ...(mesh ? [`element face ${g.faceCount}`, "property list uchar int vertex_indices"] : []), "end_header\n"].join("\n");
  const head = new TextEncoder().encode(header);
  const vb = new ArrayBuffer(g.vertexCount * 15), vd = new DataView(vb);
  for (let i = 0; i < g.vertexCount; i++) {
    const o = i * 15;
    vd.setFloat32(o, g.positions[i * 3], true); vd.setFloat32(o + 4, g.positions[i * 3 + 1], true); vd.setFloat32(o + 8, g.positions[i * 3 + 2], true);
    vd.setUint8(o + 12, g.colors[i * 3]); vd.setUint8(o + 13, g.colors[i * 3 + 1]); vd.setUint8(o + 14, g.colors[i * 3 + 2]);
  }
  const parts: BlobPart[] = [head, vb];
  if (mesh) {
    const fb = new ArrayBuffer(g.faceCount * 13), fd = new DataView(fb);
    for (let i = 0; i < g.faceCount; i++) {
      const o = i * 13; fd.setUint8(o, 3);
      for (let a = 0; a < 3; a++) fd.setInt32(o + 1 + a * 4, g.indices![i * 3 + a], true);
    }
    parts.push(fb);
  }
  return new Blob(parts, { type: "application/octet-stream" });
}
