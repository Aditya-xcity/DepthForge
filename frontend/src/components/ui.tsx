import { memo, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Info } from "lucide-react";

export const Section = memo(function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return <section className="insp-sec"><h3><span>{title}</span>{hint && <span className="hint">{hint}</span>}</h3>{children}</section>;
});

export function Tip({ text }: { text: string }) {
  return <span className="info" tabIndex={0} data-tip={text} aria-label={text} role="note" style={{ display: "inline-flex" }}><Info size={14} /></span>;
}

interface SliderProps {
  id: string; label: string; value: number; min: number; max: number; step: number;
  onCommit: (v: number) => void; format?: (v: number) => string; disabled?: boolean; tip?: string;
}
/** Native-style slider. Holds the value locally while dragging; the parent hears about it on release / key commit,
 *  so dragging does not re-render the workspace or trigger reconstruction on every pixel. */
export const Slider = memo(function Slider({ id, label, value, min, max, step, onCommit, format, disabled, tip }: SliderProps) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const fmt = format ?? String;
  const style = { "--p": `${((v - min) / (max - min)) * 100}%` } as CSSProperties;
  return (
    <div className={"row col" + (disabled ? " disabled" : "")}>
      <label className="lab" htmlFor={id}><span>{label}{tip && <Tip text={tip} />}</span><output>{fmt(v)}</output></label>
      <input id={id} type="range" min={min} max={max} step={step} value={v} disabled={disabled} style={style}
        onChange={(e) => setV(Number(e.target.value))}
        onPointerUp={() => v !== value && onCommit(v)} onKeyUp={() => v !== value && onCommit(v)} onBlur={() => v !== value && onCommit(v)} />
    </div>
  );
});

export function Switch({ id, label, checked, onChange, disabled, tip, desc }: { id: string; label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; tip?: string; desc?: string }) {
  return (
    <div className={"row" + (disabled ? " disabled" : "")}>
      <label htmlFor={id} style={{ flex: 1, cursor: disabled ? "not-allowed" : "pointer" }}>
        <span>{label}{tip && <Tip text={tip} />}</span>
        {desc && <span className="desc" style={{ display: "block", fontSize: 12.5, color: "var(--text-2)" }}>{desc}</span>}
      </label>
      <span className="switch"><input id={id} type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /><span className="tr" /><span className="th" /></span>
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label, block = true, testPrefix = "seg" }:
  { value: T; options: { value: T; label: ReactNode; disabled?: boolean; tip?: string }[]; onChange: (v: T) => void; label: string; block?: boolean; testPrefix?: string }) {
  return (
    <div className={"seg" + (block ? " block" : "")} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={value === o.value ? "on" : ""}
          disabled={o.disabled} data-tip={o.tip} data-testid={`${testPrefix}-${o.value}`} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

export function IconButton({ label, children, pressed, onClick, disabled, testId, tipPos, className }: { className?: string; label: string; children: ReactNode; pressed?: boolean; onClick?: () => void; disabled?: boolean; testId?: string; tipPos?: "top" | "left" }) {
  return <button className={"icon-btn" + (className ? " " + className : "")} aria-label={label} data-tip={label} data-tip-pos={tipPos} aria-pressed={pressed} onClick={onClick} disabled={disabled} data-testid={testId}>{children}</button>;
}

export function Menu({ button, children, open, setOpen }: { button: ReactNode; children: ReactNode; open: boolean; setOpen: (b: boolean) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", off); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", off); document.removeEventListener("keydown", key); };
  }, [open, setOpen]);
  return <div ref={ref} style={{ position: "relative" }}>{button}{open && <div className="menu" role="menu">{children}</div>}</div>;
}

export function Modal({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); document.addEventListener("keydown", k); return () => document.removeEventListener("keydown", k); }, [onClose]);
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <header><h3>{title}</h3><button className="icon-btn" onClick={onClose} aria-label="Close">✕</button></header>
        {children}
        {footer ? <footer>{footer}</footer> : <span />}
      </div>
    </div>
  );
}

let toastTimer = 0;
export function useToast(): [ReactNode, (m: string) => void] {
  const [msg, setMsg] = useState<string | null>(null);
  const show = (m: string) => { setMsg(m); clearTimeout(toastTimer); toastTimer = window.setTimeout(() => setMsg(null), 3200); };
  return [msg ? <div className="toast" role="status">{msg}</div> : null, show];
}

export const Spinner = () => <span className="spinner" role="progressbar" aria-label="Loading" />;

export function WordmarkLogo({ size = 22 }: { size?: number }) {
  // Original mark: a surface rising from a depth gradient (three offset layers).
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <path d="M3 24 16 5l13 19-13 3Z" fill="currentColor" opacity=".28" />
      <path d="M3 24 16 11l13 13-13 3Z" fill="currentColor" opacity=".6" />
      <path d="M3 24 16 17l13 7-13 3Z" fill="currentColor" />
    </svg>
  );
}
