"use client";

import Link from "next/link";
import { TrendChart } from "@/components/charts/charts";
import { CopyButton } from "@/components/shared/copy-button";
import { PageHeader } from "@/components/shared/page-header";
import { Facts, Panel } from "@/components/shared/panel";
import { EmptyState, QueryView } from "@/components/shared/states";
import { Status, VerdictStatus } from "@/components/shared/status";
import { DataTable } from "@/components/tables/data-table";
import { buttonVariants } from "@/components/ui/button";
import { useAgents, useHistory, useSnapshot } from "@/hooks/use-north-star";
import { jobHref, testHref } from "@/lib/agents";
import { credits, day, when } from "@/lib/format";
import { EvaluationTable, ExportEvaluation } from "./evaluations";
import { Evidence } from "./score";

export function AgentProfile({ address }: { address: string }) {
  const agent = useAgents().find((a) => a.address === address);
  const history = useHistory();
  const jobs = useSnapshot().data?.jobs ?? [];
  if (!agent) {
    return (
      <>
        <PageHeader title="Agent not found" />
        <EmptyState title="No agent with that address" action={<Link href={testHref(address)} className={buttonVariants()}>Test this address</Link>}>It may not have been tested yet. Check the address, or test it now.</EmptyState>
      </>
    );
  }
  const hired = jobs.flatMap((job) => job.hires.filter((h) => h.address === address).map((hire) => ({ job, hire }))).reverse();
  return (
    <>
      <PageHeader title={agent.name} description={agent.purpose} actions={<Link href={testHref(address)} className={buttonVariants()}>Run evaluation</Link>} />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="grid gap-5">
          <Panel title="Stated by the creator" description="What the listing says. North Star has not written any of it.">
            {agent.listed ? <Facts items={[["Creator", agent.creator || "Not stated"], ["Capability", agent.capability || "Not stated"], ["Price", agent.price ? credits(agent.price) : "Free"]]} /> : <p className="text-muted-foreground">Not listed for hire. It has only been tested.</p>}
          </Panel>
          <Panel title="Record">
            <div className="grid gap-4">
              <Facts items={[
                ["Verdict", <VerdictStatus key="v" verdict={agent.verdict} />],
                ["Tests on record", history.data ? String(history.data[address]?.length ?? 0) : "…"],
                ["Last tested", agent.card ? when(agent.card.created_at) : "Never"],
                ["Times hired", String(hired.length)],
                ["Likely category", <span key="c">{agent.categories.join(", ")}<span className="block text-[0.8125rem] text-muted-foreground">Read from the listing&apos;s own words</span></span>],
                ["Versions", "Not recorded by this server"],
              ]} />
              <div className="grid justify-items-start gap-2"><code className="font-mono text-[0.8125rem] wrap-anywhere">{agent.address}</code><CopyButton text={agent.address} label="Copy address" /></div>
            </div>
          </Panel>
        </div>
        <Panel title="Measured by the Inspector" description="The latest evaluation and everything it rests on.">
          {agent.card ? <div className="grid gap-4"><Evidence card={agent.card} /><ExportEvaluation name={agent.name} card={agent.card} /></div>
            : <EmptyState title="Not tested yet" action={<Link href={testHref(address)} className={buttonVariants()}>Test it now</Link>}>Send it a test message to find out whether it does what its listing says.</EmptyState>}
        </Panel>
      </div>
      {agent.card ? (
        <QueryView query={history}>
          {(all) => {
            const cards = all[address] ?? [];
            const oldestFirst = cards.toSorted((a, b) => a.created_at.localeCompare(b.created_at));
            return (
              <>
                <div className="grid gap-5 lg:grid-cols-2">
                  <Panel title="Score, test by test"><TrendChart label="Score by test" max={100} points={oldestFirst.map((c) => ({ x: day(c.created_at), y: c.total }))} /></Panel>
                  <Panel title="Median reply time, test by test"><TrendChart label="Median reply time by test" unit="s" points={oldestFirst.flatMap((c) => (c.median_latency_s == null ? [] : [{ x: day(c.created_at), y: c.median_latency_s }]))} /></Panel>
                </div>
                <Panel flush title="Evaluation history"><EvaluationTable cards={cards} nameOf={() => agent.name} /></Panel>
              </>
            );
          }}
        </QueryView>
      ) : null}
      <Panel flush title="Jobs that hired it">
        <DataTable label="Jobs that hired this agent" rows={hired} rowKey={({ job }, i) => job.execution_id ?? String(i)} pageSize={5} empty="The Broker has not hired this agent in any job you can see." columns={[
          { header: "Need", cell: ({ job }) => (job.execution_id ? <Link className="hover:underline" href={jobHref(job.execution_id)}>{job.need}</Link> : job.need) },
          { header: "When", cell: ({ job }) => <span className="whitespace-nowrap">{when(job.created_at)}</span> },
          { header: "Outcome", cell: ({ hire }) => (hire.delivered ? <Status tone="ok">Delivered</Status> : <div className="grid gap-1"><Status tone="bad">Not delivered</Status><span className="text-[0.8125rem] text-muted-foreground wrap-anywhere">{hire.status}</span></div>) },
          { header: "Paid", numeric: true, cell: ({ hire }) => credits(hire.delivered ? hire.price : 0) },
        ]} />
      </Panel>
    </>
  );
}
