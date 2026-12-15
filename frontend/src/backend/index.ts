import { localBackend } from "./local";
import { staticBackend } from "./static";

/** Chosen at build time: `vite build --mode pages` sets VITE_STATIC, producing the GitHub Pages demo. */
export const IS_STATIC = import.meta.env.VITE_STATIC === "1";
export const backend = IS_STATIC ? staticBackend : localBackend;
export { ApiError, stepForBudget } from "./types";
export type { Backend } from "./types";
export const REPO_URL = "https://github.com/Aditya-xcity/DepthForge";

// Test hook, static build only: lets e2e/static.mjs compare the TS geometry port against Python reference counts.
if (IS_STATIC) (window as unknown as { __dfBackend?: typeof backend }).__dfBackend = backend;
