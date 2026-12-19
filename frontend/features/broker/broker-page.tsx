"use client";

import Link from "next/link";
import { useState } from "react";
import { SelectField } from "@/components/shared/fields";
import { PageHeader } from "@/components/shared/page-header";
import { Panel } from "@/components/shared/panel";
import { SectionTabs } from "@/components/shared/section-tabs";
import { EmptyState, QueryView } from "@/components/shared/states";
import { buttonVariants } from "@/components/ui/button";
import { ExecutionsTable } from "@/features/overview/executions-table";
import { useExecutions, useSnapshot } from "@/hooks/use-north-star";
import { isBroker, toolName } from "@/lib/agents";
import { STATES } from "@/lib/executions";
import type { ExecutionSummary } from "@/types/api";
import { JobForm } from "./job-form";
import { Receipt } from "./receipt";

export function BrokerPage({ tab }: { tab: string }) {
  const jobs = useSnapshot().data?.jobs ?? [];
  const executions = useExecutions();
  return (
    <>
      <PageHeader title="Broker" description="Give it a need and a budget. It hires the best-scoring agents, checks their work, and returns one result with a receipt." />
      <SectionTabs base="/broker" current={tab} items={[{ key: "", label: "New job" }, { key: "receipts", label: `Receipts (${jobs.length})` }, { key: "executions", label: "Executions" }]} />
      {tab === "" ? (
        <>
          <JobForm />
          <Panel flush title="Recent jobs"><QueryView query={executions}>{(all) => <ExecutionsTable rows={all.filter((x) => isBroker(x.agent)).slice(0, 5)} empty="The Broker has not been given a job yet." />}</QueryView></Panel>
        </>
      ) : null}
      {tab === "receipts" ? jobs.length
        ? <div className="grid gap-4 md:grid-cols-2">{jobs.toReversed().map((j, i) => <Receipt key={j.execution_id ?? i} job={j} link />)}</div>
        : <EmptyState title="The Broker has not finished a job yet" action={<Link href="/broker" className={buttonVariants()}>Give it a job</Link>}>One receipt is kept per job: who was hired, who made them, and whether their work passed the check. Work that fails is not charged.</EmptyState> : null}
      {tab === "executions" ? <QueryView query={executions}>{(all) => <AllExecutions all={all} />}</QueryView> : null}
    </>
  );
}

function AllExecutions({ all }: { all: ExecutionSummary[] }) {
  const [state, setState] = useState("all");
  const [tool, setTool] = useState("all");
  const rows = all.filter((x) => (state === "all" || x.state === state) && (tool === "all" || x.agent === tool));
  return (
    <>
      <div className="flex flex-wrap gap-4">
        <SelectField label="Status" value={state} onChange={setState} options={[{ key: "all", label: "Any status" }, ...[...new Set(all.map((x) => x.state))].map((s) => ({ key: s, label: STATES[s].label }))]} />
        <SelectField label="Tool" value={tool} onChange={setTool} options={[{ key: "all", label: "Any tool" }, ...[...new Set(all.map((x) => x.agent))].map((t) => ({ key: t, label: toolName(t) }))]} />
      </div>
      <Panel flush><ExecutionsTable rows={rows} pageSize={15} empty="No execution matches." /></Panel>
      <p className="text-[0.8125rem] text-muted-foreground">The server returns the latest 100 executions.</p>
    </>
  );
}
