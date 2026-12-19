"use client";

import Link from "next/link";
import { OutcomeChart, TrendChart } from "@/components/charts/charts";
import { PeriodSelect } from "@/components/shared/fields";
import { PageHeader } from "@/components/shared/page-header";
import { MetricStrip, Panel } from "@/components/shared/panel";
import { EmptyState, QueryView } from "@/components/shared/states";
import { VerdictStatus } from "@/components/shared/status";
import { DataTable } from "@/components/tables/data-table";
import { buttonVariants } from "@/components/ui/button";
import { ScoreBar } from "@/features/agents/score";
import { useAgents, useExecutions, useHistory, useSnapshot } from "@/hooks/use-north-star";
import { useNow } from "@/hooks/use-now";
import { agentHref } from "@/lib/agents";
import { outcomesByDay } from "@/lib/analytics";
import { isOpen } from "@/lib/executions";
import { mean, num, percent, plural } from "@/lib/format";
import { byDay, within } from "@/lib/period";
import { useTabSession } from "@/stores/workspace";
import { ExecutionsTable } from "./executions-table";

const QUICK = [
  { href: "/inspector", title: "Test an agent", text: "Send it a message and score what comes back." },
  { href: "/listing-doctor", title: "Fix a listing", text: "Rewrite it, and see which claims hold up." },
  { href: "/broker", title: "Hire for a job", text: "Give a need and a budget. Approve the plan first." },
];
const textLink = "rounded-sm text-[0.8125rem] font-medium text-measured-text hover:underline";

export function OverviewPage() {
  const { data } = useSnapshot();
  const agents = useAgents();
  const executions = useExecutions();
  const history = useHistory();
  const period = useTabSession((s) => s.period);
  const now = useNow();
  const jobs = (data?.jobs ?? []).filter((j) => within(j.created_at, period, now));
  const tested = agents.filter((a) => a.card?.graded);
  const top = agents.filter((a) => a.card).sort((a, b) => b.card!.total - a.card!.total).slice(0, 5);
  return (
    <>
      <PageHeader title="Overview" description="What is running, what has been tested, and what it cost." actions={<PeriodSelect />} />
      <nav aria-label="Quick actions" className="grid gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-3">
        {QUICK.map((q) => <Link key={q.href} href={q.href} className="grid gap-0.5 bg-card px-4 py-3 -outline-offset-2! hover:bg-muted"><span className="font-semibold text-measured-text">{q.title}</span><span className="text-[0.8125rem] text-muted-foreground">{q.text}</span></Link>)}
      </nav>
      <QueryView query={executions} rows={5}>
        {(all) => {
          const runs = all.filter((x) => within(x.created_at, period, now));
          const ok = runs.filter((x) => x.state === "succeeded").length;
          const failed = runs.filter((x) => x.state === "failed");
          const open = runs.filter((x) => isOpen(x.state)).length;
          return (
            <>
              <MetricStrip items={[
                { label: "Agents known", value: num(agents.length), hint: `${agents.filter((a) => a.listed).length} listed for hire` },
                { label: "Worked as claimed", value: `${agents.filter((a) => a.verdict.key === "pass").length} of ${tested.length}`, hint: "of fully graded agents" },
                { label: "Average score", value: num(mean(tested.filter((a) => a.card!.graded).map((a) => a.card!.total))), hint: "latest test of each agent" },
                { label: "Executions", value: num(runs.length), hint: `${open} running or waiting` },
                { label: "Success rate", value: percent(ok, ok + failed.length), hint: "of runs that finished" },
                { label: "Credits spent", value: num(jobs.reduce((s, j) => s + j.spent, 0)), hint: `across ${plural(jobs.length, "job")}` },
              ]} />
              {!agents.length && !all.length ? <EmptyState title="Nothing has run yet" action={<Link href="/inspector" className={buttonVariants()}>Test an agent</Link>}>Test an agent to give it a score, or give the Broker a job. Activity and trends appear here as soon as there is some.</EmptyState> : (
                <>
                  <div className="grid gap-5 lg:grid-cols-2">
                    <Panel title="Executions" description="Requests handled each day, by how they ended."><OutcomeChart label="Executions by day" days={outcomesByDay(runs)} /></Panel>
                    <Panel title="Average score" description="Mean of every fully graded evaluation, by day.">
                      <QueryView query={history}>{(h) => <TrendChart label="Average score by day" max={100} points={byDay(Object.values(h).flat().filter((c) => c.graded && within(c.created_at, period, now))).map((g) => ({ x: g.day, y: mean(g.items.map((c) => c.total)) ?? 0 }))} />}</QueryView>
                    </Panel>
                  </div>
                  <Panel flush title="Recent executions" action={<Link href="/broker?tab=executions" className={textLink}>All executions</Link>}><ExecutionsTable rows={runs.slice(0, 6)} empty="No executions in this period." /></Panel>
                  <div className="grid items-start gap-5 lg:grid-cols-2">
                    <Panel flush title="Highest scoring agents" action={<Link href="/agents" className={textLink}>All agents</Link>}>
                      <DataTable label="Highest scoring agents" rows={top} rowKey={(a) => a.address} empty="No agent has been tested yet." columns={[
                        { header: "Agent", cell: (a) => <Link href={agentHref(a.address)} className="font-medium hover:underline">{a.name}</Link> },
                        { header: "Score", cell: (a) => <ScoreBar card={a.card} /> },
                        { header: "Verdict", cell: (a) => <VerdictStatus verdict={a.verdict} /> },
                      ]} />
                    </Panel>
                    <Panel flush title="Recent failures"><ExecutionsTable label="Recent failures" rows={failed.slice(0, 5)} empty="No execution failed in this period." /></Panel>
                  </div>
                </>
              )}
            </>
          );
        }}
      </QueryView>
    </>
  );
}
