import { useCallback, useEffect, useState } from "react";
import { Pencil, Trash2, Plus } from "lucide-react";
import Toolbar from "../shell/Toolbar";
import { useShell } from "../shell/context";
import { deleteProject, libraryAvailable, listProjects, renameProject, type Project } from "../lib/library";
import { session } from "../lib/session";

const when = (t: number) => new Date(t).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export default function Library() {
  const { go } = useShell();
  const [items, setItems] = useState<Project[] | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const refresh = useCallback(() => listProjects().then(setItems).catch((e) => { setErr(String(e)); setItems([]); }), []);
  useEffect(() => { if (libraryAvailable()) void refresh(); else { setItems([]); setErr("Local storage (IndexedDB) is unavailable in this browser, so projects cannot be saved."); } }, [refresh]);

  const open = (id: string) => go("/app", { project: id });
  return (
    <>
      <Toolbar title="My Reconstructions" right={<button className="btn primary" onClick={() => go("/app")}><Plus size={16} /> New</button>} />
      <div className="page"><div className="page-inner">
        <h1 className="page-title">My Reconstructions</h1>
        <p className="page-sub">Saved in this browser (IndexedDB). A project keeps its image or sample reference, settings and a thumbnail. Geometry is rebuilt when you reopen it; nothing leaves your device.</p>
        {err && <p className="muted" role="alert">{err}</p>}
        {items && items.length === 0 && (
          <div className="empty-note" data-testid="library-empty">
            <h3>No saved reconstructions yet</h3>
            <p>Every reconstruction you make in the workspace is saved here automatically.</p>
            <button className="btn primary" onClick={() => go("/app")}>Open the workspace</button>
          </div>
        )}
        <div className="proj-grid" data-testid="library-grid">
          {items?.map((p) => (
            <div className="proj" key={p.id} data-testid="project">
              <button className="im" onClick={() => open(p.id)} aria-label={`Open ${p.name}`}><img src={p.thumb} alt="" /></button>
              <div className="meta">
                <div style={{ minWidth: 0 }}>
                  {editing === p.id ? (
                    <input autoFocus defaultValue={p.name} aria-label="Project name" maxLength={80} style={{ font: "inherit", width: "100%", padding: "2px 6px", borderRadius: 6, border: "1px solid var(--accent)", background: "var(--surface)", color: "var(--text)" }}
                      onBlur={async (e) => { await renameProject(p.id, e.target.value); if (session.projectId === p.id) session.name = e.target.value.trim() || session.name; setEditing(null); void refresh(); }}
                      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") setEditing(null); }} />
                  ) : <div className="nm">{p.name}</div>}
                  <div className="dt">{when(p.createdAt)} · {p.params.model} · {p.source.type === "sample" ? "sample" : "your image"}</div>
                </div>
                <div style={{ display: "flex", flex: "none" }}>
                  <button className="icon-btn" aria-label={`Rename ${p.name}`} data-tip="Rename" onClick={() => setEditing(p.id)}><Pencil size={16} /></button>
                  {confirm === p.id
                    ? <button className="btn danger" style={{ height: 30 }} onClick={async () => { await deleteProject(p.id); if (session.projectId === p.id) session.projectId = null; setConfirm(null); void refresh(); }}>Delete?</button>
                    : <button className="icon-btn" aria-label={`Delete ${p.name}`} data-tip="Delete" onClick={() => { setConfirm(p.id); setTimeout(() => setConfirm((c) => (c === p.id ? null : c)), 3500); }}><Trash2 size={16} /></button>}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div></div>
    </>
  );
}
