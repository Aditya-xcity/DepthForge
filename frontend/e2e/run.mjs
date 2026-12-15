// Local-application e2e (FastAPI backend in demo mode serving the built frontend).
//   node e2e/run.mjs [baseUrl] [outDir]
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.argv[2] ?? "http://127.0.0.1:8000";
const OUT = path.resolve(process.argv[3] ?? "../docs/screenshots");
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const check = (n, ok, d = "") => { results.push({ name: n, ok: !!ok, detail: String(d) }); console.log(`${ok ? "PASS" : "FAIL"}  ${n}${d ? "  — " + d : ""}`); };

const browser = await chromium.launch({ channel: "msedge", headless: true, args: ["--use-angle=d3d11", "--ignore-gpu-blocklist", "--enable-gpu-rasterization"] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 860 }, acceptDownloads: true, colorScheme: "light" });
const page = await ctx.newPage();
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(e.message));
const info = () => page.evaluate(() => window.__dfViewer?.info());
const ready = () => page.waitForFunction(() => document.querySelector("[data-testid=stats]") && !document.querySelector("[data-testid=busy]"), null, { timeout: 60000 });
const tStart = Date.now();

await page.goto(BASE + "/#/app", { waitUntil: "networkidle" });
const renderer = await page.evaluate(() => { const gl = document.createElement("canvas").getContext("webgl2"); const e = gl?.getExtension("WEBGL_debug_renderer_info"); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : "unknown"; });
console.log("WebGL renderer:", renderer);
check("app loads; demo mode reported", /Demo mode/.test(await page.locator("[data-testid=backend-status]").innerText()));
check("empty state lists only public (CC0) samples", (await page.locator("[data-testid^=sample-]").count()) === 3);
check("uploads disabled in demo mode with explanation", (await page.locator("[data-testid=file-input]").isDisabled()) && /demo mode/i.test(await page.locator("[data-testid=empty-state]").innerText()));
await page.screenshot({ path: path.join(OUT, "20-local-empty.png") });

// viewer independent of inference (research PLY via Import menu)
await page.click("[data-testid=import-menu]");
let i;
if (await page.locator("[data-testid=load-research-ply]").count()) { // local-only file, not in the repository
  await page.click("[data-testid=load-research-ply]");
  await page.waitForSelector("[data-testid=banner]");
  await page.waitForTimeout(700);
  i = await info();
  check("research PLY opens without inference", i?.vertices === 63315 && i.kind === "points", JSON.stringify(i));
  await page.click("[data-testid=banner] button");
} else { await page.keyboard.press("Escape"); console.log("SKIP  research PLY not present on this machine"); }

// reconstruct + one-click time to first geometry
const t0 = Date.now();
await page.click("[data-testid=sample-study-room]").catch(async () => { await page.goto(BASE + "/#/gallery"); await page.click("[data-testid=gallery-study-room]"); });
await ready();
const ttfg = Date.now() - t0;
await page.waitForTimeout(800);
i = await info();
check("sample → points in one click", i.kind === "points" && i.vertices > 10000, `${ttfg} ms to geometry; ${JSON.stringify(i)}`);
check("calibration applied for indoor+metric", /applied ×0\.8670/.test(await page.locator("[data-testid=stat-calibration]").innerText()));
check("bounding box reported in metres", /m$/.test(await page.locator("[data-testid=stat-bbox]").innerText()));
await page.screenshot({ path: path.join(OUT, "21-local-points-light.png") });

await page.click("[data-testid=view-mesh]");
await page.waitForFunction(() => window.__dfViewer?.info().kind === "mesh");
await page.waitForTimeout(500);
check("mesh renders", (await info()).kind === "mesh");
await page.screenshot({ path: path.join(OUT, "22-local-mesh.png") });
await page.click("[data-testid=view-points]");
await page.waitForFunction(() => window.__dfViewer?.info().kind === "points");

// no re-inference on FOV change; inference counted by backend, so assert via cache flag
const before = await page.locator("[data-testid=stat-bbox]").innerText();
await page.locator("#fov").focus();
for (let k = 0; k < 15; k++) await page.keyboard.press("ArrowRight");
await page.waitForFunction((b) => document.querySelector("[data-testid=stat-bbox]")?.textContent !== b, before, { timeout: 30000 });
await ready();
check("FOV change reuses cached depth", /cached/.test(await page.locator("[data-testid=stat-inference]").innerText()));
await page.locator("label[for=calib]").click();
await page.waitForFunction(() => /off/.test(document.querySelector("[data-testid=stat-calibration]")?.textContent ?? ""), null, { timeout: 30000 });
check("calibration toggle works", true);
await page.locator("label[for=calib]").click();
await ready();

// outdoor guard
await page.goto(BASE + "/#/gallery");
await page.click("[data-testid=gallery-tree-lined-street]");
await page.waitForSelector("[data-testid=vp-warnings]", { timeout: 60000 });
const warn = await page.locator("[data-testid=vp-warnings]").innerText();
check("outdoor: calibration disabled and warned (never silent)", (await page.locator("#calib").isDisabled()) && /outdoor|NOT applied/.test(warn), warn.slice(0, 80));
await ready();
await page.waitForTimeout(600);
await page.screenshot({ path: path.join(OUT, "23-local-outdoor-warning.png") });

// model switching
await page.click("[data-testid=seg-relative]");
await page.waitForFunction(() => /units/.test(document.querySelector("[data-testid=stat-bbox]")?.textContent ?? ""), null, { timeout: 30000 });
check("relative model reports arbitrary units; calibration disabled", await page.locator("#calib").isDisabled());
await page.click("[data-testid=seg-metric]");
await ready();

// downloads (real files from the backend)
await page.goto(BASE + "/#/gallery");
await page.click("[data-testid=gallery-study-room]");
await ready();
for (const [id, magic] of [["dl-mesh-ply", "ply"], ["dl-points-glb", "glTF"], ["dl-mesh-glb", "glTF"], ["dl-points-ply", "ply"]]) {
  await page.click("[data-testid=export-menu]");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click(`[data-testid=${id}]`)]);
  const b = fs.readFileSync(await dl.path());
  check(`export ${id}`, b.subarray(0, 4).toString("latin1").startsWith(magic), `${(b.length / 1e6).toFixed(2)} MB`);
}

// import PLY from disk
await page.click("[data-testid=import-menu]");
const [dlp] = await Promise.all([page.waitForEvent("download"), (async () => { await page.keyboard.press("Escape"); await page.click("[data-testid=export-menu]"); await page.click("[data-testid=dl-points-ply]"); })()]);
const plyPath = await dlp.path();
await page.click("[data-testid=import-menu]");
const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click("text=PLY file…")]);
await chooser.setFiles(plyPath);
await page.waitForSelector("[data-testid=banner]");
check("PLY exported by the app re-imports into the viewer", /points/.test(await page.locator("[data-testid=banner]").innerText()));

// perf: orbit, idle, disposal
await page.goto(BASE + "/#/gallery");
await page.click("[data-testid=gallery-study-room]");
await ready();
await page.waitForTimeout(900);
const box = await page.locator("[data-testid=viewport-canvas]").boundingBox();
await page.evaluate(() => { window.__frames = 0; const t = () => { window.__frames++; window.__raf = requestAnimationFrame(t); }; t(); window.__t0 = performance.now(); });
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await page.mouse.down();
for (let s = 0; s < 90; s++) { await page.mouse.move(box.x + box.width / 2 + Math.sin(s / 10) * 200, box.y + box.height / 2 + Math.cos(s / 12) * 60); await page.waitForTimeout(16); }
const perf = await page.evaluate(() => ({ frames: window.__frames, ms: performance.now() - window.__t0, info: window.__dfViewer.info() }));
await page.mouse.up();
await page.waitForTimeout(500);
const fps = perf.frames / (perf.ms / 1000);
console.log(`orbit: ${fps.toFixed(1)} rAF fps; renderer: ${renderer}; prScale=${perf.info.prScale}`);
check("orbit interaction renders smoothly", fps > 30, `${fps.toFixed(1)} fps (rAF cadence)`);
check("viewer idles (render on demand)", await page.evaluate(() => new Promise((res) => { const v = window.__dfViewer; const a = v.info().drawCalls; setTimeout(() => res(v.info().drawCalls === a), 700); })));
const g1 = (await info()).geometries;
for (const k of ["mesh", "points", "mesh", "points"]) { await page.click(`[data-testid=view-${k}]`); await page.waitForTimeout(450); }
const g2 = (await info()).geometries;
check("GPU geometries disposed on swap", g2 <= g1, `before ${g1}, after ${g2}`);

// previews, compare, inspector, fullscreen
await page.click("[data-testid=open-depth]");
await page.waitForSelector("[data-testid=compare], .compare");
await page.keyboard.press("Escape");
await page.click("[data-testid=toggle-previews]");
check("previews can be hidden", (await page.locator("[data-testid=tray]").count()) === 0);
await page.click("[data-testid=toggle-previews]");
await page.click("[data-testid=toggle-inspector]");
check("inspector can be hidden", (await page.locator("[data-testid=inspector]").isVisible()) === false);
await page.click("[data-testid=toggle-inspector]");
await page.click("[data-testid=toggle-sidebar]");
await page.click("[data-testid=toggle-sidebar]");
await page.click("[data-testid=fullscreen]");
await page.waitForTimeout(400);
check("fullscreen works", await page.evaluate(() => !!document.fullscreenElement));
await page.evaluate(() => document.exitFullscreen());

// dark, library, settings, research
await page.click("[data-testid=theme-cycle]");
await page.click("[data-testid=theme-cycle]");
await page.waitForTimeout(500);
check("dark appearance", (await page.evaluate(() => document.documentElement.dataset.theme)) === "dark");
await page.screenshot({ path: path.join(OUT, "24-local-dark.png") });
await page.click("[data-testid=theme-cycle]");
await page.click("[data-testid=nav-library]");
check("library page shows saved projects", (await page.locator("[data-testid=project]").count()) >= 1);
await page.click("[data-testid=nav-settings]");
await page.screenshot({ path: path.join(OUT, "25-local-settings.png") });
check("settings page lists installed models", /Relative Small/.test(await page.locator("[data-testid=settings-page]").innerText()));
await page.click("[data-testid=nav-research]");
check("research page figures", /39\.79/.test(await page.locator("[data-testid=research-page]").innerText()));

check("no console errors", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close();
const total = ((Date.now() - tStart) / 1000).toFixed(0);
fs.writeFileSync(path.join(OUT, "e2e-local-results.json"), JSON.stringify({ base: BASE, renderer, fps, ttfgMs: ttfg, results }, null, 2));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed (${total}s)`);
process.exit(failed.length ? 1 : 0);
