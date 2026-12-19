import type {
  AdminView, AuditEvent, ExecutionAction, ExecutionSummary, ExecutionView, Health, Metrics, Scorecard, Snapshot, StartRequest,
} from "@/types/api";
import { ApiError, request } from "./client";

const execution = (id: string) => `/api/executions/${encodeURIComponent(id)}`;

/** A serverless backend does the work inside the request, so starting one can take a while. */
const WORK_TIMEOUT_MS = 60_000;

function requestKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");
}

export const api = {
  health: (signal?: AbortSignal) => request<Health>("/healthz", { signal }),
  snapshot: (signal?: AbortSignal) => request<Snapshot>("/api/data", { signal }),
  executions: async (signal?: AbortSignal) =>
    (await request<{ executions: ExecutionSummary[] }>("/api/executions", { signal })).executions,
  execution: (id: string, signal?: AbortSignal) => request<ExecutionView>(execution(id), { signal }),
  history: async (signal?: AbortSignal) =>
    (await request<{ history: Record<string, Scorecard[]> }>("/api/history", { signal })).history,
  metrics: (signal?: AbortSignal) => request<Metrics>("/api/metrics", { signal }),
  audit: async (signal?: AbortSignal) => (await request<{ events: AuditEvent[] }>("/api/audit", { signal })).events,
  admin: (signal?: AbortSignal) => request<AdminView>("/api/admin", { signal }),

  /** Start work. If the answer is lost on the way, asking again with the same key cannot start it twice. */
  start: async (work: StartRequest) => {
    const send = { method: "POST" as const, body: { ...work, key: requestKey() }, timeoutMs: WORK_TIMEOUT_MS };
    try {
      return await request<ExecutionView>("/api/executions", send);
    } catch (error) {
      if (error instanceof ApiError && error.status === 0) return request<ExecutionView>("/api/executions", send);
      throw error;
    }
  },
  act: (id: string, action: ExecutionAction) =>
    request<ExecutionView>(`${execution(id)}/${action}`, { method: "POST", timeoutMs: WORK_TIMEOUT_MS }),
};
