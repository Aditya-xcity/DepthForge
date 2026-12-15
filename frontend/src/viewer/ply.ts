import type { ParsedGeometry } from "../types";

const SIZES: Record<string, number> = {
  char: 1, int8: 1, uchar: 1, uint8: 1, short: 2, int16: 2, ushort: 2, uint16: 2,
  int: 4, int32: 4, uint: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8,
};

interface Prop { name: string; type: string; listCount?: string; listItem?: string }
interface Element { name: string; count: number; props: Prop[] }

function read(dv: DataView, off: number, type: string, le: boolean): number {
  switch (type) {
    case "char": case "int8": return dv.getInt8(off);
    case "uchar": case "uint8": return dv.getUint8(off);
    case "short": case "int16": return dv.getInt16(off, le);
    case "ushort": case "uint16": return dv.getUint16(off, le);
    case "int": case "int32": return dv.getInt32(off, le);
    case "uint": case "uint32": return dv.getUint32(off, le);
    case "float": case "float32": return dv.getFloat32(off, le);
    case "double": case "float64": return dv.getFloat64(off, le);
    default: throw new Error(`unsupported PLY type ${type}`);
  }
}

/** Is this PLY written by DepthForge (Y-up viewer frame)? Otherwise assume the notebook's Z-up frame. */
export function isDepthForgePly(buf: ArrayBuffer): boolean {
  return new TextDecoder().decode(new Uint8Array(buf, 0, Math.min(buf.byteLength, 600))).includes("DepthForge export");
}

/** Minimal PLY reader: ascii / binary little+big endian; x y z, optional red green blue, optional faces. */
export function parsePly(buf: ArrayBuffer, zUp: boolean): ParsedGeometry {
  const bytes = new Uint8Array(buf);
  const probe = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.length, 4096)));
  const endIdx = probe.indexOf("end_header");
  if (!probe.startsWith("ply") || endIdx < 0) throw new Error("Not a PLY file");
  let dataStart = endIdx + "end_header".length;
  while (bytes[dataStart] === 13) dataStart++; // \r
  if (bytes[dataStart] === 10) dataStart++; // \n
  const lines = probe.slice(0, endIdx).split(/\r?\n/);
  let format = "ascii";
  const els: Element[] = [];
  for (const ln of lines) {
    const t = ln.trim().split(/\s+/);
    if (t[0] === "format") format = t[1];
    else if (t[0] === "element") els.push({ name: t[1], count: parseInt(t[2], 10), props: [] });
    else if (t[0] === "property" && els.length) {
      if (t[1] === "list") els[els.length - 1].props.push({ name: t[4], type: "list", listCount: t[2], listItem: t[3] });
      else els[els.length - 1].props.push({ name: t[2], type: t[1] });
    }
  }
  const vEl = els.find((e) => e.name === "vertex");
  if (!vEl) throw new Error("PLY has no vertex element");
  const n = vEl.count;
  const positions = new Float32Array(n * 3);
  const colors = new Uint8Array(n * 3).fill(200);
  const faces: number[] = [];
  const names = vEl.props.map((p) => p.name);
  const ix = names.indexOf("x"), iy = names.indexOf("y"), iz = names.indexOf("z");
  const ir = names.indexOf("red"), ig = names.indexOf("green"), ib = names.indexOf("blue");
  if (ix < 0 || iy < 0 || iz < 0) throw new Error("PLY vertices need x, y, z");

  const put = (i: number, row: number[]) => {
    const x = row[ix], y = row[iy], z = row[iz];
    // Notebook frame is Z-up with y = depth; map to Three's Y-up with the camera looking down -Z.
    if (zUp) { positions[i * 3] = x; positions[i * 3 + 1] = z; positions[i * 3 + 2] = -y; }
    else { positions[i * 3] = x; positions[i * 3 + 1] = y; positions[i * 3 + 2] = z; }
    if (ir >= 0) { colors[i * 3] = row[ir]; colors[i * 3 + 1] = row[ig]; colors[i * 3 + 2] = row[ib]; }
  };

  if (format === "ascii") {
    const body = new TextDecoder().decode(bytes.subarray(dataStart)).split(/\r?\n/);
    let li = 0;
    for (let i = 0; i < n; i++) put(i, body[li++].trim().split(/\s+/).map(Number));
    const fEl = els.find((e) => e.name === "face");
    if (fEl) for (let i = 0; i < fEl.count; i++) {
      const t = body[li++].trim().split(/\s+/).map(Number);
      for (let k = 1; k + 1 < t[0]; k++) faces.push(t[1], t[1 + k], t[2 + k]);
    }
  } else {
    const le = format === "binary_little_endian";
    const dv = new DataView(buf, dataStart);
    let off = 0;
    const row = new Array<number>(vEl.props.length);
    for (let i = 0; i < n; i++) {
      for (let p = 0; p < vEl.props.length; p++) {
        const ty = vEl.props[p].type;
        row[p] = read(dv, off, ty, le);
        off += SIZES[ty];
      }
      put(i, row);
    }
    const fEl = els.find((e) => e.name === "face");
    if (fEl && els.indexOf(fEl) === els.indexOf(vEl) + 1) {
      for (let i = 0; i < fEl.count; i++) {
        for (const p of fEl.props) {
          if (p.type !== "list") { off += SIZES[p.type]; continue; }
          const cnt = read(dv, off, p.listCount!, le);
          off += SIZES[p.listCount!];
          const idx: number[] = [];
          for (let k = 0; k < cnt; k++) { idx.push(read(dv, off, p.listItem!, le)); off += SIZES[p.listItem!]; }
          if (p.name.startsWith("vertex_ind")) for (let k = 1; k + 1 < cnt; k++) faces.push(idx[0], idx[k], idx[k + 1]);
        }
      }
    }
  }
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) {
    const v = positions[i * 3 + a];
    if (v < min[a]) min[a] = v;
    if (v > max[a]) max[a] = v;
  }
  return {
    positions, colors, indices: faces.length ? new Uint32Array(faces) : null,
    vertexCount: n, faceCount: faces.length / 3, bboxMin: min, bboxMax: max,
  };
}
