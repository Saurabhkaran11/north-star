"use client";

import { cn } from "cn";
import Link from "next/link";
import { useState } from "react";
import { Ago } from "@/components/shared/elapsed";
import { Field } from "@/components/shared/fields";
import { PageHeader } from "@/components/shared/page-header";
import { Panel } from "@/components/shared/panel";
import { EmptyState } from "@/components/shared/states";
import { VerdictStatus } from "@/components/shared/status";
import { DataTable } from "@/components/tables/data-table";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAgents } from "@/hooks/use-north-star";
import { agentHref, matches } from "@/lib/agents";
import { shortAddress } from "@/lib/format";
import { VERDICTS } from "@/lib/scoring";
import { CompareCheckbox, CompareTray } from "./compare-picker";
import { ScoreBar } from "./score";

export function AgentsPage() {
  const agents = useAgents();
  const [query, setQuery] = useState("");
  const [verdict, setVerdict] = useState("all");
  const rows = agents.filter((a) => matches(a, query) && (verdict === "all" || a.verdict.key === verdict));
  const options = [{ key: "all", label: "All", n: agents.length }, ...VERDICTS.map((v) => ({ key: v.key, label: v.label, n: agents.filter((a) => a.verdict.key === v.key).length }))].filter((o) => o.n || o.key === "all");
  return (
    <>
      <PageHeader title="Agents" description="Every agent North Star knows about, tested or not. Open one to see the evidence behind its score." actions={<Link href="/inspector" className={buttonVariants()}>Test an agent</Link>} />
      {agents.length ? (
        <>
          <div className="flex flex-wrap items-end gap-4">
            <Field label="Search" className="w-full sm:w-72">{(c) => <Input {...c} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, claim or address" />}</Field>
            <fieldset className="flex flex-wrap gap-1.5">
              <legend className="mb-1.5 font-medium">Verdict</legend>
              {options.map((o) => (
                <label key={o.key} className={cn("cursor-pointer rounded-md border px-2.5 py-1 has-focus-visible:outline-2 has-focus-visible:outline-ring", verdict === o.key ? "border-primary bg-measured-soft text-measured-text" : "bg-card")}>
                  <input type="radio" name="verdict" className="sr-only" checked={verdict === o.key} onChange={() => setVerdict(o.key)} />
                  {o.label} <span className="tabular-nums opacity-80">{o.n}</span>
                </label>
              ))}
            </fieldset>
          </div>
          <Panel flush>
            <DataTable label="All known agents" rows={rows} rowKey={(a) => a.address} pageSize={12} sortBy="Score" empty="No agent matches these filters." columns={[
              { header: "Compare", cell: (a) => <CompareCheckbox agent={a} /> },
              { header: "Agent", sort: (a) => a.name.toLowerCase(), cell: (a) => <div className="grid"><Link href={agentHref(a.address)} className="font-medium hover:underline">{a.name}</Link><span className="text-[0.8125rem] text-muted-foreground">{a.creator ? `by ${a.creator}` : shortAddress(a.address)}</span></div> },
              { header: "Capability", cell: (a) => <span className="block max-w-72 wrap-anywhere">{a.purpose || "Not stated"}</span> },
              { header: "Verdict", cell: (a) => <VerdictStatus verdict={a.verdict} /> },
              { header: "Score", sort: (a) => a.card?.total ?? -1, cell: (a) => <ScoreBar card={a.card} /> },
              { header: "For hire", cell: (a) => (a.listed ? "Listed" : <span className="text-muted-foreground">No</span>) },
              { header: "Last tested", sort: (a) => a.card?.created_at ?? "", cell: (a) => (a.card ? <Ago iso={a.card.created_at} /> : <span className="text-muted-foreground">Never</span>) },
            ]} />
          </Panel>
          <CompareTray />
        </>
      ) : <EmptyState title="No agent is known yet" action={<Link href="/inspector" className={buttonVariants()}>Test the first one</Link>}>Agents appear here once the Inspector has tested them or they are added to the Broker&apos;s registry.</EmptyState>}
    </>
  );
}
