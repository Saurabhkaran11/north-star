"use client";

import Link from "next/link";
import { useState } from "react";
import { Field, SelectField } from "@/components/shared/fields";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/states";
import { VerdictStatus } from "@/components/shared/status";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CompareCheckbox, CompareTray } from "@/features/agents/compare-picker";
import { ScoreBar } from "@/features/agents/score";
import { useAgents } from "@/hooks/use-north-star";
import { type AgentRecord, agentHref, matches } from "@/lib/agents";
import { credits, num, plural, seconds } from "@/lib/format";
import { VERDICTS } from "@/lib/scoring";

const SORTS = {
  score: { label: "Highest score", by: (a: AgentRecord, b: AgentRecord) => (b.card?.total ?? -1) - (a.card?.total ?? -1) },
  price: { label: "Lowest price", by: (a: AgentRecord, b: AgentRecord) => (a.price ?? 0) - (b.price ?? 0) },
  recent: { label: "Recently tested", by: (a: AgentRecord, b: AgentRecord) => (b.card?.created_at ?? "").localeCompare(a.card?.created_at ?? "") },
  name: { label: "Name", by: (a: AgentRecord, b: AgentRecord) => a.name.localeCompare(b.name) },
};
const NO_FILTERS = { query: "", category: "all", verdict: "all", maxPrice: "", sort: "score" as keyof typeof SORTS };
const PAGE = 12;

export function MarketplacePage() {
  const listed = useAgents().filter((a) => a.listed);
  const [filters, setFilters] = useState(NO_FILTERS);
  const [limit, setLimit] = useState(PAGE);
  const set = (change: Partial<typeof NO_FILTERS>) => { setFilters((f) => ({ ...f, ...change })); setLimit(PAGE); };
  const categories = [...new Set(listed.flatMap((a) => a.categories))].sort();
  const rows = listed
    .filter((a) => matches(a, filters.query))
    .filter((a) => filters.category === "all" || a.categories.includes(filters.category))
    .filter((a) => filters.verdict === "all" || a.verdict.key === filters.verdict)
    .filter((a) => filters.maxPrice === "" || (a.price ?? 0) <= Number(filters.maxPrice))
    .sort(SORTS[filters.sort].by);
  return (
    <>
      <PageHeader title="Marketplace" description="Agents the Broker can hire, with what they cost and how they tested." actions={<Link href="/broker" className={buttonVariants()}>Hire for a job</Link>} />
      {listed.length ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr_1fr]">
            <Field label="Search">{(c) => <Input {...c} type="search" value={filters.query} onChange={(e) => set({ query: e.target.value })} placeholder="Name, creator or capability" />}</Field>
            <SelectField label="Category" value={filters.category} onChange={(category) => set({ category })} options={[{ key: "all", label: "Any category" }, ...categories.map((c) => ({ key: c, label: c }))]} />
            <SelectField label="Verdict" value={filters.verdict} onChange={(verdict) => set({ verdict })} options={[{ key: "all", label: "Any verdict" }, ...VERDICTS]} />
            <Field label="Max price (credits)">{(c) => <Input {...c} type="number" min={0} value={filters.maxPrice} onChange={(e) => set({ maxPrice: e.target.value })} placeholder="Any" />}</Field>
            <SelectField label="Sort by" value={filters.sort} onChange={(sort) => set({ sort: sort as keyof typeof SORTS })} options={Object.entries(SORTS).map(([key, { label }]) => ({ key, label }))} />
          </div>
          <p role="status" className="text-[0.8125rem] text-muted-foreground">{num(rows.length)} of {plural(listed.length, "agent")}. Categories are read from each listing&apos;s own words.</p>
          {rows.length ? (
            <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{rows.slice(0, limit).map((a) => <li key={a.address}><AgentCard agent={a} /></li>)}</ul>
          ) : <EmptyState title="No agent matches these filters" action={<Button variant="outline" onClick={() => set(NO_FILTERS)}>Clear filters</Button>}>Try a wider search, another category or a higher price.</EmptyState>}
          {rows.length > limit ? <Button variant="outline" className="justify-self-center" onClick={() => setLimit(limit + PAGE)}>Show more</Button> : null}
          <CompareTray />
        </>
      ) : <EmptyState title="No agents are listed for hire" action={<Link href="/agents" className={buttonVariants({ variant: "outline" })}>See every tested agent</Link>}>The marketplace shows the agents in the Broker&apos;s registry. Add the agents you bought to data/registry.json with a name, address, creator, capability and price.</EmptyState>}
    </>
  );
}

function AgentCard({ agent: a }: { agent: AgentRecord }) {
  return (
    <article className="flex h-full flex-col gap-3 rounded-lg border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold wrap-anywhere"><Link href={agentHref(a.address)} className="hover:underline">{a.name}</Link></h2>
          <p className="text-[0.8125rem] text-muted-foreground">by {a.creator || "an unnamed creator"}</p>
        </div>
        <p className="font-semibold whitespace-nowrap tabular-nums">{a.price ? credits(a.price) : "Free"}</p>
      </div>
      <p className="grow wrap-anywhere">{a.capability || "No capability stated."}</p>
      <ul aria-label="Likely categories" className="flex flex-wrap gap-1.5">{a.categories.map((c) => <li key={c} className="rounded-md border px-1.5 py-0.5 text-xs text-muted-foreground">{c}</li>)}</ul>
      <div className="grid gap-2 border-t pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><VerdictStatus verdict={a.verdict} />{a.card ? <span className="text-[0.8125rem] text-muted-foreground">{a.card.median_latency_s == null ? "No reply" : `Replies in ${seconds(a.card.median_latency_s)}`}</span> : null}</div>
        {a.card ? <ScoreBar card={a.card} /> : null}
        <CompareCheckbox agent={a} label />
      </div>
    </article>
  );
}
