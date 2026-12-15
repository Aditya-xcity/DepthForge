import { useEffect, useState } from "react";
import Toolbar from "../shell/Toolbar";
import { useShell } from "../shell/context";
import { Segmented, Switch } from "../components/ui";
import { resetSettings, updateSettings, useSettings } from "../lib/settings";
import { clearProjects, libraryAvailable, storageEstimate } from "../lib/library";
import { backend, REPO_URL } from "../backend";
import type { Budget, ViewKind } from "../types";

const SECTIONS = ["General", "Appearance", "Rendering", "Performance", "Model management", "Storage", "About DepthForge"] as const;
interface ModelInfo { key: string; hf_repo: string; kind: string; license: string; loaded: boolean; weights_cached: boolean }

export default function Settings() {
  const s = useSettings();
  const { health } = useShell();
  const [models, setModels] = useState<ModelInfo[] | null>(null);
  const [store, setStore] = useState<{ projects: number; bytes: number } | null>(null);
  const [cleared, setCleared] = useState(false);

  useEffect(() => { if (backend.kind === "local") fetch("/api/models").then((r) => r.json()).then((j) => setModels(j.models)).catch(() => setModels([])); }, []);
  useEffect(() => { if (libraryAvailable()) storageEstimate().then(setStore).catch(() => setStore({ projects: 0, bytes: 0 })); }, [cleared]);
  const go = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: s.reduceMotion ? "auto" : "smooth", block: "start" });
  const slug = (t: string) => "set-" + t.toLowerCase().replace(/[^a-z]+/g, "-");

  return (
    <>
      <Toolbar title="Settings" />
      <div className="page" data-testid="settings-page">
        <div className="set-wrap">
          <nav className="set-nav" aria-label="Settings sections">
            {SECTIONS.map((t) => <button key={t} className="nav-item" onClick={() => go(slug(t))}>{t}</button>)}
          </nav>
          <div>
            <h1 className="page-title">Settings</h1>
            <p className="page-sub">Preferences are stored in this browser only.</p>

            <h2 id={slug("General")}>General</h2>
            <div className="set-group">
              <div className="row"><span>Default geometry view<span className="desc">Used when you open the workspace.</span></span>
                <Segmented<ViewKind> label="Default geometry view" block={false} value={s.defaultView} onChange={(v) => updateSettings({ defaultView: v })} testPrefix="def-view" options={[{ value: "points", label: "Points" }, { value: "mesh", label: "Mesh" }]} /></div>
              <div className="row"><span>Reset preferences<span className="desc">Restores every setting on this page to its default.</span></span>
                <button className="btn" onClick={resetSettings} data-testid="reset-settings">Reset</button></div>
            </div>

            <h2 id={slug("Appearance")}>Appearance</h2>
            <div className="set-group">
              <div className="row"><span>Theme<span className="desc">System follows your operating system.</span></span>
                <Segmented<"system" | "light" | "dark"> label="Appearance" block={false} value={s.appearance} onChange={(v) => updateSettings({ appearance: v })} testPrefix="theme"
                  options={[{ value: "system", label: "System" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }]} /></div>
              <Switch id="rm" label="Reduce motion" desc="Disables transitions and the landing page's slow rotation." checked={s.reduceMotion} onChange={(v) => updateSettings({ reduceMotion: v })} />
            </div>

            <h2 id={slug("Rendering")}>Rendering</h2>
            <div className="set-group">
              <div className="row"><span>Default preview quality<span className="desc">Maximum points drawn in the viewer: 50k / 120k / 300k.</span></span>
                <Segmented<Budget> label="Default preview quality" block={false} value={s.defaultPreview} onChange={(v) => updateSettings({ defaultPreview: v })} testPrefix="def-budget"
                  options={[{ value: "low", label: "Low" }, { value: "balanced", label: "Medium" }, { value: "high", label: "High" }]} /></div>
              <Switch id="grid" label="Reference grid" checked={s.showGrid} onChange={(v) => updateSettings({ showGrid: v })} />
              <Switch id="axes" label="Orientation axes" checked={s.showAxes} onChange={(v) => updateSettings({ showAxes: v })} />
            </div>

            <h2 id={slug("Performance")}>Performance</h2>
            <div className="set-group">
              <Switch id="perf" label="Performance mode" desc="Renders at 1× pixel ratio, removes translucent blur, and caps preview quality at Low. Recommended for integrated graphics." checked={s.performanceMode} onChange={(v) => updateSettings({ performanceMode: v })} />
            </div>

            <h2 id={slug("Model management")}>Model management</h2>
            <div className="set-group">
              {backend.kind === "static" ? (
                <div className="row col"><span>Pretrained models are not loaded in this demo.</span><span className="desc">The public demo replays precomputed outputs of Depth Anything V2 Small (relative) and Metric-Indoor-Small. Run DepthForge locally to download the weights (about 100 MB each) and process your own images.</span></div>
              ) : !models ? <div className="row">Loading…</div> : (
                <>
                  {health?.mode === "demo" && <div className="row col"><span className="desc">Demo mode never loads weights.</span></div>}
                  {models.map((m) => (
                    <div className="row" key={m.key}>
                      <span><b>{m.key === "metric" ? "Metric Indoor Small" : "Relative Small"}</b><span className="desc mono">{m.hf_repo}</span><span className="desc">{m.license}</span></span>
                      <span className="muted" style={{ textAlign: "right", fontSize: 13 }}>{m.loaded ? "Loaded in memory" : m.weights_cached ? "Downloaded" : "Not downloaded"}</span>
                    </div>
                  ))}
                </>
              )}
            </div>

            <h2 id={slug("Storage")}>Storage</h2>
            <div className="set-group">
              <div className="row"><span>Saved reconstructions<span className="desc" data-testid="storage-info">{store ? `${store.projects} project${store.projects === 1 ? "" : "s"} · ${(store.bytes / 1024).toFixed(0)} KB (thumbnails and uploaded images only; geometry is never stored)` : "…"}</span></span>
                <button className="btn danger" disabled={!store?.projects} data-testid="clear-library" onClick={async () => { if (confirm("Delete all saved reconstructions from this browser?")) { await clearProjects(); setCleared((c) => !c); } }}>Clear library</button></div>
            </div>

            <h2 id={slug("About DepthForge")}>About DepthForge</h2>
            <div className="set-group">
              <div className="row"><span>Version</span><span className="muted mono">{health?.version ?? "…"}{backend.kind === "static" ? " · static demo" : ` · ${health?.mode ?? ""}`}</span></div>
              <div className="row"><span>Author</span><span className="muted">Aditya Bhardwaj</span></div>
              <div className="row"><span>License</span><span className="muted">MIT (code). Models and datasets carry their own terms.</span></div>
              <div className="row"><span>Source</span><a href={REPO_URL} target="_blank" rel="noreferrer" style={{ color: "var(--accent)" }}>GitHub repository</a></div>
              <div className="row col"><span className="desc">DepthForge uses pretrained Depth Anything V2 models plus a fitted scale factor. It does not train a new network, and reconstructed dimensions are not validated against physical measurements.</span></div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
