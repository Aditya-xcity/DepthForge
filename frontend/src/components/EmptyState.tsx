import { useState } from "react";
import { ImagePlus, Github } from "lucide-react";
import type { SampleInfo } from "../types";
import { REPO_URL } from "../backend";

interface Props { samples: SampleInfo[]; canUpload: boolean; staticMode: boolean; onFile: (f: File | undefined) => void; onSample: (s: SampleInfo) => void; localDemo: boolean }

export default function EmptyState({ samples, canUpload, staticMode, onFile, onSample, localDemo }: Props) {
  const [drag, setDrag] = useState(false);
  const enabled = canUpload && !localDemo;
  return (
    <div className="empty" data-testid="empty-state">
      <div className="empty-inner">
        <div>
          <h1>One photo in.<br />A 3D scene out.</h1>
          <p className="lead">DepthForge estimates how far away every pixel is with a pretrained depth model, then lifts the photo into an interactive point cloud or mesh you can orbit, measure roughly, and export.</p>
        </div>
        <div className={"drop" + (drag ? " drag" : "") + (enabled ? "" : " disabled")} data-testid="dropzone"
          onDragOver={(e) => { e.preventDefault(); if (enabled) setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); if (enabled) onFile(e.dataTransfer.files[0]); }}>
          <ImagePlus size={34} strokeWidth={1.6} />
          {enabled ? (
            <>
              <span className="t">Drop a photo here</span>
              <span className="muted">PNG, JPEG or WebP</span>
              <label className="btn primary lg" style={{ cursor: "pointer" }}>Open Image…
                <input type="file" accept="image/png,image/jpeg,image/webp" hidden data-testid="file-input" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />
              </label>
            </>
          ) : (
            <>
              <span className="t">{staticMode ? "Custom photos run in the local app" : "Uploads are off in demo mode"}</span>
              <span className="muted" style={{ maxWidth: 480 }}>
                {staticMode
                  ? "Depth estimation needs the model, which can't run on GitHub Pages. This page replays real, precomputed model outputs for the samples below. Download DepthForge to use your own images."
                  : "Demo mode only reconstructs the bundled samples. Start with scripts\\start.ps1 -Mode cpu to use your own images."}
              </span>
              {staticMode && <a className="btn lg" href={REPO_URL + "#quick-start-windows"} target="_blank" rel="noreferrer"><Github size={17} /> Run it locally</a>}
              <input type="file" hidden disabled data-testid="file-input" />
            </>
          )}
        </div>
        <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 10 }}>
            <h3 style={{ fontSize: 17 }}>Try a sample</h3><span className="muted" style={{ fontSize: 13 }}>One click. {staticMode ? "Precomputed depth." : "Instant in demo mode, ~4 s with live CPU inference."}</span>
          </div>
          <div className="sample-row">
            {samples.filter((s) => s.public !== false).map((s) => (
              <button key={s.id} className="sample-card" onClick={() => onSample(s)} data-testid={`sample-${s.id}`}>
                <div className="im"><img src={s.thumb_url} alt="" /><span className="tag">{s.scene_type}</span></div>
                <b>{s.title.replace(/ \((indoor|outdoor)(, private)?\)/, "")}</b>
              </button>
            ))}
          </div>
        </div>
        <div className="how" aria-label="How it works">
          <div><span className="n">1</span><span>A pretrained network predicts a depth value for every pixel.</span></div>
          <div><span className="n">2</span><span>Each pixel is projected into 3D with a pinhole camera model.</span></div>
          <div><span className="n">3</span><span>Neighbouring points form triangles; stretched ones are filtered out.</span></div>
        </div>
      </div>
    </div>
  );
}
