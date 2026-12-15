// E2E for the GitHub Pages build, served under a /DepthForge/ subpath with NO backend running.
//   node scripts/serve-pages.mjs 4173 /DepthForge/   (in another terminal)
//   node e2e/static.mjs [base] [outDir]
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.argv[2] ?? "http://127.0.0.1:4173/DepthForge/";
const OUT = path.resolve(process.argv[3] ?? "../docs/screenshots");
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const check = (n, ok, d = "") => { results.push({ name: n, ok: !!ok, detail: String(d) }); console.log(`${ok ? "PASS" : "FAIL"}  ${n}${d ? "  — " + d : ""}`); };
const GL = ["--use-angle=d3d11", "--ignore-gpu-blocklist"];
const origin = new URL(BASE).origin, prefix = new URL(BASE).pathname;

async function session(browser, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 860 }, acceptDownloads: true, ...opts });
  const page = await ctx.newPage();
  const s = { ctx, page, errors: [], requests: [], failed: [] };
  page.on("console", (m) => m.type() === "error" && s.errors.push(m.text()));
  page.on("pageerror", (e) => s.errors.push("pageerror: " + e.message));
  page.on("request", (r) => s.requests.push(r.url()));
  page.on("response", (r) => r.status() >= 400 && s.failed.push(`${r.status()} ${r.url()}`));
  return s;
}
const ready = (page) => page.waitForFunction(() => document.querySelector("[data-testid=stats]") && !document.querySelector("[data-testid=busy]"), null, { timeout: 60000 });

const browser = await chromium.launch({ channel: "msedge", headless: true, args: GL });

// ───────── landing ─────────
let S = await session(browser, { colorScheme: "light" });
let page = S.page;
await page.goto(BASE, { waitUntil: "networkidle" });
await page.waitForSelector("[data-testid=hero-caption]", { timeout: 30000 });
check("landing renders live 3D hero from precomputed data", /points/.test(await page.locator("[data-testid=hero-caption]").innerText()));
check("landing page title and meta description", (await page.title()).includes("DepthForge") && !!(await page.getAttribute('meta[name="description"]', "content")));
await page.waitForTimeout(900);
await page.screenshot({ path: path.join(OUT, "01-landing-light.png") });
await page.click("[data-testid=landing-theme]");
await page.waitForTimeout(500);
check("landing theme switch -> dark", (await page.evaluate(() => document.documentElement.dataset.theme)) === "dark");
await page.screenshot({ path: path.join(OUT, "01b-landing-dark.png") });
await page.click("[data-testid=landing-theme]");

// ───────── workspace ─────────
await page.click("[data-testid=launch-demo]");
await page.waitForSelector("[data-testid=empty-state]");
check("route is hash based and under the subpath", page.url().includes(prefix + "#/app"), page.url());
check("custom upload disabled in static demo (no fake inference)", (await page.locator("[data-testid=file-input]").isDisabled()) && /local app|Run it locally|Custom photos/.test(await page.locator("[data-testid=empty-state]").innerText()));
await page.screenshot({ path: path.join(OUT, "02-empty-workspace.png") });

await page.click("[data-testid=sample-study-room]");
await ready(page);
await page.waitForTimeout(900);
let info = await page.evaluate(() => window.__dfViewer.info());
check("sample reconstructs to points", info.kind === "points" && info.vertices > 10000, JSON.stringify(info));
check("labelled as precomputed", /Precomputed/.test(await page.locator("[data-testid=stat-source]").innerText()));
check("calibration applied (indoor + metric)", /applied/.test(await page.locator("[data-testid=stat-calibration]").innerText()));
check("depth map preview present", await page.locator("[data-testid=depth-img]").isVisible());
await page.screenshot({ path: path.join(OUT, "03-workspace-points-light.png") });

for (let i = 0; i < 3 && (await page.evaluate(() => document.documentElement.dataset.theme)) !== "dark"; i++) await page.click("[data-testid=theme-cycle]");
await page.waitForTimeout(600);
check("sidebar appearance toggle reaches dark", (await page.evaluate(() => document.documentElement.dataset.theme)) === "dark");
await page.screenshot({ path: path.join(OUT, "03b-workspace-points-dark.png") });
for (let i = 0; i < 3 && (await page.evaluate(() => document.documentElement.dataset.theme)) !== "light"; i++) await page.click("[data-testid=theme-cycle]");
await page.waitForTimeout(400);
await page.click("[data-testid=view-mesh]");
await page.waitForFunction(() => window.__dfViewer?.info().kind === "mesh");
await page.waitForTimeout(600);
info = await page.evaluate(() => window.__dfViewer.info());
check("mesh renders from genuine rebuilt geometry", info.kind === "mesh" && info.vertices > 10000);
await page.screenshot({ path: path.join(OUT, "04-workspace-mesh.png") });
await page.click("[data-testid=toggle-wire]");
await page.click("[data-testid=toggle-grid]");
await page.waitForTimeout(400);
await page.screenshot({ path: path.join(OUT, "04b-mesh-wireframe-grid.png") });
await page.click("[data-testid=toggle-wire]");
await page.click("[data-testid=toggle-grid]");
await page.click("[data-testid=view-points]");
await page.waitForFunction(() => window.__dfViewer?.info().kind === "points");

// supported controls must genuinely change the output
const bb0 = await page.locator("[data-testid=stat-bbox]").innerText();
await page.locator("#fov").focus();
for (let i = 0; i < 12; i++) await page.keyboard.press("ArrowRight");
await page.waitForFunction((b) => document.querySelector("[data-testid=stat-bbox]")?.textContent !== b, bb0, { timeout: 20000 });
check("FOV changes estimated size", true, `${bb0} -> ${await page.locator("[data-testid=stat-bbox]").innerText()}`);
const m0 = await page.locator("[data-testid=stat-mesh]").innerText();
await page.locator("#jump").focus();
for (let i = 0; i < 20; i++) await page.keyboard.press("ArrowRight");
await page.waitForFunction((b) => document.querySelector("[data-testid=stat-mesh]")?.textContent !== b, m0, { timeout: 20000 });
check("discontinuity threshold changes mesh", true, `${m0} -> ${await page.locator("[data-testid=stat-mesh]").innerText()}`);
const c0 = await page.locator("[data-testid=stat-bbox]").innerText();
await page.locator("label[for=calib]").click();
await page.waitForFunction((b) => document.querySelector("[data-testid=stat-bbox]")?.textContent !== b, c0, { timeout: 20000 });
check("calibration toggle changes metric extents", /off/.test(await page.locator("[data-testid=stat-calibration]").innerText()));
await page.locator("label[for=calib]").click();
for (const b of ["balanced", "high", "low"]) { await page.click(`[data-testid=budget-${b}]`); await page.waitForTimeout(350); }
check("preview quality switching works", await page.locator("[data-testid=error]").count() === 0);

// before/after
await page.click("[data-testid=open-compare]");
await page.waitForSelector("[data-testid=compare]");
await page.screenshot({ path: path.join(OUT, "05-compare-before-after.png") });
await page.keyboard.press("Escape");

// downloads
await page.click("[data-testid=export-menu]");
check("GLB export disabled in static demo (needs local app)", await page.locator("[data-testid=dl-mesh-glb]").isDisabled());
const [dl] = await Promise.all([page.waitForEvent("download"), page.click("[data-testid=dl-mesh-ply]")]);
const buf = fs.readFileSync(await dl.path());
check("PLY mesh download is valid", buf.subarray(0, 3).toString() === "ply" && /element face \d+/.test(buf.subarray(0, 400).toString("latin1")), `${(buf.length / 1e6).toFixed(2)} MB`);
await page.click("[data-testid=export-menu]");
const [dl2] = await Promise.all([page.waitForEvent("download"), page.click("[data-testid=dl-points-ply]")]);
check("PLY point-cloud download is valid", fs.readFileSync(await dl2.path()).subarray(0, 3).toString() === "ply");

// fullscreen
await page.click("[data-testid=fullscreen]");
await page.waitForTimeout(400);
check("fullscreen enters", await page.evaluate(() => !!document.fullscreenElement));
await page.evaluate(() => document.fullscreenElement && document.exitFullscreen());

// outdoor sample via gallery
await page.click("[data-testid=nav-gallery]");
await page.click("[data-testid=gallery-tree-lined-street]");
await ready(page);
await page.waitForTimeout(600);
check("outdoor: calibration disabled + warning shown", (await page.locator("#calib").isDisabled()) && (await page.locator("[data-testid=vp-warnings]").innerText()).includes("outdoor"));

// ───────── parity: TS geometry port vs Python reference ─────────
const parity = JSON.parse(fs.readFileSync(path.resolve("public/demo/parity.json"), "utf8"));
const res = await page.evaluate(async (cases) => {
  const be = window.__dfBackend;
  const out = [];
  for (const c of cases) {
    const img = await be.openSample(c.sample);
    const p = { model: c.model, calibrated: c.calibrated, scene_type: "indoor", fov: c.fov, max_side: 768, step: c.step, max_rel_jump: c.max_rel_jump, grazing_deg: c.grazing_deg, smooth: false, drop_isolated_points: false, relative_offset: 0.5 };
    const s = await be.reconstruct(img, p);
    out.push({ c, mv: s.mesh.vertex_count, mf: s.mesh.face_count, pt: s.points.count, ex: [s.bbox.width, s.bbox.height, s.bbox.depth] });
  }
  return out;
}, parity);
let exact = 0, worstRel = 0, worstExt = 0;
for (const r of res) {
  const ref = r.c;
  const rel = Math.max(Math.abs(r.mv - ref.mesh_vertices) / ref.mesh_vertices, Math.abs(r.mf - ref.mesh_faces) / Math.max(ref.mesh_faces, 1), Math.abs(r.pt - ref.points) / ref.points);
  if (r.mv === ref.mesh_vertices && r.mf === ref.mesh_faces && r.pt === ref.points) exact++;
  worstRel = Math.max(worstRel, rel);
  r.ex.forEach((v, i) => { worstExt = Math.max(worstExt, Math.abs(v - ref.extents[i]) / Math.max(ref.extents[i], 1e-6)); });
}
check(`TS geometry parity vs Python engine (${res.length} cases)`, worstRel <= 0.002 && worstExt <= 0.002, `${exact}/${res.length} identical counts; worst count diff ${(worstRel * 100).toFixed(3)}%, worst extent diff ${(worstExt * 100).toFixed(3)}%`);

// ───────── research ─────────
await page.click("[data-testid=nav-research]");
await page.waitForSelector("[data-testid=research-page]");
const rt = await page.locator("[data-testid=research-page]").innerText();
check("research shows verified figures", /39\.79/.test(rt) && /48\s*\/\s*50/.test(rt.replace(/\n/g, "")) && /0\.86700934/.test(rt) && /0\.491805/.test(rt) && /0\.296092/.test(rt) && /102 distinct/.test(rt));
check("research separates depth accuracy from reconstruction accuracy", /not.{0,60}validated/is.test(rt) && /3D reconstruction/.test(rt));
await page.click("[data-testid=metric-RMSE]");
await page.mouse.move(700, 560);
await page.waitForTimeout(250);
await page.screenshot({ path: path.join(OUT, "06-research.png") });
await page.evaluate(() => document.querySelector(".page").scrollTo(0, 1700));
await page.waitForTimeout(300);
await page.screenshot({ path: path.join(OUT, "06b-research-results.png") });

// ───────── settings / theme / persistence ─────────
await page.click("[data-testid=nav-settings]");
await page.waitForSelector("[data-testid=settings-page]");
await page.click("[data-testid=theme-dark]");
check("settings: dark appearance applies", (await page.evaluate(() => document.documentElement.dataset.theme)) === "dark");
await page.screenshot({ path: path.join(OUT, "07-settings-dark.png") });
await page.locator("label[for=perf]").click();
await page.reload({ waitUntil: "networkidle" });
check("settings persist across refresh", (await page.evaluate(() => [document.documentElement.dataset.theme, document.documentElement.dataset.perf])).join() === "dark,on");
check("browser refresh keeps the hash route", page.url().endsWith("#/settings"));
await page.click("[data-testid=reset-settings]");
check("reset preferences restores defaults", (await page.evaluate(() => document.documentElement.dataset.perf)) === "off");

// ───────── library ─────────
await page.goto(BASE + "#/gallery", { waitUntil: "networkidle" });
await page.click("[data-testid=gallery-rural-living-room]");
await ready(page);
await page.waitForTimeout(700);
await page.click("[data-testid=nav-library]");
await page.waitForSelector("[data-testid=project]");
check("library lists saved reconstructions", (await page.locator("[data-testid=project]").count()) >= 1);
await page.screenshot({ path: path.join(OUT, "08-library.png") });
await page.locator("[data-testid=project] button.im").first().click();
await ready(page);
check("reopening a saved project rebuilds it", (await page.evaluate(() => window.__dfViewer.info().vertices)) > 10000);
await page.click("[data-testid=nav-library]");
const before = await page.locator("[data-testid=project]").count();
await page.locator("[data-testid=project] [aria-label^=Delete]").first().click();
await page.locator("[data-testid=project] button.danger").first().click();
await page.waitForTimeout(500);
check("library delete works", (await page.locator("[data-testid=project]").count()) === before - 1);

// ───────── keyboard ─────────
await page.goto(BASE + "#/app", { waitUntil: "networkidle" });
await page.reload({ waitUntil: "networkidle" });
const seen = [];
for (let i = 0; i < 12; i++) { await page.keyboard.press("Tab"); seen.push(await page.evaluate(() => document.activeElement?.getAttribute("data-testid") || document.activeElement?.tagName)); }
check("keyboard Tab reaches sidebar navigation and toolbar", seen.some((x) => /^nav-/.test(x)) && seen.includes("toggle-sidebar"), seen.join(","));
await page.keyboard.press("Enter");

// ───────── request hygiene ─────────
const bad = S.requests.filter((u) => !u.startsWith(origin + prefix) && !u.startsWith("data:") && !u.startsWith("blob:"));
check("all requests stay under the project subpath", bad.length === 0, bad.slice(0, 3).join(" "));
check("no localhost:8000 / FastAPI /api requests", !S.requests.some((u) => /:8000|\/api\//.test(u)));
check("no failed (4xx/5xx) responses", S.failed.length === 0, S.failed.slice(0, 3).join(" | "));
check("no model downloads or external hosts", !S.requests.some((u) => /huggingface|\.safetensors|commons\.wikimedia/.test(u)));
check("no console errors (desktop)", S.errors.length === 0, S.errors.slice(0, 3).join(" | "));
await S.ctx.close();

// ───────── mobile ─────────
S = await session(browser, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
page = S.page;
await page.goto(BASE, { waitUntil: "networkidle" });
await page.waitForSelector("[data-testid=hero-caption]", { timeout: 30000 });
await page.waitForTimeout(600);
check("mobile landing: no horizontal overflow", await page.evaluate(() => document.scrollingElement.scrollWidth <= innerWidth + 1));
await page.screenshot({ path: path.join(OUT, "09-mobile-landing.png") });
await page.click("[data-testid=launch-demo]");
await page.waitForSelector("[data-testid=empty-state]");
await page.click("[data-testid=sample-study-room]");
await ready(page);
await page.waitForTimeout(800);
check("mobile workspace: no horizontal overflow", await page.evaluate(() => document.scrollingElement.scrollWidth <= innerWidth + 1));
await page.screenshot({ path: path.join(OUT, "10-mobile-workspace.png") });
await page.click("[data-testid=toggle-inspector]");
await page.waitForTimeout(300);
await page.screenshot({ path: path.join(OUT, "10b-mobile-inspector.png") });
check("no console errors (mobile)", S.errors.length === 0, S.errors.slice(0, 2).join(" | "));
await S.ctx.close();

// ───────── tablet ─────────
S = await session(browser, { viewport: { width: 820, height: 1180 } });
await S.page.goto(BASE + "#/app", { waitUntil: "networkidle" });
await S.page.click("[data-testid=sample-study-room]");
await ready(S.page);
await S.page.waitForTimeout(500);
check("tablet: no horizontal overflow", await S.page.evaluate(() => document.scrollingElement.scrollWidth <= innerWidth + 1));
await S.page.screenshot({ path: path.join(OUT, "11-tablet.png") });
await S.ctx.close();

// ───────── 1366x768 ─────────
S = await session(browser, { viewport: { width: 1366, height: 768 } });
await S.page.goto(BASE + "#/app", { waitUntil: "networkidle" });
await S.page.click("[data-testid=sample-study-room]");
await ready(S.page);
await S.page.waitForTimeout(500);
const smallest = await S.page.evaluate(() => Math.min(...[...document.querySelectorAll("button,label,span,p,dt,dd,h3,a")].filter((e) => e.offsetParent && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())).map((e) => parseFloat(getComputedStyle(e).fontSize))));
check("1366x768: smallest rendered text >= 12px", smallest >= 12, `${smallest}px`);
await S.page.screenshot({ path: path.join(OUT, "12-1366x768.png") });
await S.ctx.close();

// ───────── WebGL unavailable ─────────
const nogl = await chromium.launch({ channel: "msedge", headless: true, args: ["--disable-gpu", "--disable-3d-apis", "--disable-webgl", "--disable-webgl2"] });
S = await session(nogl);
await S.page.goto(BASE, { waitUntil: "networkidle" });
await S.page.waitForTimeout(800);
check("WebGL unavailable: landing shows a graceful fallback", (await S.page.locator("[data-testid=webgl-fallback]").count()) === 1);
await S.page.click("[data-testid=launch-demo]");
await S.page.click("[data-testid=sample-study-room]");
await ready(S.page).catch(() => undefined);
check("WebGL unavailable: workspace still shows stats and a fallback", (await S.page.locator("[data-testid=stats]").count()) === 1 && (await S.page.locator("[data-testid=webgl-fallback]").count()) === 1);
check("WebGL unavailable: no uncaught errors", S.errors.length === 0, S.errors.slice(0, 2).join(" | "));
await S.page.screenshot({ path: path.join(OUT, "13-webgl-fallback.png") });
await nogl.close();

await browser.close();
fs.writeFileSync(path.join(OUT, "e2e-static-results.json"), JSON.stringify({ base: BASE, results }, null, 2));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
