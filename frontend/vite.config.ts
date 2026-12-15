import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Local app: Vite on :5173 proxies /api to FastAPI on :8000, `npm run build` -> dist/ (served by FastAPI).
// GitHub Pages: `vite build --mode pages` -> dist-pages/ with a relative base so it works under /<repo>/.
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  base: mode === "pages" ? "./" : "/",
  server: { port: 5173, proxy: { "/api": "http://127.0.0.1:8000" } },
  build: {
    outDir: mode === "pages" ? "dist-pages" : "dist",
    chunkSizeWarningLimit: 900,
    rollupOptions: { output: { manualChunks: { three: ["three"] } } },
  },
}));
