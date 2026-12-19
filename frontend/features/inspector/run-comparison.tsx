"use client";

import Link from "next/link";
import { useState } from "react";
import { SelectField } from "@/components/shared/fields";
import { Panel } from "@/components/shared/panel";
import { EmptyState } from "@/components/shared/states";
import { VerdictStatus } from "@/components/shared/status";
import { buttonVariants } from "@/components/ui/button";
import { Breakdown } from "@/features/agents/score";
import { num, seconds, when } from "@/lib/format";
import { outOf, PARTS, verdictOf } from "@/lib/scoring";
import type { Scorecard } from "@/types/api";

/** Two evaluations side by side: the same agent before and after a change, or two different agents. */
export function RunComparison({ cards, nameOf }: { cards: Scorecard[]; nameOf: (address: string) => string }) {
  const keyOf = (c: Scorecard) => `${c.address}|${c.created_at}`;
  const [left, setLeft] = useState<string>();
  const [right, setRight] = useState<string>();
  if (cards.length < 2) return <EmptyState title="Two evaluations are needed" action={<Link href="/inspector" className={buttonVariants()}>Run an evaluation</Link>}>Run at least two evaluations, then compare them here part by part.</EmptyState>;
  // To start with: the newest, and an earlier test of the same agent if there is one.
  const b = cards.find((c) => keyOf(c) === right) ?? cards[0];
  const a = cards.find((c) => keyOf(c) === left) ?? cards.find((c) => c !== b && c.address === b.address) ?? cards.find((c) => c !== b)!;
  const options = cards.map((c) => ({ key: keyOf(c), label: `${nameOf(c.address)}, ${when(c.created_at)}, ${Math.round(c.total)} of ${outOf(c)}` }));
  const comparable = a.graded === b.graded;
  const change = b.total - a.total;
  return (
    <div className="grid gap-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="First evaluation" value={keyOf(a)} onChange={setLeft} options={options} />
        <SelectField label="Second evaluation" value={keyOf(b)} onChange={setRight} options={options} />
      </div>
      <p role="status" className="text-base">
        {!comparable ? "One of these was not graded for quality, so the totals cannot be compared. The measured parts can."
          : Math.round(change) === 0 ? "Both scored the same in total."
          : <>The second scored <b className="tabular-nums">{num(Math.abs(change))} {Math.abs(Math.round(change)) === 1 ? "point" : "points"} {change > 0 ? "higher" : "lower"}</b>. {biggestChange(a, b)}</>}
      </p>
      <div className="grid gap-5 lg:grid-cols-2">
        {[a, b].map((card, i) => (
          <Panel key={i} title={nameOf(card.address)} description={when(card.created_at)} action={<VerdictStatus verdict={verdictOf(card)} />}>
            <div className="grid gap-4">
              <p className="text-3xl font-semibold tabular-nums">{Math.round(card.total)}<span className="text-base font-normal text-muted-foreground"> of {outOf(card)}</span></p>
              <Breakdown card={card} explain={false} />
              <p className="text-[0.8125rem] text-muted-foreground">Answered {card.replies} of {card.runs}. Median reply {seconds(card.median_latency_s)}.</p>
              <p className="wrap-anywhere">{card.reason}</p>
            </div>
          </Panel>
        ))}
      </div>
    </div>
  );
}
function biggestChange(a: Scorecard, b: Scorecard) {
  const [top] = PARTS.map((p) => ({ label: p.label, by: b.parts[p.key] - a.parts[p.key] })).sort((x, y) => Math.abs(y.by) - Math.abs(x.by));
  return Math.abs(top.by) >= 0.5 ? `The largest change is in ${top.label.toLowerCase()}, ${num(Math.abs(top.by))} ${top.by > 0 ? "up" : "down"}.` : "";
}
