"use client";

import { Bell } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Ago } from "@/components/shared/elapsed";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { useAgents, useExecutions, useSnapshot } from "@/hooks/use-north-star";
import { type AgentRecord, agentHref, isBroker, jobHref, toolName } from "@/lib/agents";
import { plural, shorten } from "@/lib/format";
import { usePreferences } from "@/stores/workspace";
import type { ExecutionSummary, Job } from "@/types/api";

interface Notice { key: string; at: string; title: string; text: string; href: string }

/** Things worth attention, worked out from stored records. The server has no notification feed. */
function noticesFrom(executions: ExecutionSummary[], agents: AgentRecord[], jobs: Job[]): Notice[] {
  const out: Notice[] = [];
  for (const x of executions) {
    const href = isBroker(x.agent) ? jobHref(x.id) : "/broker?tab=executions";
    if (x.state === "failed") out.push({ key: x.id, at: x.updated_at, title: `${toolName(x.agent)} run failed`, text: x.error || "Open it to see its steps.", href });
    if (x.state === "awaiting_approval") out.push({ key: x.id, at: x.updated_at, title: "A plan is waiting for approval", text: "The Broker paused before spending.", href });
  }
  for (const a of agents) {
    if (a.card?.flags?.length) out.push({ key: a.address, at: a.card.created_at, title: `${a.name} was flagged`, text: a.card.flags[0], href: agentHref(a.address) });
    else if (a.verdict.key === "fail" && a.card) out.push({ key: a.address, at: a.card.created_at, title: `${a.name} did not deliver`, text: `Scored ${Math.round(a.card.total)} in its latest test.`, href: agentHref(a.address) });
  }
  jobs.forEach((j, i) => {
    const bad = j.hires.filter((h) => !h.delivered).length;
    if (bad) out.push({ key: `job-${j.execution_id ?? i}`, at: j.created_at, title: `${plural(bad, "hired agent")} failed a job`, text: shorten(j.need, 70), href: j.execution_id ? jobHref(j.execution_id) : "/broker?tab=receipts" });
  });
  return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 12);
}

export function Notifications() {
  const [open, setOpen] = useState(false);
  const seenAt = usePreferences((s) => s.noticesSeenAt);
  const markSeen = usePreferences((s) => s.markNoticesSeen);
  const notices = noticesFrom(useExecutions().data ?? [], useAgents(), useSnapshot().data?.jobs ?? []);
  const unread = notices.filter((n) => new Date(n.at).getTime() > seenAt).length;
  return (
    <Popover open={open} onOpenChange={(next) => { setOpen(next); if (next) markSeen(); }}>
      <PopoverTrigger render={<Button variant="ghost" size="icon" className="relative" aria-label={unread ? `Notifications, ${unread} new` : "Notifications"} />}>
        <Bell aria-hidden />
        {unread ? <span aria-hidden className="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-bad px-1 text-center text-[0.6875rem] leading-4 font-semibold text-white">{unread}</span> : null}
      </PopoverTrigger>
      <PopoverContent align="end" className="max-h-[70dvh] w-80 gap-0 overflow-y-auto p-0">
        <PopoverTitle className="px-4 py-3 font-semibold">Notifications</PopoverTitle>
        {notices.length ? (
          <ul>
            {notices.map((n) => (
              <li key={n.key} className="border-t">
                <Link href={n.href} onClick={() => setOpen(false)} className="grid gap-0.5 px-4 py-2.5 -outline-offset-2! hover:bg-muted">
                  <span className="font-medium">{n.title}</span>
                  <span className="text-[0.8125rem] text-muted-foreground wrap-anywhere">{n.text}</span>
                  <span className="text-xs text-muted-foreground"><Ago iso={n.at} /></span>
                </Link>
              </li>
            ))}
          </ul>
        ) : <p className="border-t px-4 py-3 text-muted-foreground">Nothing needs attention. Failed runs, flagged agents and plans waiting for approval show up here.</p>}
      </PopoverContent>
    </Popover>
  );
}
