"use client";

import Link from "next/link";
import { useState } from "react";
import { SelectField } from "@/components/shared/fields";
import { Panel } from "@/components/shared/panel";
import { EmptyState } from "@/components/shared/states";
import { Status, VerdictStatus } from "@/components/shared/status";
import { buttonVariants } from "@/components/ui/button";
import { Breakdown } from "@/features/agents/score";
import { num, seconds, when } from "@/lib/format";
import { changes, type ChangeVerdict, outOf, verdictOf } from "@/lib/scoring";
import type { Scorecard } from "@/types/api";

const TONE: Record<ChangeVerdict, "ok" | "bad" | "neutral"> = { Better: "ok", Worse: "bad", Same: "neutral" };
const keyOf = (c: Scorecard) => `${c.address}|${c.created_at}`;
const time = (c: Scorecard) => Date.parse(c.created_at);

/** Two evaluations side by side: the same agent before and after a change, or two different agents. */
export function RunComparison({ cards, nameOf }: { cards: Scorecard[]; nameOf: (address: string) => string }) {
  const [left, setLeft] = useState<string>();
  const [right, setRight] = useState<string>();
  if (cards.length < 2) return <EmptyState title="Two evaluations are needed" action={<Link href="/inspector" className={buttonVariants()}>Run an evaluation</Link>}>Run at least two evaluations, then compare them here part by part.</EmptyState>;
  // To start with: the newest, and an earlier test of the same agent if there is one. A card is never picked on both sides.
  const second = cards.find((c) => keyOf(c) === right) ?? cards[0];
  const first = cards.find((c) => keyOf(c) === left && c !== second) ?? cards.find((c) => c !== second && c.address === second.address) ?? cards.find((c) => c !== second)!;
  // Compared oldest first, so picking them backwards does not turn an improvement into a regression.
  const backwards = time(first) > time(second);
  const [before, after] = backwards ? [second, first] : [first, second];
  const option = (c: Scorecard) => ({ key: keyOf(c), label: `${nameOf(c.address)}, ${when(c.created_at)}, ${Math.round(c.total)} of ${outOf(c)}` });
  const firstOptions = cards.filter((c) => c !== second).map(option);
  const secondOptions = cards.filter((c) => c !== first).map(option);

  const partChanges = changes(before, after);
  const sameTotal = Math.round(after.total) - Math.round(before.total);
  const comparable = before.graded === after.graded;
  const [largest] = [...partChanges].sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta));
  const sameAgent = before.address === after.address;
  const worse = partChanges.filter((c) => c.verdict === "Worse");
  const sameClaim = before.claim === after.claim;
  const sameTest = before.test_prompt === after.test_prompt;

  return (
    <div className="grid gap-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="First evaluation" value={keyOf(first)} onChange={(v) => setLeft(v)} options={firstOptions} />
        <SelectField label="Second evaluation" value={keyOf(second)} onChange={(v) => setRight(v)} options={secondOptions} />
      </div>
      <div className="grid gap-2 text-base">
        <p role="status">
          {!comparable ? "One of these was not graded for quality, so the totals cannot be compared. The measured parts can."
            : sameTotal === 0 ? "Both scored the same in total."
            : <>The later evaluation scored <b className="tabular-nums">{num(Math.abs(sameTotal))} {Math.abs(sameTotal) === 1 ? "point" : "points"} {sameTotal > 0 ? "higher" : "lower"}</b>.{largest && Math.abs(largest.delta) >= 0.5 ? ` The largest change is in ${largest.label.toLowerCase()}, ${num(Math.abs(largest.delta), largest.delta % 1 ? 1 : 0)} ${largest.delta > 0 ? "up" : "down"}.` : ""}</>}
        </p>
        {sameAgent && worse.length ? <p className="text-warn-text">Regression in {worse.map((c) => c.label.toLowerCase()).join(" and ")}. The later evaluation lost points the earlier one had.</p> : null}
        {backwards ? <p className="text-[0.8125rem] text-muted-foreground">Shown oldest first, so the earlier evaluation is on the left.</p> : null}
        <p className="text-[0.8125rem] text-muted-foreground">
          Claim: {sameClaim ? "same" : "different"}. Test message: {sameTest ? "same" : "different"}.
        </p>
      </div>
      <ul className="grid gap-2 rounded-lg border p-4">
        {partChanges.map((c) => (
          <li key={c.key} className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium">{c.label}</span>
            <span className="flex items-center gap-2">
              <span className="tabular-nums">{c.delta > 0 ? "+" : ""}{num(c.delta, c.delta % 1 ? 1 : 0)}</span>
              <Status tone={TONE[c.verdict]}>{c.verdict}</Status>
            </span>
          </li>
        ))}
      </ul>
      <div className="grid gap-5 lg:grid-cols-2">
        {[before, after].map((card, i) => (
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
