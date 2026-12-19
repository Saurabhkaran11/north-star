import { isLive } from "@/lib/executions";
import type { ExecutionView } from "@/types/api";

const KEY = "northstar-next-finished";
const MOST = 10;

function read(): ExecutionView[] {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? "[]");
  } catch {
    return []; // blocked or damaged storage: nothing was kept
  }
}

/** Work this tab saw finish, for servers that do not keep records. It ends with the tab or on sign-out. */
export const finished = {
  get: (id: string) => read().find((v) => v.execution.id === id),
  keep: (view: ExecutionView) => {
    if (isLive(view.execution.state) || view.execution.state === "awaiting_approval") return;
    try {
      sessionStorage.setItem(KEY, JSON.stringify([view, ...read().filter((v) => v.execution.id !== view.execution.id)].slice(0, MOST)));
    } catch {
      // full or blocked: the page still works, it just cannot be reloaded on such a server
    }
  },
  clear: () => {
    try {
      sessionStorage.removeItem(KEY);
    } catch {
      // blocked: nothing was kept either
    }
  },
};
