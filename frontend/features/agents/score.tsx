import { cn } from "cn";
import { Status, VerdictStatus } from "@/components/shared/status";
import { Facts } from "@/components/shared/panel";
import { DataTable } from "@/components/tables/data-table";
import { num, seconds, when } from "@/lib/format";
import { outOf, PARTS, pointsLost, verdictOf } from "@/lib/scoring";
import type { Scorecard } from "@/types/api";

/** The score with its four parts drawn to scale. Charcoal was measured, hatched champagne was judged by a model. */
export function ScoreBar({ card }: { card: Pick<Scorecard, "total" | "graded" | "parts"> | null }) {
  if (!card) return <span className="text-muted-foreground">Not tested</span>;
  return (
    <span className="flex min-w-36 items-center gap-2.5">
      <b className="w-7 text-right font-semibold tabular-nums">{Math.round(card.total)}</b>
      <span role="img" aria-label={PARTS.map((p) => `${p.label} ${p.source === "judged" && !card.graded ? "not graded" : `${num(card.parts[p.key])} of ${p.weight}`}`).join(", ")} className="flex h-2 grow gap-0.5">
        {PARTS.map((p) => (
          <span key={p.key} className="overflow-hidden rounded-xs bg-track" style={{ flex: p.weight }}>
            <i className={cn("block h-full", p.source === "judged" ? "hatched bg-judged" : "bg-measured")} style={{ width: `${(100 * card.parts[p.key]) / p.weight}%` }} />
          </span>
        ))}
      </span>
    </span>
  );
}

export function Breakdown({ card, explain = true }: { card: Pick<Scorecard, "parts" | "graded">; explain?: boolean }) {
  return (
    <ul className="grid gap-3">
      {PARTS.map((p) => {
        const missing = p.source === "judged" && !card.graded;
        return (
          <li key={p.key} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">{p.label}<Status tone={p.source}>{p.source === "judged" ? "Judged by AI" : "Measured"}</Status></span>
            <span className="tabular-nums">{missing ? "not graded" : `${num(card.parts[p.key], card.parts[p.key] % 1 ? 1 : 0)} of ${p.weight}`}</span>
            <span aria-hidden className="col-span-2 h-2 overflow-hidden rounded-xs bg-track"><i className={cn("block h-full", p.source === "judged" ? "hatched bg-judged" : "bg-measured")} style={{ width: `${(100 * card.parts[p.key]) / p.weight}%` }} /></span>
            {explain ? <span className="col-span-2 text-[0.8125rem] text-muted-foreground">{p.help}</span> : null}
          </li>
        );
      })}
    </ul>
  );
}

/** Everything a score rests on: the reason, what was claimed, what was sent, and each test case. */
export function Evidence({ card }: { card: Scorecard }) {
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="text-4xl font-semibold tracking-tight tabular-nums">{Math.round(card.total)}<span className="text-base font-normal text-muted-foreground"> of {outOf(card)}</span></p>
        <div className="grid gap-1">
          <VerdictStatus verdict={verdictOf(card)} />
          <span className="text-[0.8125rem] text-muted-foreground">Tested {when(card.created_at)}</span>
        </div>
      </div>
      <p className="max-w-prose wrap-anywhere"><b>Why this score:</b> {card.reason || "No reason was recorded."}</p>
      {card.flags?.map((f) => <p key={f} className="rounded-md bg-warn-soft px-3 py-2 text-warn-text wrap-anywhere">Warning: {f}</p>)}
      <Breakdown card={card} />
      {pointsLost(card).length ? (
        <div className="grid gap-2">
          <p className="font-medium">What cost it points</p>
          <ul className="grid gap-2">
            {pointsLost(card).map((l) => (
              <li key={l.key} className="grid gap-0.5">
                <span className="font-medium">{l.label}, {num(l.lost, l.lost % 1 ? 1 : 0)} lost</span>
                <span className="text-[0.8125rem] text-muted-foreground">{l.reason}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <Facts items={[
        ["Listing claims", card.claim || "Nothing stated"],
        ["Test message", card.test_prompt || "Written by the Inspector from the claim"],
        ["Replies", `${card.replies} of ${card.runs} runs${card.graded_replies ? `, ${card.graded_replies} graded` : ""}`],
        ["Median reply", card.median_latency_s == null ? "No reply" : seconds(card.median_latency_s)],
        ["Consistency from", card.semantic_checked ? "Format, length and meaning" : "Format and length only"],
      ]} />
      {card.cases?.length ? (
        <div className="rounded-lg border">
          <DataTable label="Test cases in this evaluation" rows={card.cases} rowKey={(_, i) => String(i)} columns={[
            { header: "Test message", cell: (c) => <span className="wrap-anywhere">{c.prompt}</span> },
            { header: "Answered", numeric: true, cell: (c) => `${c.replies} of ${c.runs}` },
            { header: "Quality", numeric: true, cell: (c) => (c.quality == null ? "not graded" : `${num(c.quality, 1)} of 40`) },
          ]} />
        </div>
      ) : null}
      {card.notes.map((n) => <p key={n} className="text-[0.8125rem] text-muted-foreground">{n}</p>)}
      <p className="max-w-prose text-[0.8125rem] text-muted-foreground">Quality is an automated opinion from a language model, not a guarantee. The replies themselves are not stored.</p>
    </div>
  );
}
