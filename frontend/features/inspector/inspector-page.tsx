"use client";

import Link from "next/link";
import { useState } from "react";
import { Field } from "@/components/shared/fields";
import { PageHeader } from "@/components/shared/page-header";
import { Panel } from "@/components/shared/panel";
import { Reply } from "@/components/shared/reply";
import { RunResult } from "@/components/shared/run-result";
import { SectionTabs } from "@/components/shared/section-tabs";
import { EmptyState, QueryView } from "@/components/shared/states";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EvaluationTable, ExportEvaluation } from "@/features/agents/evaluations";
import { Evidence } from "@/features/agents/score";
import { useAgents, useHistory } from "@/hooks/use-north-star";
import { agentHref } from "@/lib/agents";
import { download, shortAddress, toCsv } from "@/lib/format";
import type { Scorecard } from "@/types/api";
import { EvaluationForm } from "./evaluation-form";
import { Method } from "./method";
import { RunComparison } from "./run-comparison";
import { Suites } from "./suites";

const TABS = [{ key: "", label: "New evaluation" }, { key: "history", label: "History" }, { key: "compare", label: "Compare evaluations" }, { key: "suites", label: "Saved suites" }, { key: "method", label: "Scoring method" }];

export function InspectorPage({ tab, address }: { tab: string; address?: string }) {
  const agents = useAgents();
  const history = useHistory();
  const nameOf = (a: string) => agents.find((x) => x.address === a)?.name ?? shortAddress(a);
  const newestFirst = (h: Record<string, Scorecard[]>) => Object.values(h).flat().sort((a, b) => b.created_at.localeCompare(a.created_at));
  return (
    <>
      <PageHeader title="Inspector" description="Send an agent a test message and score what comes back. Every point is traceable to a measurement." />
      <SectionTabs base="/inspector" current={tab} items={TABS} />
      {tab === "" ? (
        <div className="grid items-start gap-5 lg:grid-cols-2">
          <Panel title="Start an evaluation"><EvaluationForm key={address ?? ""} address={address} /></Panel>
          <Panel title="Result">
            <RunResult tool="inspector" progress="Sending the test and timing each reply." idle="The scorecard appears here with the evidence behind every point. A test takes a few seconds for a fast agent, and up to two minutes for one that never answers.">
              {({ scorecard: card, execution }) => card ? (
                <>
                  <p className="font-semibold">{nameOf(card.address)}</p>
                  <Evidence card={card} />
                  <div className="flex flex-wrap gap-2"><ExportEvaluation name={nameOf(card.address)} card={card} /><Link href={agentHref(card.address)} className={buttonVariants({ variant: "outline", size: "sm" })}>Open its profile</Link></div>
                </>
              ) : <Reply text={execution.result} />}
            </RunResult>
          </Panel>
        </div>
      ) : null}
      {tab === "history" ? <QueryView query={history}>{(h) => <HistoryPanel cards={newestFirst(h)} nameOf={nameOf} />}</QueryView> : null}
      {tab === "compare" ? <QueryView query={history}>{(h) => <RunComparison cards={newestFirst(h)} nameOf={nameOf} />}</QueryView> : null}
      {tab === "suites" ? <Suites /> : null}
      {tab === "method" ? <Method /> : null}
    </>
  );
}

function HistoryPanel({ cards, nameOf }: { cards: Scorecard[]; nameOf: (address: string) => string }) {
  const [query, setQuery] = useState("");
  if (!cards.length) return <EmptyState title="No evaluations yet" action={<Link href="/inspector" className={buttonVariants()}>Run the first one</Link>}>Each test the Inspector runs is kept here, including repeat tests of the same agent.</EmptyState>;
  const q = query.trim().toLowerCase();
  const rows = cards.filter((c) => [nameOf(c.address), c.claim, c.address].some((v) => v.toLowerCase().includes(q)));
  const exportCsv = () => download("north-star-evaluations.csv", toCsv([
    ["agent", "address", "tested", "score", "graded", "answers", "speed", "quality", "consistency", "replies", "runs", "median_reply_s", "reason"],
    ...rows.map((c) => [nameOf(c.address), c.address, c.created_at, c.total, c.graded, c.parts.answers, c.parts.speed, c.parts.quality, c.parts.consistency, c.replies, c.runs, c.median_latency_s, c.reason]),
  ]), "text/csv");
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Field label="Search evaluations" className="w-full sm:w-72">{(c) => <Input {...c} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Agent name, claim or address" />}</Field>
        <Button variant="outline" onClick={exportCsv}>Export (CSV)</Button>
      </div>
      <Panel flush><EvaluationTable cards={rows} nameOf={nameOf} showAgent /></Panel>
      <p className="text-[0.8125rem] text-muted-foreground">The server returns up to 20 evaluations per agent.</p>
    </>
  );
}
