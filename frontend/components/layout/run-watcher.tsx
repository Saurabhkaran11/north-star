"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { keys, useExecution } from "@/hooks/use-north-star";
import { isBroker, jobHref } from "@/lib/agents";
import { isLive } from "@/lib/executions";
import { useTabSession } from "@/stores/workspace";
import type { ExecutionState } from "@/types/api";

const NAMES: Record<string, string> = { "northstar-inspector": "Evaluation", "northstar-listing-doctor": "Listing" };

/** Follows this tab's runs on every page, and says when one ends. */
export function RunWatcher() {
  const runs = useTabSession((s) => s.runs);
  return Object.values(runs).map((run) => <Watch key={run.id} id={run.id} />);
}

function Watch({ id }: { id: string }) {
  const { data } = useExecution(id);
  const client = useQueryClient();
  const router = useRouter();
  const previous = useRef<ExecutionState | undefined>(undefined);
  const state = data?.execution.state;
  const agent = data?.execution.agent ?? "";
  useEffect(() => {
    const before = previous.current;
    previous.current = state;
    if (!state || !before || before === state || isLive(state)) return;
    for (const key of [keys.snapshot, keys.executions, keys.history, keys.metrics]) void client.invalidateQueries({ queryKey: key });
    const name = NAMES[agent] ?? "Job";
    const action = isBroker(agent) ? { action: { label: "Open", onClick: () => router.push(jobHref(id)) } } : {};
    if (state === "succeeded") toast.success(`${name} finished`, action);
    else if (state === "awaiting_approval") toast.info("The plan is ready for your answer", action);
    else if (state === "rejected") toast("Nothing was hired", action);
    else if (state === "cancelled") toast(`${name} cancelled`, action);
    else toast.error(`${name} did not complete`, action);
  }, [state, agent, id, client, router]);
  return null;
}
