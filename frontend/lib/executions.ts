/** Reading an execution's recorded steps. Nothing here is estimated. */
import type { ExecutionEvent, ExecutionState, ExecutionSummary, ExecutionView, PlannedHire } from "@/types/api";
import type { AgentRecord } from "./agents";
import { plural } from "./format";
import type { Tone } from "./scoring";

export const isLive = (state: ExecutionState) => state === "received" || state === "running";
export const isOpen = (state: ExecutionState) => isLive(state) || state === "awaiting_approval";
export const tookSeconds = (x: Pick<ExecutionSummary, "created_at" | "updated_at">) =>
  (new Date(x.updated_at).getTime() - new Date(x.created_at).getTime()) / 1000;

export const STATES: Record<ExecutionState, { label: string; tone: Tone }> = {
  received: { label: "Starting", tone: "measured" },
  running: { label: "Running", tone: "measured" },
  awaiting_approval: { label: "Waiting for approval", tone: "warn" },
  succeeded: { label: "Succeeded", tone: "ok" },
  failed: { label: "Failed", tone: "bad" },
  rejected: { label: "Plan rejected", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  interrupted: { label: "Interrupted", tone: "warn" },
};

export function lastEvent(events: ExecutionEvent[], kind: string) {
  return events.findLast((e) => e.kind === kind)?.data;
}

export function describeEvent({ kind, data: d }: ExecutionEvent): { text: string; tone: Tone } {
  const step = (text: string, tone: Tone = "neutral") => ({ text, tone });
  switch (kind) {
    case "received": return step("Request received");
    case "running": return step(d.resumed ? "The Broker received your answer" : "The agent started on it");
    case "planned": return step(`Plan made: ${d.hires?.join(", ") || "no agent chosen"}${d.dropped ? `; ${d.dropped} not used` : ""}`);
    case "awaiting_approval": return step("Waiting for approval. Nothing hired yet", "warn");
    case "plan_approved": return step("Plan approved", "ok");
    case "plan_rejected": return step("Plan rejected", "bad");
    case "plan_unusable": return step(d.reason ?? "The plan could not be used", "bad");
    case "agent_started": return step(`${d.agent} was sent its part`);
    case "agent_called":
      return step(`${d.agent} ${d.replied ? "replied" : "did not reply"}${(d.attempts ?? 1) > 1 ? ` after ${d.attempts} attempts` : ""}`, d.replied ? "neutral" : "bad");
    case "agent_checked":
      return d.delivered ? step(`${d.agent} passed the check`, "ok") : step(`${d.agent} was not paid: ${d.status}`, "bad");
    case "agent_skipped": return step(`${d.agent} was not called: ${d.reason}`, "bad");
    case "alternative_selected": return step(`${d.failed} failed, so ${d.alternative} was hired instead`, "warn");
    case "merging": return step(`Combining ${plural(d.parts ?? 0, "result")} into one answer`);
    case "scored": return step(`Scored ${Math.round(d.total ?? 0)} (${d.replies} of ${d.runs} replies)`);
    case "succeeded": return step("Finished", "ok");
    case "rejected": return step("Closed without hiring");
    case "failed": return step(`Failed${d.error ? `: ${d.error}` : ""}`, "bad");
    case "cancelled": return step(`Cancelled${d.error ? `: ${d.error}` : ""}`, "warn");
    case "interrupted": return step("Interrupted before it finished", "warn");
    default: return step(kind.replace(/_/g, " "));
  }
}

export interface JobPart extends Partial<PlannedHire> {
  name: string;
  state: string;
  tone: Tone;
  whyNot?: string;
  attempts?: number;
  replaces?: string;
}

/** The parts of a Broker job and where each one stands. */
export function partsOf({ execution, events, job }: ExecutionView, agents: AgentRecord[]): JobPart[] {
  const planned = lastEvent(events, "planned")?.plan ?? job?.hires.filter((h) => !h.replaces) ?? [];
  const parts: JobPart[] = planned.map((h) => ({
    ...h,
    state: execution.state === "awaiting_approval" ? "Not hired yet" : "Waiting",
    tone: "neutral",
  }));
  const update = (name: string | undefined, change: Partial<JobPart>) => {
    const part = parts.find((p) => p.name === name);
    if (part) Object.assign(part, change);
  };
  for (const { kind, data: d } of events) {
    if (kind === "agent_started") update(d.agent, { state: "Working", tone: "measured" });
    else if (kind === "agent_called") update(d.agent, d.replied ? { state: "Checking its reply", attempts: d.attempts } : { state: "No reply", tone: "bad", attempts: d.attempts });
    else if (kind === "agent_checked") update(d.agent, d.delivered ? { state: "Delivered", tone: "ok", whyNot: undefined } : { state: "Not delivered", tone: "bad", whyNot: d.status });
    else if (kind === "agent_skipped") update(d.agent, { state: "Not called", tone: "bad", whyNot: d.reason });
    else if (kind === "alternative_selected" && d.alternative) {
      const agent = agents.find((a) => a.name === d.alternative);
      parts.push({ name: d.alternative, address: agent?.address, creator: agent?.creator, price: agent?.price, score: agent?.card?.total ?? null, replaces: d.failed, state: "Waiting", tone: "neutral" });
    }
  }
  for (const h of job?.hires ?? []) {
    update(h.name, { state: h.delivered ? "Delivered" : "Not delivered", tone: h.delivered ? "ok" : "bad", whyNot: h.delivered ? undefined : h.status, attempts: h.attempts });
  }
  if (!isOpen(execution.state)) {
    for (const p of parts) {
      if (p.tone === "neutral") Object.assign(p, { state: "Not hired" });
      else if (p.tone === "measured") Object.assign(p, { state: "Stopped", tone: "neutral" });
    }
  }
  return parts;
}
