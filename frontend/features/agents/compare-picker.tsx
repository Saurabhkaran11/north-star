"use client";

import Link from "next/link";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useAgents } from "@/hooks/use-north-star";
import type { AgentRecord } from "@/lib/agents";
import { MAX_COMPARE, useTabSession } from "@/stores/workspace";

export const compareHref = (addresses: string[]) => `/agents/compare?agents=${addresses.map(encodeURIComponent).join(",")}`;

export function CompareCheckbox({ agent, label }: { agent: AgentRecord; label?: boolean }) {
  const picked = useTabSession((s) => s.compare);
  const toggle = useTabSession((s) => s.toggleCompare);
  const checked = picked.includes(agent.address);
  const box = (
    <Checkbox aria-label={`Compare ${agent.name}`} checked={checked} onCheckedChange={() => {
      if (!checked && picked.length >= MAX_COMPARE) toast.error(`Compare up to ${MAX_COMPARE} agents at a time.`);
      else toggle(agent.address);
    }} />
  );
  return label ? <label className="flex cursor-pointer items-center gap-2 text-[0.8125rem] text-muted-foreground">{box}Compare</label> : box;
}

/** Appears once something is picked, and says what is still needed. */
export function CompareTray() {
  const picked = useTabSession((s) => s.compare);
  const clear = useTabSession((s) => s.clearCompare);
  const agents = useAgents();
  if (!picked.length) return null;
  const names = picked.map((a) => agents.find((x) => x.address === a)?.name).filter(Boolean).join(", ");
  return (
    <div role="status" className="sticky bottom-4 z-20 mx-auto flex w-fit max-w-full flex-wrap items-center gap-3 rounded-lg border bg-popover px-4 py-2.5 shadow-lg">
      <span className="min-w-0"><b>{picked.length}</b> picked: {names}</span>
      {picked.length < 2 ? <span className="text-muted-foreground">Pick one more to compare.</span> : <Link href={compareHref(picked)} className={buttonVariants({ size: "sm" })}>Compare {picked.length} agents</Link>}
      <Button variant="ghost" size="sm" onClick={clear}>Clear</Button>
    </div>
  );
}
