import { useCallback, useEffect, useMemo, useState } from "react";
import { Monitor, Moon, Sun, FlaskConical, FolderOpen, LayoutGrid, Settings as Cog, Box, Home } from "lucide-react";
import { backend, IS_STATIC } from "./backend";
import type { Health } from "./types";
import { ShellCtx } from "./shell/context";
import { WordmarkLogo } from "./components/ui";
import Workspace from "./pages/Workspace";
import Research from "./pages/Research";
import Library from "./pages/Library";
import Gallery from "./pages/Gallery";
import Settings from "./pages/Settings";
import Landing from "./pages/Landing";
import { updateSettings, useSettings } from "./lib/settings";

function parseHash() {
  const raw = location.hash.replace(/^#/, "") || "/";
  const [path, q = ""] = raw.split("?");
  return { path: path || "/", query: new URLSearchParams(q) };
}

const NAV = [
  { path: "/app", label: "Workspace", icon: Box },
  { path: "/library", label: "My Reconstructions", icon: FolderOpen },
  { path: "/gallery", label: "Sample Gallery", icon: LayoutGrid },
  { path: "/research", label: "Research", icon: FlaskConical },
  { path: "/settings", label: "Settings", icon: Cog },
] as const;

export default function App() {
  const [loc, setLoc] = useState(parseHash);
  const [sidebarOpen, setSidebarOpen] = useState(() => innerWidth > 900);
  const [health, setHealth] = useState<Health | null>(null);
  const [offline, setOffline] = useState(false);
  const settings = useSettings();

  useEffect(() => { const on = () => setLoc(parseHash()); addEventListener("hashchange", on); return () => removeEventListener("hashchange", on); }, []);
  useEffect(() => {
    const c = new AbortController();
    backend.health(c.signal).then((h) => { setHealth(h); setOffline(false); }).catch(() => { if (!c.signal.aborted) setOffline(true); });
    return () => c.abort();
  }, []);

  const go = useCallback((path: string, q?: Record<string, string>) => {
    location.hash = path + (q ? "?" + new URLSearchParams(q).toString() : "");
    if (innerWidth <= 900) setSidebarOpen(false);
  }, []);
  const route = loc.path === "/" && !IS_STATIC ? "/app" : loc.path;
  const ctx = useMemo(() => ({ route, query: loc.query, go, sidebarOpen, toggleSidebar: () => setSidebarOpen((o) => !o), health, offline }), [route, loc.query, go, sidebarOpen, health, offline]);

  if (IS_STATIC && route === "/") return <ShellCtx.Provider value={ctx}><Landing /></ShellCtx.Provider>;

  const Page = route === "/research" ? Research : route === "/library" ? Library : route === "/gallery" ? Gallery : route === "/settings" ? Settings : Workspace;
  const modeLabel = IS_STATIC ? "Static demo" : health?.mode === "demo" ? "Demo mode" : health ? `${health.device.toUpperCase()} inference` : offline ? "Backend offline" : "Connecting…";
  return (
    <ShellCtx.Provider value={ctx}>
      <div className={"shell" + (sidebarOpen ? "" : " sb-collapsed")}>
        <nav className="sidebar" aria-label="Main">
          <a className="wordmark" href={IS_STATIC ? "#/" : "#/app"}><WordmarkLogo size={24} />DepthForge</a>
          {NAV.map((n) => (
            <button key={n.path} className="nav-item" aria-current={route === n.path ? "page" : undefined} onClick={() => go(n.path)} data-testid={`nav-${n.path.slice(1)}`}>
              <n.icon size={18} />{n.label}
            </button>
          ))}
          {IS_STATIC && <><div className="nav-label">Project</div><button className="nav-item" onClick={() => go("/")}><Home size={18} />Overview</button></>}
          <div className="sb-foot" data-testid="backend-status">
            <span><span className={"status-dot" + (offline ? " off" : "")} />{modeLabel}</span>
            <button className="nav-item" style={{ padding: "5px 6px", width: "auto" }} data-testid="theme-cycle" data-tip="Appearance: system, light, dark"
              onClick={() => updateSettings({ appearance: settings.appearance === "system" ? "light" : settings.appearance === "light" ? "dark" : "system" })}>
              {settings.appearance === "system" ? <Monitor size={16} /> : settings.appearance === "light" ? <Sun size={16} /> : <Moon size={16} />}
              <span style={{ fontSize: 12.5 }}>{settings.appearance[0].toUpperCase() + settings.appearance.slice(1)}</span>
            </button>
            <span>{health && health.version !== "static" ? `v${health.version}` : ""}</span>
          </div>
        </nav>
        {sidebarOpen && innerWidth <= 900 && <div className="sb-scrim" onClick={() => setSidebarOpen(false)} />}
        <main className="main"><Page key={route} /></main>
      </div>
    </ShellCtx.Provider>
  );
}
