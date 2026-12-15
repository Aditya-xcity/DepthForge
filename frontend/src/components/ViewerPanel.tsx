import { useEffect, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import { Axis3d, Grid3x3, RotateCcw, Waypoints } from "lucide-react";
import { Viewer3D } from "../viewer/Viewer3D";
import type { ParsedGeometry, ViewKind } from "../types";
import { IconButton, Spinner } from "./ui";
import { updateSettings, useSettings } from "../lib/settings";

export interface ShownGeometry { g: ParsedGeometry; kind: ViewKind; reset: boolean }

interface Props {
  shown: MutableRefObject<ShownGeometry | null>;
  viewerRef: MutableRefObject<Viewer3D | null>;
  vpRef: MutableRefObject<HTMLDivElement | null>;
  tick: number; // bumped by the parent when `shown` changes, so geometry never lives in React state
  kind: ViewKind;
  pointSize: number;
  wireframe: boolean;
  onWireframe: (b: boolean) => void;
  busy: string | null;
  error: string | null;
  banner: ReactNode;
  warnings: string[];
  chip: ReactNode;
  statsText: string;
  tray: ReactNode;
  overlay?: ReactNode; // empty state
  fallback?: ReactNode; // shown instead of the canvas when WebGL is unavailable
}

export default function ViewerPanel(p: Props) {
  const { shown, viewerRef, tick, kind, pointSize, wireframe } = p;
  const host = useRef<HTMLDivElement>(null);
  const [glLost, setGlLost] = useState(false);
  const [supported] = useState(() => Viewer3D.supported());
  const s = useSettings();

  useEffect(() => {
    if (!supported) return;
    const v = new Viewer3D(host.current!);
    v.onContextLost = () => setGlLost(true);
    viewerRef.current = v;
    (window as unknown as { __dfViewer?: Viewer3D }).__dfViewer = v; // inspection hook for e2e tests
    const dark = () => v.setTheme(document.documentElement.dataset.theme === "dark");
    dark();
    window.addEventListener("depthforge:theme", dark);
    const cur = shown.current;
    if (cur) v.setGeometry(cur.g, cur.kind, !cur.reset);
    return () => { window.removeEventListener("depthforge:theme", dark); v.dispose(); viewerRef.current = null; };
  }, [viewerRef, shown, supported]);

  useEffect(() => {
    const cur = shown.current;
    const v = viewerRef.current;
    if (cur && v) { v.setGeometry(cur.g, cur.kind, !cur.reset); cur.reset = false; v.setPointSize(pointSize); v.setWireframe(wireframe); }
  }, [tick]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { viewerRef.current?.setPointSize(pointSize); }, [pointSize, viewerRef]);
  useEffect(() => { viewerRef.current?.setWireframe(wireframe); }, [wireframe, viewerRef]);
  useEffect(() => { viewerRef.current?.setGrid(s.showGrid); }, [s.showGrid, viewerRef, tick]);
  useEffect(() => { viewerRef.current?.setAxes(s.showAxes); }, [s.showAxes, viewerRef]);
  useEffect(() => { viewerRef.current?.setPerformance(s.performanceMode); }, [s.performanceMode, viewerRef]);

  return (
    <div className="viewport" data-testid="viewport" ref={p.vpRef}>
      {supported ? <div className="canvas-host" ref={host} /> : (p.fallback ?? <div className="fallback"><b>WebGL is not available in this browser.</b><span>The 3D viewer needs WebGL. The original image and depth map are still shown below.</span></div>)}
      {p.chip && <div className="float vp-chip" data-testid="chip">{p.chip}</div>}
      {p.statsText && <div className="float vp-stats" data-testid="preview-info">{p.statsText}</div>}
      {p.banner && <div className="float vp-banner" data-testid="banner">{p.banner}</div>}
      {p.warnings.length > 0 && !p.banner && <ul className="float vp-warn" data-testid="vp-warnings">{p.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
      {supported && (
        <div className="float vp-controls" role="toolbar" aria-label="Viewport">
          <IconButton label="Reference grid" pressed={s.showGrid} onClick={() => updateSettings({ showGrid: !s.showGrid })} testId="toggle-grid" tipPos="top"><Grid3x3 size={18} /></IconButton>
          <IconButton label="Orientation axes" pressed={s.showAxes} onClick={() => updateSettings({ showAxes: !s.showAxes })} testId="toggle-axes" tipPos="top"><Axis3d size={18} /></IconButton>
          <IconButton label="Wireframe (mesh)" pressed={wireframe} disabled={kind !== "mesh"} onClick={() => p.onWireframe(!wireframe)} testId="toggle-wire" tipPos="top"><Waypoints size={18} /></IconButton>
          <IconButton label="Reset camera" onClick={() => viewerRef.current?.resetCamera()} testId="reset-camera" tipPos="top"><RotateCcw size={18} /></IconButton>
        </div>
      )}
      {p.tray}
      {p.overlay}
      {p.busy && <div className="vp-overlay" data-testid="busy"><div className="box"><Spinner /><span>{p.busy}</span></div></div>}
      {p.error && <div className="float vp-error" role="alert" data-testid="error">{p.error}</div>}
      {glLost && <div className="float vp-error" role="alert">The WebGL context was lost. Reload the page to continue.</div>}
    </div>
  );
}
