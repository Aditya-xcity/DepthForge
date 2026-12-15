import { createContext, useContext } from "react";
import type { Health } from "../types";

export interface ShellState {
  route: string;
  query: URLSearchParams;
  go: (path: string, q?: Record<string, string>) => void;
  sidebarOpen: boolean;
  toggleSidebar: () => void;
  health: Health | null;
  offline: boolean;
}
export const ShellCtx = createContext<ShellState>(null as unknown as ShellState);
export const useShell = () => useContext(ShellCtx);
