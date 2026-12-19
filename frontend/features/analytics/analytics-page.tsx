"use client";

import Link from "next/link";
import { useState } from "react";
import { BarList, OutcomeChart, TrendChart } from "@/components/charts/charts";
import { PeriodSelect } from "@/components/shared/fields";
import { PageHeader } from "@/components/shared/page-header";
import { MetricStrip, Panel } from "@/components/shared/panel";
import { EmptyState, QueryView } from "@/components/shared/states";
import { DataTable } from "@/components/tables/data-table";
import { buttonVariants } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { ScoreBar } from "@/features/agents/score";
import { useAgents, useExecutions, useHistory, useMetrics, useSnapshot } from "@/hooks/use-north-star";
import { useNow } from "@/hooks/use-now";
import { agentHref, isBroker, toolName } from "@/lib/agents";
import { outcomesByDay } from "@/lib/analytics";
import { tookSeconds } from "@/lib/executions";
import { mean, median, num, percent, seconds } from "@/lib/format";
import { byDay, within } from "@/lib/period";
import { VERDICTS, verdictOf } from "@/lib/scoring";
import { useTabSession } from "@/stores/workspace";
import type { ExecutionSummary, Scorecard } from "@/types/api";

const TOOLS = ["northstar-inspector", "northstar-listing-doctor", "northstar-broker"];

export function AnalyticsPage() {
  const [tool, setTool] = useState("all");
  const executions = useExecutions();
  const history = useHistory();
  return (
    <>
      <PageHeader title="Analytics" description="Computed from the executions, evaluations and receipts this server has stored." actions={
        <>
          <NativeSelect aria-label="Tool" value={tool} onChange={(e) => setTool(e.target.value)}><NativeSelectOption value="all">All tools</NativeSelectOption>{TOOLS.map((t) => <NativeSelectOption key={t} value={t}>{toolName(t)}</NativeSelectOption>)}</NativeSelect>
          <PeriodSelect />
        </>
      } />
      <QueryView query={executions} rows={6}>{(runs) => <QueryView query={history}>{(h) => <Report tool={tool} runs={runs} cards={Object.values(h).flat()} />}</QueryView>}</QueryView>
      <ModelUsage />
    </>
  );
}

function Report({ tool, runs: allRuns, cards: allCards }: { tool: string; runs: ExecutionSummary[]; cards: Scorecard[] }) {
  const period = useTabSession((s) => s.period);
  const now = useNow();
  const allJobs = useSnapshot().data?.jobs ?? [];
  const agents = useAgents();
  const shows = (agent: string) => tool === "all" || tool === agent;
  const runs = allRuns.filter((x) => shows(x.agent) && within(x.created_at, period, now));
  const cards = shows("northstar-inspector") ? allCards.filter((c) => within(c.created_at, period, now)) : [];
  const jobs = shows("northstar-broker") ? allJobs.filter((j) => within(j.created_at, period, now)) : [];
  if (!runs.length && !cards.length && !jobs.length) return <EmptyState title="No activity in this period" action={<Link href="/inspector" className={buttonVariants()}>Test an agent</Link>}>Analytics are built from real requests. Run an evaluation or a Broker job, or pick a longer period.</EmptyState>;

  const succeeded = runs.filter((x) => x.state === "succeeded");
  const finished = runs.filter((x) => x.state === "succeeded" || x.state === "failed");
  const hires = jobs.flatMap((j) => j.hires);
  const delivered = hires.filter((h) => h.delivered);
  const daily = byDay(cards);
  const gradedByDay = byDay(cards.filter((c) => c.graded));
  const performance = [...new Set([...cards.map((c) => c.address), ...hires.map((h) => h.address)])].map((address) => {
    const tests = cards.filter((c) => c.address === address);
    const hired = hires.filter((h) => h.address === address);
    return { address, name: agents.find((a) => a.address === address)?.name ?? hired[0]?.name ?? address, latest: tests.toSorted((a, b) => b.created_at.localeCompare(a.created_at))[0] ?? null, tests: tests.length, hired: hired.length, delivered: hired.filter((h) => h.delivered).length, earned: hired.filter((h) => h.delivered).reduce((s, h) => s + h.price, 0) };
  });
  return (
    <>
      <MetricStrip items={[
        { label: "Executions", value: num(runs.length), hint: `${finished.length} finished` },
        { label: "Success rate", value: percent(succeeded.length, finished.length), hint: `${finished.length - succeeded.length} failed` },
        { label: "Median duration", value: seconds(median(finished.map(tookSeconds))), hint: "finished executions" },
        { label: "Evaluations", value: num(cards.length), hint: `average score ${num(mean(cards.filter((c) => c.graded).map((c) => c.total)))}` },
        { label: "Hires delivered", value: percent(delivered.length, hires.length), hint: `${delivered.length} of ${hires.length} passed the check` },
        { label: "Credits spent", value: num(jobs.reduce((s, j) => s + j.spent, 0)), hint: `of ${num(jobs.reduce((s, j) => s + j.budget, 0))} budgeted` },
      ]} />
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Success and failure by day"><OutcomeChart label="Executions by day" days={outcomesByDay(runs)} /></Panel>
        <Panel flush title="By tool" action={<Link href="/broker?tab=executions" className="rounded-sm text-[0.8125rem] font-medium text-measured-text hover:underline">See each execution</Link>}>
          <DataTable label="Executions by tool" rows={TOOLS.filter((t) => runs.some((x) => x.agent === t))} rowKey={(t) => t} empty="No executions in this period." columns={[
            { header: "Tool", cell: (t) => <span className="font-medium">{toolName(t)}</span> },
            { header: "Executions", numeric: true, cell: (t) => runs.filter((x) => x.agent === t).length },
            { header: "Success rate", numeric: true, cell: (t) => percent(succeeded.filter((x) => x.agent === t).length, finished.filter((x) => x.agent === t).length) },
            { header: "Median duration", numeric: true, cell: (t) => seconds(median(finished.filter((x) => x.agent === t).map(tookSeconds))) },
          ]} />
        </Panel>
      </div>
      {cards.length ? (
        <div className="grid gap-5 lg:grid-cols-3">
          <Panel title="Average score by day"><TrendChart label="Average evaluation score by day" max={100} points={gradedByDay.map((g) => ({ x: g.day, y: mean(g.items.map((c) => c.total)) ?? 0 }))} /></Panel>
          <Panel title="Reply time by day" description="Mean of each test's median reply."><TrendChart label="Average reply time by day" unit="s" points={daily.flatMap((g) => { const y = mean(g.items.flatMap((c) => c.median_latency_s ?? [])); return y == null ? [] : [{ x: g.day, y }]; })} /></Panel>
          <Panel title="Evaluation verdicts"><BarList rows={VERDICTS.filter((v) => v.key !== "untested").map((v) => ({ label: v.label, value: cards.filter((c) => verdictOf(c).key === v.key).length }))} /></Panel>
        </div>
      ) : null}
      {performance.length ? (
        <Panel flush title="Agent performance" description="Every agent tested or hired in this period.">
          <DataTable label="Agent performance" rows={performance} rowKey={(a) => a.address} pageSize={10} sortBy="Latest score" columns={[
            { header: "Agent", sort: (a) => a.name.toLowerCase(), cell: (a) => <Link href={agentHref(a.address)} className="font-medium hover:underline">{a.name}</Link> },
            { header: "Latest score", sort: (a) => a.latest?.total ?? -1, cell: (a) => <ScoreBar card={a.latest} /> },
            { header: "Tests", numeric: true, sort: (a) => a.tests, cell: (a) => a.tests },
            { header: "Hired", numeric: true, sort: (a) => a.hired, cell: (a) => a.hired },
            { header: "Delivered", numeric: true, sort: (a) => a.delivered, cell: (a) => `${a.delivered} of ${a.hired}` },
            { header: "Credits earned", numeric: true, sort: (a) => a.earned, cell: (a) => num(a.earned) },
          ]} />
        </Panel>
      ) : null}
      {runs.some((x) => isBroker(x.agent)) && !jobs.length ? <p className="text-muted-foreground">Broker jobs in this period have no receipt yet.</p> : null}
    </>
  );
}

/** Administrators only. Cost appears only when the server has counted real model calls. */
function ModelUsage() {
  const { data } = useMetrics();
  if (!data) return null;
  const { llm, timings } = data;
  const rows = Object.entries(timings).map(([name, t]) => ({ name, ...t }));
  return (
    <Panel flush title="Language model usage and timings" description="Counted by this server process since it started, whatever period is chosen. Agents running as separate processes keep their own counts.">
      <div className="p-4">{llm.calls ? <MetricStrip items={[{ label: "Model calls", value: num(llm.calls), hint: `${num(llm.failed)} failed` }, { label: "Input tokens", value: num(llm.input_tokens) }, { label: "Output tokens", value: num(llm.output_tokens) }, { label: "Estimated cost", value: `$${num(llm.cost_usd, 4)}`, hint: "from published prices" }]} /> : <p className="text-muted-foreground">This process has not called a language model, so there is no cost to show.</p>}</div>
      {rows.length ? <div className="border-t"><DataTable label="Timings" rows={rows} rowKey={(t) => t.name} pageSize={8} columns={[
        { header: "Measurement", cell: (t) => <code className="font-mono text-[0.8125rem]">{t.name}</code> },
        { header: "Count", numeric: true, sort: (t) => t.count, cell: (t) => num(t.count) },
        { header: "Median", numeric: true, sort: (t) => t.p50_s, cell: (t) => `${t.p50_s}s` },
        { header: "95th percentile", numeric: true, sort: (t) => t.p95_s, cell: (t) => `${t.p95_s}s` },
        { header: "Slowest", numeric: true, sort: (t) => t.max_s, cell: (t) => `${t.max_s}s` },
      ]} /></div> : null}
    </Panel>
  );
}
