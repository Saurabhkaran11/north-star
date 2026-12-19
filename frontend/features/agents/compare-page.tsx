"use client";

import Link from "next/link";
import { PageHeader } from "@/components/shared/page-header";
import { Panel } from "@/components/shared/panel";
import { EmptyState } from "@/components/shared/states";
import { Status, VerdictStatus } from "@/components/shared/status";
import { buttonVariants } from "@/components/ui/button";
import { useAgents, useHistory } from "@/hooks/use-north-star";
import { type AgentRecord, agentHref } from "@/lib/agents";
import { credits, num, seconds, when } from "@/lib/format";
import { PARTS } from "@/lib/scoring";
import { MAX_COMPARE, useTabSession } from "@/stores/workspace";
import { ScoreBar } from "./score";

interface Row { label: string; cell: (a: AgentRecord) => React.ReactNode; value?: (a: AgentRecord) => number | null | undefined; lowWins?: boolean }

/** The one agent that clearly leads a row, if there is one. */
function leader(picked: AgentRecord[], { value, lowWins }: Row) {
  if (!value) return null;
  const known = picked.flatMap((a) => { const v = value(a); return v == null ? [] : [{ a, v }]; });
  if (known.length < 2) return null;
  const best = (lowWins ? Math.min : Math.max)(...known.map((k) => k.v));
  const top = known.filter((k) => k.v === best);
  return top.length === 1 ? top[0].a.address : null;
}

export function ComparePage({ addresses }: { addresses: string[] }) {
  const saved = useTabSession((s) => s.compare);
  const history = useHistory().data;
  const agents = useAgents();
  const wanted = addresses.length ? addresses : saved;
  const picked = [...new Set(wanted)].flatMap((address) => agents.find((a) => a.address === address) ?? []).slice(0, MAX_COMPARE);
  if (picked.length < 2) {
    return (
      <>
        <PageHeader title="Compare agents" />
        <EmptyState title="Pick two or three agents" action={<Link href="/agents" className={buttonVariants()}>Go to Agents</Link>}>Tick the agents you want in the Agents or Marketplace page, then choose Compare.</EmptyState>
      </>
    );
  }
  const rows: Row[] = [
    { label: "Verdict", cell: (a) => <VerdictStatus verdict={a.verdict} /> },
    { label: "Score", cell: (a) => <ScoreBar card={a.card} />, value: (a) => (a.card?.graded ? a.card.total : null) }, // out of 60 is not comparable
    ...PARTS.map((p): Row => ({ label: p.label, cell: (a) => (!a.card ? "Not tested" : p.source === "judged" && !a.card.graded ? "Not graded" : `${num(a.card.parts[p.key], 1)} of ${p.weight}`), value: (a) => (p.source === "judged" && !a.card?.graded ? null : a.card?.parts[p.key]) })),
    { label: "Answered", cell: (a) => (a.card ? `${a.card.replies} of ${a.card.runs}` : "Not tested") },
    { label: "Median reply", cell: (a) => seconds(a.card?.median_latency_s), value: (a) => (a.card?.median_latency_s == null ? null : Math.round(a.card.median_latency_s * 10)), lowWins: true },
    { label: "Price", cell: (a) => (a.price == null ? "Not listed" : a.price === 0 ? "Free" : credits(a.price)), value: (a) => a.price, lowWins: true },
    { label: "Creator", cell: (a) => a.creator || "Not stated" },
    { label: "Capability", cell: (a) => a.purpose || "Not stated" },
    { label: "Why it scored this", cell: (a) => a.card?.reason ?? "Not tested" },
    { label: "Tests on record", cell: (a) => String(history?.[a.address]?.length ?? (a.card ? 1 : 0)) },
    { label: "Last tested", cell: (a) => (a.card ? when(a.card.created_at) : "Never") },
  ];
  return (
    <>
      <PageHeader title="Compare agents" description="The same measurements for each agent, side by side. “Best” marks a clear lead on that row." actions={<Link href="/agents" className={buttonVariants({ variant: "outline" })}>Change agents</Link>} />
      <Panel flush>
        <div tabIndex={0} role="region" aria-label="Comparison" className="overflow-x-auto">
          <table className="w-full min-w-2xl text-left">
            <caption className="sr-only">Side by side comparison</caption>
            <thead><tr className="border-b"><th scope="col" className="w-40 px-4 py-3 font-medium text-muted-foreground">Measure</th>{picked.map((a) => <th key={a.address} scope="col" className="px-4 py-3 text-base font-semibold"><Link className="hover:underline" href={agentHref(a.address)}>{a.name}</Link></th>)}</tr></thead>
            <tbody>
              {rows.map((row) => {
                const best = leader(picked, row);
                return (
                  <tr key={row.label} className="border-b last:border-0">
                    <th scope="row" className="px-4 py-2.5 align-top font-normal text-muted-foreground">{row.label}</th>
                    {picked.map((a) => <td key={a.address} className="px-4 py-2.5 align-top wrap-anywhere"><div className="flex flex-wrap items-center gap-2">{row.cell(a)}{best === a.address ? <Status tone="ok">Best</Status> : null}</div></td>)}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}
