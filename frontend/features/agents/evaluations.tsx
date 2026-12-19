"use client";

import Link from "next/link";
import { useState } from "react";
import { VerdictStatus } from "@/components/shared/status";
import { type Column, DataTable } from "@/components/tables/data-table";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { agentHref } from "@/lib/agents";
import { download, num, seconds, when } from "@/lib/format";
import { outOf, PARTS, verdictOf } from "@/lib/scoring";
import type { Scorecard } from "@/types/api";
import { Evidence, ScoreBar } from "./score";

function reportMarkdown(name: string, c: Scorecard) {
  return [
    `# North Star evaluation: ${name}`, "", `Agent: ${c.address}`, `Tested: ${c.created_at}`,
    `Score: ${Math.round(c.total)}/${outOf(c)} (${verdictOf(c).label})`, "",
    ...PARTS.map((p) => `- ${p.label}: ${p.source === "judged" && !c.graded ? "not graded" : `${num(c.parts[p.key], 1)} of ${p.weight}`}`), "",
    `Why: ${c.reason}`, `Listing claims: ${c.claim}`, `Test message: ${c.test_prompt || "(written from the claim)"}`,
    `Replies: ${c.replies} of ${c.runs}; median reply ${seconds(c.median_latency_s)}`,
    ...(c.cases ?? []).map((k) => `- Case: ${k.prompt} | answered ${k.replies}/${k.runs} | quality ${k.quality ?? "not graded"}`),
    ...c.notes.map((n) => `Note: ${n}`), ...(c.flags ?? []).map((f) => `Warning: ${f}`), "",
    "Quality is an automated opinion from a language model, not a guarantee.",
  ].join("\n");
}

export function ExportEvaluation({ name, card }: { name: string; card: Scorecard }) {
  const stem = `north-star-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${card.created_at.slice(0, 10)}`;
  return (
    <div data-no-print className="flex flex-wrap gap-2">
      <Button variant="outline" size="sm" onClick={() => download(`${stem}.md`, reportMarkdown(name, card), "text/markdown")}>Export report</Button>
      <Button variant="outline" size="sm" onClick={() => download(`${stem}.json`, JSON.stringify(card, null, 2), "application/json")}>Export data</Button>
      <Button variant="outline" size="sm" onClick={() => window.print()}>Print</Button>
    </div>
  );
}

export function EvaluationTable({ cards, nameOf, showAgent }: { cards: Scorecard[]; nameOf: (address: string) => string; showAgent?: boolean }) {
  const [open, setOpen] = useState<Scorecard | null>(null);
  const agent: Column<Scorecard> = { header: "Agent", sort: (c) => nameOf(c.address).toLowerCase(), cell: (c) => <Link className="font-medium hover:underline" href={agentHref(c.address)}>{nameOf(c.address)}</Link> };
  return (
    <>
      <DataTable label="Evaluations" rows={cards} rowKey={(c) => `${c.address}${c.created_at}`} pageSize={10} sortBy="Tested" empty="No evaluation matches." columns={[
        ...(showAgent ? [agent] : []),
        { header: "Tested", sort: (c) => c.created_at, cell: (c) => <span className="whitespace-nowrap">{when(c.created_at)}</span> },
        { header: "Score", sort: (c) => c.total, cell: (c) => <ScoreBar card={c} /> },
        { header: "Verdict", cell: (c) => <VerdictStatus verdict={verdictOf(c)} /> },
        { header: "Answered", numeric: true, cell: (c) => `${c.replies} of ${c.runs}` },
        { header: "Median reply", numeric: true, sort: (c) => c.median_latency_s ?? Infinity, cell: (c) => (c.median_latency_s == null ? "none" : seconds(c.median_latency_s)) },
        { header: "Evidence", cell: (c) => <Button variant="outline" size="sm" aria-label={`Open the evidence for ${nameOf(c.address)}, ${when(c.created_at)}`} onClick={() => setOpen(c)}>Open</Button> },
      ]} />
      <Dialog open={open !== null} onOpenChange={(next) => { if (!next) setOpen(null); }}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
          <DialogTitle>{open ? nameOf(open.address) : "Evaluation"}</DialogTitle>
          <DialogDescription>The evidence behind one evaluation.</DialogDescription>
          {open ? <><Evidence card={open} /><ExportEvaluation name={nameOf(open.address)} card={open} /></> : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
