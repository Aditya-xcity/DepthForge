// Serve ../docs under /DepthForge/ to mimic a GitHub project page.  node scripts/serve-pages.mjs [port] [prefix]
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
const port = Number(process.argv[2] ?? 4173), prefix = process.argv[3] ?? "/DepthForge/";
const root = path.resolve("../docs");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".md": "text/markdown" };
http.createServer((req, res) => {
  const u = decodeURIComponent((req.url ?? "/").split("?")[0]);
  if (!u.startsWith(prefix)) { res.writeHead(u === "/" ? 302 : 404, { Location: prefix }).end("not under " + prefix); return; }
  let f = path.join(root, u.slice(prefix.length) || "index.html");
  if (!f.startsWith(root)) { res.writeHead(403).end(); return; }
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, "index.html");
  if (!fs.existsSync(f)) { res.writeHead(404).end("404"); return; }
  res.writeHead(200, { "Content-Type": types[path.extname(f)] ?? "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
}).listen(port, "127.0.0.1", () => console.log(`serving docs/ at http://127.0.0.1:${port}${prefix}`));
