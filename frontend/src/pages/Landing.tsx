import { useEffect, useRef, useState } from "react";
import { ArrowRight, Github, Moon, Play, Sun } from "lucide-react";
import { backend, REPO_URL } from "../backend";
import { Viewer3D } from "../viewer/Viewer3D";
import { WordmarkLogo } from "../components/ui";
import { updateSettings, useSettings, resolvedTheme } from "../lib/settings";
import { DEFAULT_PARAMS } from "../types";
import data from "../data/benchmark.json";
import { useShell } from "../shell/context";

/** Public entry page for the GitHub Pages build. The hero is the real engine on a real (CC0) sample. */
export default function Landing() {
  const { go } = useShell();
  const s = useSettings();
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "nogl" | "error">("loading");
  const [info, setInfo] = useState("");

  useEffect(() => {
    if (!Viewer3D.supported()) { setState("nogl"); return; }
    let dead = false;
    const v = new Viewer3D(host.current!);
    const dark = () => v.setTheme(document.documentElement.dataset.theme === "dark");
    dark();
    window.addEventListener("depthforge:theme", dark);
    v.setAxes(false);
    (async () => {
      try {
        const img = await backend.openSample("study-room");
        const st = await backend.reconstruct(img, { ...DEFAULT_PARAMS, step: 3 });
        const { g, step } = await backend.geometry(st.reconstruction_id, "points", 70_000);
        if (dead) return;
        v.setPointSize(2.6);
        v.setGeometry(g, "points");
        v.setAutoRotate(!document.documentElement.dataset.motion?.includes("reduce"), 0.7);
        setInfo(`${g.vertexCount.toLocaleString()} points · precomputed depth, geometry built in your browser (1 in ${step})`);
        setState("ready");
      } catch { if (!dead) setState("error"); }
    })();
    return () => { dead = true; window.removeEventListener("depthforge:theme", dark); v.dispose(); };
  }, []);

  const theme = resolvedTheme(s);
  return (
    <div className="land" data-testid="landing">
      <nav className="land-nav">
        <a className="wordmark" href="#/"><span style={{ color: "var(--accent)", display: "grid" }}><WordmarkLogo size={24} /></span>DepthForge</a>
        <span className="sp" />
        <a className="l hide-xs" href="#/research">Research</a>
        <a className="l hide-xs" href={REPO_URL} target="_blank" rel="noreferrer">GitHub</a>
        <button className="icon-btn" aria-label={theme === "dark" ? "Switch to light appearance" : "Switch to dark appearance"} onClick={() => updateSettings({ appearance: theme === "dark" ? "light" : "dark" })} data-testid="landing-theme">{theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}</button>
      </nav>

      <section className="hero">
        <div>
          <h1>One photograph.<br />A scene you can walk around.</h1>
          <p className="lead">DepthForge turns a single image into an interactive 3D point cloud and mesh using a pretrained monocular depth model, a pinhole camera, and a measured scale calibration for indoor scenes.</p>
          <div className="ctas">
            <button className="btn primary lg" onClick={() => go("/app")} data-testid="launch-demo"><Play size={17} /> Launch Interactive Demo</button>
            <button className="btn lg" onClick={() => go("/research")} data-testid="view-research">View Research</button>
          </div>
          <p className="note">The model's depth outputs for these samples were precomputed. Everything you see in 3D is rebuilt live in your browser. Custom photos need the <a href={REPO_URL + "#quick-start-windows"} target="_blank" rel="noreferrer" style={{ textDecoration: "underline" }}>local app</a>.</p>
        </div>
        <div className="hero-view" aria-label="Interactive 3D reconstruction. Drag to orbit.">
          <div ref={host} style={{ position: "absolute", inset: 0 }} data-testid="hero-canvas-host" />
          {state === "loading" && <div className="fallback" style={{ position: "absolute", inset: 0 }}><span className="spinner" /><span>Loading real depth data…</span></div>}
          {state === "nogl" && <div className="fallback" style={{ position: "absolute", inset: 0 }} data-testid="webgl-fallback"><b>3D preview unavailable</b><span>This browser has no WebGL. The launch button still works if your browser supports it.</span></div>}
          {state === "error" && <div className="fallback" style={{ position: "absolute", inset: 0 }}><span>Couldn't load the demo data.</span></div>}
          {state === "ready" && <span className="cap" data-testid="hero-caption">Drag to orbit · {info}</span>}
        </div>
      </section>

      <section className="land-sec">
        <h2>Verified results, honestly scoped</h2>
        <p className="muted" style={{ maxWidth: "56ch" }}>On {data.n} held-out indoor images from NYU Depth V2, one fitted scale factor lowered the metric model's mean depth error. This evaluates depth maps, not 3D reconstruction accuracy.</p>
        <div className="stat-row" style={{ margin: "20px 0 8px" }}>
          <div className="stat"><b>{data.mae_reduction_pct.toFixed(2)}<em>%</em></b><span>lower mean absolute error</span></div>
          <div className="stat"><b>{data.images_improved}<em>/{data.n}</em></b><span>images improved</span></div>
          <div className="stat"><b>{data.calibration_factor}</b><span>calibration factor (indoor only)</span></div>
        </div>
        <a href="#/research" style={{ color: "var(--accent)", fontWeight: 500 }}>Methodology, splits and limitations <ArrowRight size={14} style={{ verticalAlign: -2 }} /></a>
      </section>

      <section className="land-sec">
        <h2>How it works</h2>
        <div className="pipeline" style={{ color: "var(--text)" }}>
          <div><b>Estimate depth</b><span>Depth Anything V2 predicts distance for every pixel.</span></div>
          <div><b>Calibrate</b><span>Metric depth × 0.867, applied to indoor scenes only; refused elsewhere.</span></div>
          <div><b>Back-project</b><span>Pinhole model with an assumed field of view lifts pixels into 3D.</span></div>
          <div><b>Mesh &amp; filter</b><span>Grid triangulation; triangles over large depth jumps are dropped.</span></div>
        </div>
      </section>

      <section className="land-sec">
        <h2>Limitations</h2>
        <ul style={{ lineHeight: 1.6, maxWidth: "62ch", paddingLeft: 20 }}>
          <li>Pretrained models plus one fitted scalar. No network was trained here.</li>
          <li>One photo shows only visible surfaces; hidden geometry is not reconstructed.</li>
          <li>Field of view is assumed, so real-world dimensions are unvalidated.</li>
          <li>Calibration was fitted on indoor scenes and is disabled for outdoor ones.</li>
        </ul>
        <h2 style={{ marginTop: 40 }}>Built with</h2>
        <div className="stack">{["PyTorch", "Depth Anything V2", "FastAPI", "React", "TypeScript", "Three.js", "Vite", "NumPy"].map((t) => <span key={t}>{t}</span>)}</div>
        <div className="ctas" style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 22 }}>
          <a className="btn" href={REPO_URL} target="_blank" rel="noreferrer"><Github size={16} /> View on GitHub</a>
          <a className="btn" href={REPO_URL + "#quick-start-windows"} target="_blank" rel="noreferrer">Run locally</a>
        </div>
      </section>
      <footer className="land-foot">
        <span>Created by Aditya Bhardwaj · MIT license</span>
        <span>Sample photographs: CC0 via Wikimedia Commons (see Sample Gallery for credits)</span>
      </footer>
    </div>
  );
}
