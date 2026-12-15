/**
 * Local reconstruction library (IndexedDB). What is genuinely persisted: project name, dates, settings
 * (parameters), a small thumbnail, and either a reference to a bundled sample or the uploaded image
 * (downscaled JPEG). Geometry is NOT stored; it is rebuilt when a project is reopened.
 */
import type { ReconParams } from "../types";

export interface Project {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  thumb: string; // small JPEG data URL
  source: { type: "sample"; id: string } | { type: "upload"; fileName: string; blob: Blob };
  scene_type: string;
  params: ReconParams;
  kind: "points" | "mesh";
}

const DB = "depthforge-library";
const STORE = "projects";
let dbp: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "id" });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((res, rej) => {
    const q = fn(db.transaction(STORE, mode).objectStore(STORE));
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error);
  });
}

export const libraryAvailable = () => typeof indexedDB !== "undefined";
export const listProjects = async (): Promise<Project[]> => (await tx<Project[]>("readonly", (s) => s.getAll())).sort((a, b) => b.updatedAt - a.updatedAt);
export const getProject = (id: string) => tx<Project | undefined>("readonly", (s) => s.get(id));
export const putProject = (p: Project) => tx("readwrite", (s) => s.put(p));
export const deleteProject = (id: string) => tx("readwrite", (s) => s.delete(id));
export const clearProjects = () => tx("readwrite", (s) => s.clear());

export async function renameProject(id: string, name: string) {
  const p = await getProject(id);
  if (p) await putProject({ ...p, name: name.trim() || p.name, updatedAt: Date.now() });
}

export async function storageEstimate(): Promise<{ projects: number; bytes: number }> {
  const all = await listProjects();
  const bytes = all.reduce((n, p) => n + p.thumb.length + (p.source.type === "upload" ? p.source.blob.size : 0), 0);
  return { projects: all.length, bytes };
}

export const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));

/** Downscale any image URL/blob to a small JPEG data URL (thumbnail) or blob (stored upload). */
export async function downscale(src: string | Blob, maxSide: number, quality = 0.8): Promise<{ dataUrl: string; blob: Blob }> {
  const url = typeof src === "string" ? src : URL.createObjectURL(src);
  const img = new Image();
  img.crossOrigin = "anonymous";
  await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error("image load failed")); img.src = url; });
  const k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  if (typeof src !== "string") URL.revokeObjectURL(url);
  const blob = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("encode failed"))), "image/jpeg", quality));
  return { dataUrl: c.toDataURL("image/jpeg", quality), blob };
}
