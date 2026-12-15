// Renders docs/social-preview.png (1280x640) from the real landing page. Needs docs served under /DepthForge/.
import { chromium } from "playwright-core";
import path from "node:path";
const BASE = process.argv[2] ?? "http://127.0.0.1:4173/DepthForge/";
const b = await chromium.launch({ channel: "msedge", args: ["--use-angle=d3d11", "--ignore-gpu-blocklist"] });
const p = await b.newPage({ viewport: { width: 1280, height: 640 }, colorScheme: "light" });
await p.goto(BASE, { waitUntil: "networkidle" });
await p.waitForSelector("[data-testid=hero-caption]", { timeout: 30000 });
await p.addStyleTag({ content: ".land-nav .l, .land-nav button, .hero .note { display: none !important; } .hero { min-height: 560px; }" });
await p.waitForTimeout(1200);
await p.screenshot({ path: path.resolve("../docs/social-preview.png") });
await b.close();
console.log("wrote docs/social-preview.png");
