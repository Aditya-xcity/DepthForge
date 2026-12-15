import { useRef, useState } from "react";
import { ChevronsLeftRight } from "lucide-react";
import { Modal, Segmented } from "./ui";

type Mode = "compare" | "original" | "depth";

/** Before/after viewer: draggable divider between the original photo and its estimated depth map. */
export default function CompareModal({ original, depth, initial = "compare", onClose }: { original: string; depth: string; initial?: Mode; onClose: () => void }) {
  const [mode, setMode] = useState<Mode>(initial);
  const [pos, setPos] = useState(50);
  const box = useRef<HTMLDivElement>(null);
  const move = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    setPos(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)));
  };
  return (
    <Modal title="Original and depth" onClose={onClose}
      footer={<><span className="muted" style={{ fontSize: 12.5 }}>Depth: bright = near, dark = far (1st–99th percentile stretch). Precomputed or live model output; not ground truth.</span></>}>
      <div style={{ padding: "0 16px 8px", display: "flex" }}>
        <Segmented<Mode> label="Preview mode" block={false} value={mode} onChange={setMode} testPrefix="cmp"
          options={[{ value: "compare", label: "Compare" }, { value: "original", label: "Original" }, { value: "depth", label: "Depth" }]} />
      </div>
      {mode === "compare" ? (
        <div className="compare" ref={box} data-testid="compare"
          onPointerDown={(e) => { (e.target as Element).setPointerCapture?.(e.pointerId); move(e); }}
          onPointerMove={(e) => e.buttons === 1 && move(e)}>
          <img src={depth} alt="Estimated depth map" draggable={false} />
          <div className="top" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}><img src={original} alt="Original photo" draggable={false} /></div>
          <span className="lbl" style={{ left: 10 }}>Original</span><span className="lbl" style={{ right: 10 }}>Depth</span>
          <div className="bar" style={{ left: `${pos}%` }}><div className="knob"><ChevronsLeftRight size={18} /></div></div>
        </div>
      ) : (
        <div className="compare" style={{ cursor: "default" }}><img src={mode === "depth" ? depth : original} alt={mode === "depth" ? "Estimated depth map" : "Original photo"} /></div>
      )}
    </Modal>
  );
}
