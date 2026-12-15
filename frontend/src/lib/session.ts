import type { ImageInfo, ReconParams, ViewKind } from "../types";

/** In-memory continuity so navigating Workspace → Research → Workspace keeps the current scene. */
export const session: {
  image: ImageInfo | null; params: ReconParams | null; kind: ViewKind | null; name: string;
  projectId: string | null; upload: { blob: Blob; fileName: string } | null;
} = { image: null, params: null, kind: null, name: "", projectId: null, upload: null };
