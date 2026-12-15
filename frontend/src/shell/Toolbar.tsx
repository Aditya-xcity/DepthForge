import { useEffect, useRef, useState, type ReactNode } from "react";
import { PanelLeft } from "lucide-react";
import { IconButton } from "../components/ui";
import { useShell } from "./context";

interface Props { title: string; onRename?: (n: string) => void; center?: ReactNode; right?: ReactNode; subtitle?: string }

export default function Toolbar({ title, onRename, center, right, subtitle }: Props) {
  const { toggleSidebar, sidebarOpen } = useShell();
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(title);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => setVal(title), [title]);
  useEffect(() => { if (editing) ref.current?.select(); }, [editing]);
  const commit = () => { setEditing(false); if (val.trim() && val !== title) onRename?.(val.trim()); else setVal(title); };
  return (
    <header className="toolbar">
      <IconButton label={sidebarOpen ? "Hide sidebar" : "Show sidebar"} onClick={toggleSidebar} testId="toggle-sidebar" pressed={false}><PanelLeft size={18} /></IconButton>
      {editing ? (
        <input ref={ref} className="title" value={val} aria-label="Project name" maxLength={80}
          onChange={(e) => setVal(e.target.value)} onBlur={commit}
          onKeyDown={(e) => { if (e.key === "Enter") commit(); if (e.key === "Escape") { setVal(title); setEditing(false); } }} />
      ) : (
        <button className="title" onClick={() => onRename && setEditing(true)} data-tip={onRename ? "Rename project" : undefined} data-testid="project-name" style={{ cursor: onRename ? "text" : "default" }}>{title}</button>
      )}
      {subtitle && <span className="muted tb-hide-sm" style={{ fontSize: 12.5 }}>{subtitle}</span>}
      <div className="grow" />
      {center}
      <div className="grow" />
      {right}
    </header>
  );
}
