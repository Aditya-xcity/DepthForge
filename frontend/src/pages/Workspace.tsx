import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Columns2, Download, FileUp, Image as ImageIcon, Maximize, Minimize, PanelRight, Box, ScatterChart, FolderOpen } from "lucide-react";
import { ApiError, backend } from "../backend";
import { BUDGETS, DEFAULT_PARAMS, type Budget, type ImageInfo, type ParsedGeometry, type ReconParams, type ReconStats, type SampleInfo, type ViewKind } from "../types";
import { IconButton, Menu, Segmented, useToast } from "../components/ui";
import ViewerPanel, { type ShownGeometry } from "../components/ViewerPanel";
import Inspector from "../components/Inspector";
import EmptyState from "../components/EmptyState";
import CompareModal from "../components/Compare";
import Toolbar from "../shell/Toolbar";
import { useShell } from "../shell/context";
import type { Viewer3D } from "../viewer/Viewer3D";
import { isDepthForgePly, parsePly } from "../viewer/ply";
import { updateSettings, useSettings } from "../lib/settings";
import { downscale, getProject, newId, putProject, renameProject, libraryAvailable, type Project } from "../lib/library";
import { session } from "../lib/session";

const fmtN = (n: number) => n.toLocaleString("en-US");

export default function Workspace() {
  const { health, offline, query } = useShell();
  const settings = useSettings();
  const isStatic = backend.kind === "static";
  const localDemo = health?.mode === "demo";

  const [samples, setSamples] = useState<SampleInfo[]>([]);
  const [image, setImage] = useState<ImageInfo | null>(session.image);
  const [params, setParams] = useState<ReconParams>(session.params ?? DEFAULT_PARAMS);
  const [kind, setKind] = useState<ViewKind>(session.kind ?? settings.defaultView);
  const [budget, setBudget] = useState<Budget>(settings.defaultPreview);
  const [wireframe, setWireframe] = useState(false);
  const [stats, setStats] = useState<ReconStats | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previewInfo, setPreviewInfo] = useState("");
  const [imported, setImported] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [inspectorOpen, setInspectorOpen] = useState(() => innerWidth > 900);
  const [trayOpen, setTrayOpen] = useState(true);
  const [compare, setCompare] = useState<null | "compare" | "original" | "depth">(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [full, setFull] = useState(false);
  const [name, setName] = useState(session.name);
  const [toast, showToast] = useToast();

  const viewerRef = useRef<Viewer3D | null>(null);
  const vpRef = useRef<HTMLDivElement | null>(null);
  const shown = useRef<ShownGeometry | null>(null);
  const seq = useRef(0);
  const ctl = useRef<AbortController | null>(null);
  const cache = useRef(new Map<string, { g: ParsedGeometry; step: number }>());
  const resetNext = useRef(true);
  const statsRef = useRef<ReconStats | null>(null); statsRef.current = stats;
  const kindRef = useRef(kind); kindRef.current = kind;
  const busyRef = useRef(busy); busyRef.current = busy;
  const effBudget: Budget = settings.performanceMode ? "low" : budget;
  const budgetRef = useRef(effBudget); budgetRef.current = effBudget;
  const uploadBlob = useRef<{ blob: Blob; fileName: string } | null>(session.upload);
  const projectRef = useRef<Project | null>(null);

  const eligible = params.model === "metric" && params.scene_type === "indoor";
  const effective = useMemo<ReconParams>(() => ({ ...params, calibrated: params.calibrated && eligible }), [params, eligible]);

  useEffect(() => { backend.samples().then(setSamples).catch(() => undefined); }, []);
  useEffect(() => { session.image = image; session.params = params; session.kind = kind; session.name = name; session.upload = uploadBlob.current; }, [image, params, kind, name]);

  const show = useCallback((g: ParsedGeometry, k: ViewKind, step: number) => {
    shown.current = { g, kind: k, reset: resetNext.current };
    resetNext.current = false;
    setPreviewInfo(`${fmtN(g.vertexCount)} ${k === "mesh" ? `verts · ${fmtN(g.faceCount)} faces` : "points"} · preview 1 in ${step}`);
    setTick((t) => t + 1);
  }, []);

  const fetchGeometry = useCallback(async (rid: string, k: ViewKind, b: Budget, signal: AbortSignal) => {
    const key = `${rid}|${k}|${b}`;
    let hit = cache.current.get(key);
    if (!hit) {
      hit = await backend.geometry(rid, k, BUDGETS[b], signal);
      cache.current.set(key, hit);
      while (cache.current.size > 4) cache.current.delete(cache.current.keys().next().value as string);
    }
    return hit;
  }, []);

  const saveProject = useCallback(async (img: ImageInfo, p: ReconParams, k: ViewKind) => {
    if (!libraryAvailable()) return;
    try {
      let proj = projectRef.current;
      if (!proj) {
        const thumb = (await downscale(img.preview_url, 360, 0.75)).dataUrl;
        let source: Project["source"];
        if (img.sample_id) source = { type: "sample", id: img.sample_id };
        else if (uploadBlob.current) source = { type: "upload", fileName: uploadBlob.current.fileName, blob: uploadBlob.current.blob };
        else return;
        proj = { id: newId(), name: session.name || img.name, createdAt: Date.now(), updatedAt: Date.now(), thumb, source, scene_type: img.scene_type, params: p, kind: k };
      } else proj = { ...proj, params: p, kind: k, updatedAt: Date.now() };
      projectRef.current = proj;
      session.projectId = proj.id;
      await putProject(proj);
    } catch { /* persistence is best-effort; never block the viewer */ }
  }, []);

  const run = useCallback(async (img: ImageInfo, p: ReconParams) => {
    ctl.current?.abort();
    const c = new AbortController();
    ctl.current = c;
    const my = ++seq.current;
    setError(null);
    const cold = backend.kind === "local" && health && health.mode !== "demo" && !health.weights_cached[p.model] && !health.loaded_models.includes(p.model);
    setBusy(cold ? "Downloading model weights (~100 MB, first run only) and estimating depth…" : backend.kind === "static" ? "Building geometry…" : "Estimating depth and building geometry…");
    try {
      const s = await backend.reconstruct(img, p, c.signal);
      if (my !== seq.current) return;
      setStats(s);
      const kk = kindRef.current, bb = budgetRef.current;
      const { g, step } = await fetchGeometry(s.reconstruction_id, kk, bb, c.signal);
      if (my !== seq.current) return;
      show(g, kk, step);
      setImported(null);
      void saveProject(img, p, kk);
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
      setError(e instanceof ApiError ? e.message : `Request failed: ${(e as Error).message}`);
    } finally {
      if (my === seq.current) setBusy(null);
    }
  }, [fetchGeometry, show, health, saveProject]);

  const paramKey = JSON.stringify(effective);
  useEffect(() => {
    if (!image) return;
    const t = setTimeout(() => { void run(image, effective); }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [image, paramKey]);

  // Points/mesh or preview-quality changes only re-fetch geometry for the existing reconstruction.
  useEffect(() => {
    const s = statsRef.current;
    if (!s || imported || busyRef.current) return;
    const c = new AbortController();
    const my = ++seq.current;
    fetchGeometry(s.reconstruction_id, kind, effBudget, c.signal)
      .then(({ g, step }) => { if (my === seq.current) show(g, kind, step); })
      .catch((e) => { if ((e as Error).name !== "AbortError") setError((e as Error).message); });
    return () => c.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, effBudget]);

  const patch = useCallback((p: Partial<ReconParams>) => setParams((o) => ({ ...o, ...p })), []);

  const adopt = useCallback((img: ImageInfo, p?: ReconParams, project?: Project) => {
    cache.current.clear();
    resetNext.current = true;
    projectRef.current = project ?? null;
    session.projectId = project?.id ?? null;
    setStats(null); setImported(null); setImage(img);
    setName(project?.name ?? img.name.replace(/\.[a-z0-9]+$/i, ""));
    session.name = project?.name ?? img.name.replace(/\.[a-z0-9]+$/i, "");
    setParams(p ?? ((o) => ({ ...o, scene_type: img.scene_type }) as ReconParams)(params));
  }, [params]);

  const pickSample = useCallback(async (s: SampleInfo) => {
    try { setError(null); setBusy("Opening sample…"); uploadBlob.current = null; adopt(await backend.openSample(s.id)); }
    catch (e) { setError((e as Error).message); setBusy(null); }
  }, [adopt]);

  const onFile = useCallback(async (file: File | undefined) => {
    if (!file) return;
    if (!backend.canUpload) { setError("Custom images need real model inference. Run DepthForge locally to use your own photos."); return; }
    const maxMb = health?.limits.max_upload_mb ?? 15;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { setError("Unsupported file type. Use PNG, JPEG or WebP."); return; }
    if (file.size > maxMb * 1024 * 1024) { setError(`File is larger than ${maxMb} MB.`); return; }
    try {
      setError(null); setBusy("Uploading…");
      const stored = await downscale(file, 1600, 0.88).catch(() => null);
      uploadBlob.current = { blob: stored?.blob ?? file, fileName: file.name };
      adopt(await backend.upload(file, params.scene_type));
    } catch (e) { setError((e as Error).message); setBusy(null); }
  }, [adopt, health, params.scene_type]);

  // Reopen a saved project (?project=<id>)
  const projectId = query.get("project");
  useEffect(() => {
    if (!projectId || projectId === projectRef.current?.id) return;
    (async () => {
      const p = await getProject(projectId);
      if (!p) { setError("That project no longer exists."); return; }
      try {
        setBusy("Reopening project…");
        let img: ImageInfo;
        if (p.source.type === "sample") { uploadBlob.current = null; img = await backend.openSample(p.source.id); }
        else {
          if (!backend.canUpload) { setBusy(null); setError("This project uses a custom image, which needs the local application."); return; }
          uploadBlob.current = { blob: p.source.blob, fileName: p.source.fileName };
          img = await backend.upload(new File([p.source.blob], p.source.fileName, { type: "image/jpeg" }), p.scene_type as never);
        }
        setKind(p.kind);
        adopt(img, p.params, p);
      } catch (e) { setError((e as Error).message); setBusy(null); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  // Open a sample chosen in the gallery (?sample=<id>)
  const sampleParam = query.get("sample");
  useEffect(() => {
    if (!sampleParam || image?.sample_id === sampleParam) return;
    backend.samples().then((l) => { const s = l.find((x) => x.id === sampleParam); if (s) void pickSample(s); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sampleParam]);

  const loadPly = useCallback(async (buf: ArrayBuffer, label: string) => {
    try {
      seq.current++; ctl.current?.abort(); setBusy(null); setError(null);
      const g = parsePly(buf, !isDepthForgePly(buf));
      resetNext.current = true;
      setImported(`Imported ${label}: ${fmtN(g.vertexCount)} points${g.faceCount ? `, ${fmtN(g.faceCount)} faces` : ""}. Loaded directly; no inference involved.`);
      const k: ViewKind = g.indices ? "mesh" : "points";
      setKind(k);
      shown.current = { g, kind: k, reset: true };
      setPreviewInfo(`${fmtN(g.vertexCount)} points · imported PLY`);
      setTick((t) => t + 1);
    } catch (e) { setError(`Could not read PLY: ${(e as Error).message}`); }
  }, []);

  const clearImported = () => {
    setImported(null);
    const s = statsRef.current;
    if (s) { const c = new AbortController(); fetchGeometry(s.reconstruction_id, kind, effBudget, c.signal).then(({ g, step }) => show(g, kind, step)); }
    else { shown.current = null; setTick((t) => t + 1); }
  };

  const rename = async (n: string) => {
    setName(n); session.name = n;
    if (projectRef.current) { projectRef.current = { ...projectRef.current, name: n }; await renameProject(projectRef.current.id, n); }
  };

  const doExport = async (k: ViewKind, f: "ply" | "glb") => {
    setExportOpen(false);
    if (!stats) return;
    try {
      showToast(`Preparing ${k} .${f}…`);
      const { blob, filename } = await backend.download(stats.reconstruction_id, k, f);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = `${(name || "depthforge").replace(/[^\w.-]+/g, "_")}_${filename}`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      showToast(`Saved ${(blob.size / 1e6).toFixed(1)} MB`);
    } catch (e) { setError((e as Error).message); }
  };

  const toggleFull = async () => {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await vpRef.current?.requestFullscreen?.();
  };
  useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);

  const canExport = !!stats && !busy && !imported;
  const chip = stats && !imported ? (
    <>
      <b>{stats.model.key === "metric" ? "Metric" : "Relative"}</b>
      <span className="dim">{params.scene_type}</span>
      <span className="dim" data-testid="chip-calib">{stats.calibration.applied ? `calibrated ×${stats.calibration.factor?.toFixed(3)}` : stats.model.key === "metric" ? "uncalibrated" : "unit-less"}</span>
    </>
  ) : null;

  const tray = image && stats && trayOpen && !imported ? (
    <div className="float vp-tray" data-testid="tray">
      <button className="tray-item" onClick={() => setCompare("original")} data-testid="open-original"><img src={image.preview_url} alt="Original" /><span>Original</span></button>
      <button className="tray-item" onClick={() => setCompare("depth")} data-testid="open-depth"><img src={stats.depth_url} alt="Depth map" data-testid="depth-img" /><span>Depth ({stats.source === "precomputed" ? "precomputed" : "live"})</span></button>
    </div>
  ) : null;

  const showEmpty = !image && !imported && !busy;
  return (
    <>
      <Toolbar
        title={imported ? "Imported PLY" : image ? name : "DepthForge"} onRename={image && !imported ? rename : undefined}
        center={image || imported ? (
          <Segmented<ViewKind> label="Geometry type" block={false} value={kind} onChange={setKind} testPrefix="view"
            options={[{ value: "points", label: <><ScatterChart size={14} style={{ verticalAlign: -2, marginRight: 5 }} /><span className="lbl-sm">Points</span></> }, { value: "mesh", label: <><Box size={14} style={{ verticalAlign: -2, marginRight: 5 }} /><span className="lbl-sm">Mesh</span></> }]} />
        ) : null}
        right={<>
          <Menu open={importOpen} setOpen={setImportOpen} button={
            <button className="btn tb-hide-sm" onClick={() => setImportOpen((o) => !o)} data-testid="import-menu"><FileUp size={16} /> Import</button>}>
            <label role="menuitem" className="btn" style={{ width: "100%", justifyContent: "flex-start", background: "none", opacity: backend.canUpload && !localDemo ? 1 : .45 }} data-tip={backend.canUpload && !localDemo ? undefined : isStatic ? "Custom photos run in the local app" : "Disabled in demo mode"}>
              <ImageIcon size={16} /> Image…
              <input type="file" hidden accept="image/png,image/jpeg,image/webp" disabled={!backend.canUpload || localDemo} data-testid="import-image" onChange={(e) => { setImportOpen(false); void onFile(e.target.files?.[0]); e.target.value = ""; }} />
            </label>
            <label role="menuitem" className="btn" style={{ width: "100%", justifyContent: "flex-start", background: "none" }}>
              <FolderOpen size={16} /> PLY file…
              <input type="file" hidden accept=".ply" data-testid="ply-input" onChange={async (e) => { const f = e.target.files?.[0]; setImportOpen(false); if (f) await loadPly(await f.arrayBuffer(), f.name); e.target.value = ""; }} />
            </label>
            {backend.researchPly && health?.assets?.research_ply && <button role="menuitem" data-testid="load-research-ply" onClick={async () => { setImportOpen(false); try { await loadPly(await backend.researchPly!(), "research point cloud (notebook)"); } catch (e) { setError((e as Error).message); } }}>Research point cloud</button>}
          </Menu>
          <IconButton className="tb-hide-xs" label="Original and depth comparison" onClick={() => setCompare("compare")} disabled={!stats} testId="open-compare"><Columns2 size={18} /></IconButton>
          <IconButton className="tb-hide-xs" label={trayOpen ? "Hide previews" : "Show previews"} pressed={trayOpen} onClick={() => setTrayOpen((o) => !o)} testId="toggle-previews"><ImageIcon size={18} /></IconButton>
          <IconButton className="tb-hide-xs" label={full ? "Exit fullscreen" : "Fullscreen"} onClick={toggleFull} testId="fullscreen">{full ? <Minimize size={18} /> : <Maximize size={18} />}</IconButton>
          <Menu open={exportOpen} setOpen={setExportOpen} button={
            <button className="btn primary" disabled={!canExport} onClick={() => setExportOpen((o) => !o)} data-testid="export-menu"><Download size={16} /> <span className="lbl-sm">Export</span></button>}>
            <div className="hd">Mesh</div>
            <button onClick={() => doExport("mesh", "ply")} data-testid="dl-mesh-ply">PLY</button>
            <button onClick={() => doExport("mesh", "glb")} disabled={!backend.formats.includes("glb")} data-testid="dl-mesh-glb" data-tip={backend.formats.includes("glb") ? undefined : "GLB needs the local application"}>GLB</button>
            <hr /><div className="hd">Point cloud</div>
            <button onClick={() => doExport("points", "ply")} data-testid="dl-points-ply">PLY</button>
            <button onClick={() => doExport("points", "glb")} disabled={!backend.formats.includes("glb")} data-testid="dl-points-glb">GLB</button>
          </Menu>
          <IconButton label={inspectorOpen ? "Hide inspector" : "Show inspector"} pressed={inspectorOpen} onClick={() => setInspectorOpen((o) => !o)} testId="toggle-inspector"><PanelRight size={18} /></IconButton>
        </>}
      />
      <div className={"ws" + (inspectorOpen ? "" : " insp-closed")}>
        <ViewerPanel
          shown={shown} viewerRef={viewerRef} vpRef={vpRef} tick={tick} kind={kind} pointSize={settings.pointSize} wireframe={wireframe} onWireframe={setWireframe}
          busy={busy} error={error} warnings={imported ? [] : stats?.warnings ?? []} chip={chip} statsText={previewInfo} tray={tray}
          banner={imported ? <><span>{imported}</span><button className="btn" onClick={clearImported}>Close</button></> : null}
          overlay={showEmpty ? <EmptyState samples={samples} canUpload={backend.canUpload} staticMode={isStatic} localDemo={!!localDemo} onFile={onFile} onSample={pickSample} /> : null}
          fallback={image ? <div className="fallback" data-testid="webgl-fallback"><b>WebGL is not available, so the 3D viewer can't start.</b><span>The original image and depth map are still available from the previews.</span>{image && <img src={image.preview_url} alt="Original" style={{ maxWidth: "70%", borderRadius: 10 }} />}</div> : undefined}
        />
        <Inspector params={params} patch={patch} eligible={eligible} staticMode={isStatic} localDemo={!!localDemo}
          budget={budget} onBudget={setBudget} pointSize={settings.pointSize} onPointSize={(v) => updateSettings({ pointSize: v })}
          wireframe={wireframe} onWireframe={setWireframe} kindIsMesh={kind === "mesh"} stats={stats} budgetPoints={BUDGETS[effBudget]} />
      </div>
      {compare && image && stats && <CompareModal original={image.preview_url} depth={stats.depth_url} initial={compare} onClose={() => setCompare(null)} />}
      {offline && <div className="toast" role="alert">Backend offline. Start it with scripts\start.ps1</div>}
      {toast}
    </>
  );
}
