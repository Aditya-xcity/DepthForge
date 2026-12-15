import { useSyncExternalStore } from "react";
import type { Budget, ViewKind } from "../types";

export interface Settings {
  appearance: "system" | "light" | "dark";
  defaultView: ViewKind;
  defaultPreview: Budget;
  performanceMode: boolean;
  reduceMotion: boolean;
  showGrid: boolean;
  showAxes: boolean;
  pointSize: number;
}

const KEY = "depthforge.settings.v1";
const systemReduce = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
export const defaultSettings = (): Settings => ({
  appearance: "system",
  defaultView: "points",
  defaultPreview: (navigator.hardwareConcurrency ?? 4) <= 4 ? "low" : "balanced",
  performanceMode: (navigator.hardwareConcurrency ?? 4) <= 2,
  reduceMotion: systemReduce(),
  showGrid: false,
  showAxes: true,
  pointSize: 3,
});

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...defaultSettings(), ...JSON.parse(raw) };
  } catch { /* storage blocked: run with defaults */ }
  return defaultSettings();
}

let state = load();
const subs = new Set<() => void>();
export const getSettings = () => state;
export function updateSettings(p: Partial<Settings>) {
  state = { ...state, ...p };
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* not persisted */ }
  apply();
  subs.forEach((f) => f());
}
export function resetSettings() {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
  state = defaultSettings();
  apply();
  subs.forEach((f) => f());
}
export function useSettings(): Settings {
  return useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb); }, getSettings);
}

export function resolvedTheme(s: Settings = state): "light" | "dark" {
  if (s.appearance !== "system") return s.appearance;
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/** Apply appearance / motion / performance flags to <html> so CSS can react without re-rendering React. */
export function apply() {
  const r = document.documentElement;
  r.dataset.theme = resolvedTheme();
  r.dataset.motion = state.reduceMotion ? "reduce" : "full";
  r.dataset.perf = state.performanceMode ? "on" : "off";
  window.dispatchEvent(new Event("depthforge:theme"));
}
apply();
if (typeof matchMedia !== "undefined") matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => state.appearance === "system" && apply());
