// CPU-mode UI test: real upload + real model inference through the browser.
//   node e2e/cpu.mjs [baseUrl] [outDir] [exifFixture.jpg]   (backend must run with DEPTHFORGE_MODE=cpu)
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";

const BASE = process.argv[2] ?? "http://127.0.0.1:8001";
const OUT = path.resolve(process.argv[3] ?? "../docs/screenshots");
const EXIF = process.argv[4] ? path.resolve(process.argv[4]) : null;
const results = [];
const check = (n, ok, d = "") => { results.push({ name: n, ok: !!ok, detail: String(d) }); console.log(`${ok ? "PASS" : "FAIL"}  ${n}${d ? "  — " + d : ""}`); };
const ready = (page) => page.waitForFunction(() => document.querySelector("[data-testid=stats]") && !document.querySelector("[data-testid=busy]"), null, { timeout: 180000 });

const browser = await chromium.launch({ channel: "msedge", headless: true, args: ["--use-angle=d3d11", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 860 }, colorScheme: "light" });
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(BASE + "/#/app", { waitUntil: "networkidle" });
await page.waitForFunction(() => /CPU inference/.test(document.querySelector("[data-testid=backend-status]")?.textContent ?? ""), null, { timeout: 15000 }).catch(() => undefined);
check("CPU mode reported", /CPU inference/.test(await page.locator("[data-testid=backend-status]").innerText()));
check("upload enabled in CPU mode", !(await page.locator("[data-testid=file-input]").isDisabled()));

await page.setInputFiles("[data-testid=file-input]", { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
await page.waitForSelector("[data-testid=error]");
check("invalid file type rejected with a clear message", /Unsupported file type/.test(await page.locator("[data-testid=error]").innerText()));

const file = path.resolve("../samples/public/study-room.jpg");
const t0 = Date.now();
await page.setInputFiles("[data-testid=file-input]", file);
await ready(page);
const wall = Date.now() - t0;
const inf = await page.locator("[data-testid=stat-inference]").innerText();
check("uploaded photo reconstructs via REAL model inference (cold: includes model load)", /\d/.test(inf) && !/cached|n\/a/.test(inf), `inference ${inf}; upload to render ${(wall / 1000).toFixed(1)} s`);
check("source labelled as live inference on cpu", /Live inference \(cpu\)/.test(await page.locator("[data-testid=stat-source]").innerText()));
check("viewer shows reconstructed points", (await page.evaluate(() => window.__dfViewer.info().vertices)) > 10000);
await page.waitForTimeout(600);
await page.screenshot({ path: path.join(OUT, "26-local-cpu-upload.png") });

// warm re-run of the same image with another FOV: cached depth
await page.locator("#fov").focus();
for (let i = 0; i < 10; i++) await page.keyboard.press("ArrowRight");
await page.waitForFunction(() => /cached/.test(document.querySelector("[data-testid=stat-inference]")?.textContent ?? ""), null, { timeout: 60000 });
check("FOV change after real inference does not re-run the model", true);

await page.click("[data-testid=seg-relative]");
await page.waitForFunction(() => /units/.test(document.querySelector("[data-testid=stat-bbox]")?.textContent ?? ""), null, { timeout: 120000 });
check("relative model: arbitrary units, calibration disabled", await page.locator("#calib").isDisabled());
await page.click("[data-testid=seg-metric]");
await ready(page);

// library persistence of an uploaded image
await page.click("[data-testid=nav-library]");
await page.waitForSelector("[data-testid=project]");
check("uploaded image saved to library (IndexedDB)", (await page.locator("[data-testid=project]").count()) >= 1);
await page.locator("[data-testid=project] button.im").first().click();
await ready(page);
check("saved upload reopens (re-uploaded + rebuilt)", (await page.evaluate(() => window.__dfViewer.info().vertices)) > 10000);

if (EXIF) {
  await page.goto(BASE + "/#/app");
  await page.reload({ waitUntil: "networkidle" });
  await page.click("[data-testid=nav-app]");
  await page.waitForSelector("[data-testid=empty-state], [data-testid=stats]");
  await page.setInputFiles("[data-testid=file-input], [data-testid=import-image]", EXIF).catch(async () => { await page.setInputFiles("[data-testid=import-image]", EXIF); });
  await ready(page);
  const dims = await page.evaluate(async () => { const i = document.querySelector("[data-testid=tray] img"); await i.decode(); return [i.naturalWidth, i.naturalHeight]; });
  check("EXIF-rotated phone photo is shown upright (landscape)", dims[0] > dims[1], dims.join("x"));
}
check("no console errors", errors.length === 0, errors.slice(0, 3).join(" | "));
await browser.close();
fs.writeFileSync(path.join(OUT, "e2e-cpu-results.json"), JSON.stringify({ base: BASE, uploadToRenderMs: wall, results }, null, 2));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
