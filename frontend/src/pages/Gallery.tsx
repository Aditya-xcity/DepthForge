import { useEffect, useState } from "react";
import { backend } from "../backend";
import type { SampleInfo } from "../types";
import Toolbar from "../shell/Toolbar";
import { useShell } from "../shell/context";

export default function Gallery() {
  const { go } = useShell();
  const [samples, setSamples] = useState<SampleInfo[]>([]);
  useEffect(() => { backend.samples().then(setSamples).catch(() => undefined); }, []);
  return (
    <>
      <Toolbar title="Sample Gallery" />
      <div className="page"><div className="page-inner">
        <h1 className="page-title">Sample Gallery</h1>
        <p className="page-sub">Open any sample as a full reconstruction. {backend.kind === "static" ? "Depth maps are real precomputed Depth Anything V2 outputs; geometry is rebuilt live in your browser." : "Depth is computed live, or replayed from precomputed output in demo mode."}</p>
        <div className="proj-grid" data-testid="gallery-grid">
          {samples.map((s) => (
            <div className="proj" key={s.id}>
              <button className="im" onClick={() => go("/app", { sample: s.id })} aria-label={`Open ${s.title}`} data-testid={`gallery-${s.id}`}><img src={s.thumb_url} alt={s.title} loading="lazy" /></button>
              <div className="nm">{s.title.replace(/ \((indoor|outdoor)(, private)?\)/, "")}</div>
              <div className="dt">{s.scene_type}{s.public === false ? " · private, not published" : ""}</div>
              {s.attribution && <div className="dt" style={{ fontSize: 12 }}>
                Photo: {s.attribution.author} · <a href={s.attribution.source_url} target="_blank" rel="noreferrer" style={{ textDecoration: "underline" }}>{s.attribution.license}</a> via Wikimedia Commons
              </div>}
            </div>
          ))}
        </div>
      </div></div>
    </>
  );
}
