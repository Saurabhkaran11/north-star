"use client";

import { ConfirmButton } from "@/components/shared/confirm-button";
import { Working } from "@/components/shared/elapsed";
import { ErrorState, Loading } from "@/components/shared/states";
import { toast } from "sonner";
import { useAct, useCan, useExecution, useSnapshot } from "@/hooks/use-north-star";
import { isLive, tookSeconds } from "@/lib/executions";
import { seconds } from "@/lib/format";
import { useTabSession } from "@/stores/workspace";
import type { ExecutionView, ToolKey } from "@/types/api";

/** The latest run this tab started with one tool: in progress, failed, or done. */
export function RunResult({ tool, progress, idle, children }: { tool: ToolKey; progress: string; idle: string; children: (view: ExecutionView) => React.ReactNode }) {
  const run = useTabSession((s) => s.runs[tool]);
  const { data, error, refetch } = useExecution(run?.id);
  if (!run) return <p className="max-w-prose text-muted-foreground">{idle}</p>;
  if (!data) return error ? <ErrorState title="This run could not be read" error={error} onRetry={() => void refetch()} /> : <Loading />;
  const x = data.execution;
  if (isLive(x.state)) {
    return (
      <div className="grid gap-4">
        <Working since={run.startedAt}>{progress}</Working>
        <p className="text-[0.8125rem] text-muted-foreground">You can leave or reload this page. The run carries on.</p>
        <Stop id={x.id} />
      </div>
    );
  }
  if (x.state !== "succeeded") return <ErrorState title="No result" error={{ message: `${x.error || x.result || "No reason was recorded."} Reference ${x.correlation_id}` }} />;
  return <div className="grid gap-4">{children(data)}<p className="text-[0.8125rem] text-muted-foreground">Finished in {seconds(tookSeconds(x))}.</p></div>;
}

function Stop({ id }: { id: string }) {
  const act = useAct(id);
  const allowed = useCan("job:cancel");
  const background = useSnapshot().data?.background;
  if (!allowed || !background) return null;
  return <div><ConfirmButton label="Stop" disabled={act.isPending} title="Stop this run?" description="It ends now and gives no result. You can start it again at any time." action="Stop it" onConfirm={() => act.mutate("cancel", { onError: (e) => toast.error(e.message) })} /></div>;
}

export function ReadOnlyNote() {
  return <p className="rounded-md bg-warn-soft px-3 py-2 text-warn-text">Your role can view results but cannot run this tool. Ask an administrator for an operator key.</p>;
}
