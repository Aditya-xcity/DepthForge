// Copy the static build into ../docs WITHOUT touching existing documentation.
// Only docs/assets, docs/demo and the generated entry files are replaced.
import fs from "node:fs";
import path from "node:path";
const src = path.resolve("dist-pages"), dst = path.resolve("../docs");
if (!fs.existsSync(path.join(src, "index.html"))) throw new Error("run `vite build --mode pages` first");
for (const d of ["assets", "demo"]) fs.rmSync(path.join(dst, d), { recursive: true, force: true });
for (const e of fs.readdirSync(src)) fs.cpSync(path.join(src, e), path.join(dst, e), { recursive: true, force: true });
fs.writeFileSync(path.join(dst, ".nojekyll"), "");
let bytes = 0, files = 0;
const walk = (p) => { for (const e of fs.readdirSync(p, { withFileTypes: true })) { const q = path.join(p, e.name); if (e.isDirectory()) walk(q); else { bytes += fs.statSync(q).size; files++; } } };
for (const e of ["assets", "demo"]) walk(path.join(dst, e));
for (const f of ["index.html", "favicon.svg"]) if (fs.existsSync(path.join(dst, f))) { bytes += fs.statSync(path.join(dst, f)).size; files++; }
console.log(`published ${files} files, ${(bytes / 1e6).toFixed(2)} MB (app + demo data) -> ${dst}`);
