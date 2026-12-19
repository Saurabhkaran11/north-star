"use client";

import Link from "next/link";
import { useState } from "react";
import { ErrorState, Loading } from "@/components/shared/states";
import { Reply } from "@/components/shared/reply";
import { Facts } from "@/components/shared/panel";
import { StateStatus } from "@/components/shared/status";
import { DataTable } from "@/components/tables/data-table";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Timeline } from "@/features/broker/timeline";
import { useExecution } from "@/hooks/use-north-star";
import { isBroker, jobHref, toolName } from "@/lib/agents";
import { isOpen, tookSeconds } from "@/lib/executions";
import { seconds, shorten, when } from "@/lib/format";
import type { ExecutionSummary } from "@/types/api";

export function ExecutionsTable({ rows, pageSize = 0, empty, label = "Executions" }: { rows: ExecutionSummary[]; pageSize?: number; empty: string; label?: string }) {
  const [open, setOpen] = useState<ExecutionSummary | null>(null);
  return (
    <>
      <DataTable label={label} rows={rows} rowKey={(x) => x.id} pageSize={pageSize} sortBy="Started" empty={empty} columns={[
        { header: "Tool", sort: (x) => toolName(x.agent), cell: (x) => <span className="font-medium whitespace-nowrap">{toolName(x.agent)}</span> },
        { header: "Request", cell: (x) => <span className="block max-w-96 min-w-40 wrap-anywhere">{shorten(x.summary, 90)}</span> },
        { header: "Status", sort: (x) => x.state, cell: (x) => <StateStatus state={x.state} /> },
        { header: "Took", numeric: true, sort: tookSeconds, cell: (x) => (isOpen(x.state) ? "…" : seconds(tookSeconds(x))) },
        { header: "Started", sort: (x) => x.created_at, cell: (x) => <span className="whitespace-nowrap">{when(x.created_at)}</span> },
        { header: "Detail", cell: (x) => (isBroker(x.agent) ? <Link className={buttonVariants({ variant: "outline", size: "sm" })} href={jobHref(x.id)}>Open job</Link> : <Button variant="outline" size="sm" aria-label={`Open ${toolName(x.agent)} run, ${when(x.created_at)}`} onClick={() => setOpen(x)}>Open</Button>) },
      ]} />
      <Dialog open={open !== null} onOpenChange={(next) => { if (!next) setOpen(null); }}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
          <DialogTitle>{open ? `${toolName(open.agent)} run` : "Run"}</DialogTitle>
          <DialogDescription>Everything recorded about one request.</DialogDescription>
          {open ? <ExecutionDetail id={open.id} /> : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

function ExecutionDetail({ id }: { id: string }) {
  const { data, error, refetch } = useExecution(id);
  if (!data) return error ? <ErrorState error={error} onRetry={() => void refetch()} /> : <Loading />;
  const x = data.execution;
  return (
    <div className="grid gap-4">
      <Facts items={[["Status", <StateStatus key="s" state={x.state} />], ["Started", when(x.created_at)], ["Took", isOpen(x.state) ? "Still going" : seconds(tookSeconds(x))], ["Reference", <code key="r" className="font-mono text-[0.8125rem]">{x.correlation_id}</code>], ...(x.error ? [["Error", x.error] as [string, string]] : [])]} />
      <section className="grid gap-2"><h3 className="font-semibold">Steps</h3><Timeline events={data.events} /></section>
      {x.input ? <details><summary className="cursor-pointer font-semibold">Request</summary><p className="mt-2 whitespace-pre-wrap wrap-anywhere">{x.input}</p></details> : null}
      {x.result ? <details open><summary className="cursor-pointer font-semibold">Reply</summary><div className="mt-2"><Reply text={x.result} /></div></details> : null}
    </div>
  );
}
