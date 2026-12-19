"use client";

import { Bot, Play, Search, Waypoints } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useAgents, useSnapshot } from "@/hooks/use-north-star";
import { agentHref, jobHref } from "@/lib/agents";
import { shorten, when } from "@/lib/format";
import { NAV_GROUPS, SECTIONS } from "./nav";

const ACTIONS = [
  { href: "/inspector", label: "Test an agent" },
  { href: "/listing-doctor", label: "Rewrite a listing" },
  { href: "/broker", label: "Hire agents for a job" },
];

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const { data } = useSnapshot();
  const agents = useAgents();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((was) => !was);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const go = (href: string) => {
    setOpen(false);
    router.push(href);
  };
  const allowed = NAV_GROUPS.flatMap((g) => g.items).filter((p) => !p.needs || data?.permissions.includes(p.needs));
  const pages = [...allowed, ...SECTIONS];

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)} className="justify-start text-muted-foreground max-sm:size-8 max-sm:justify-center sm:w-56">
        <Search aria-hidden />
        <span className="max-sm:sr-only">Search</span>
        <kbd suppressHydrationWarning aria-hidden className="ml-auto font-sans text-xs max-sm:hidden">{typeof navigator !== "undefined" && !/Mac|iPhone|iPad/.test(navigator.userAgent) ? "Ctrl K" : "⌘K"}</kbd>
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent showCloseButton={false} className="top-24 translate-y-0 p-0 sm:max-w-xl">
          <DialogTitle className="sr-only">Search North Star</DialogTitle>
          <DialogDescription className="sr-only">Find agents, jobs and pages. Use the arrow keys and Enter.</DialogDescription>
          <Command>
            <CommandInput placeholder="Search agents, jobs and pages" aria-label="Search agents, jobs and pages" />
            <CommandList className="max-h-96">
              <CommandEmpty>Nothing matches.</CommandEmpty>
              <CommandGroup heading="Actions">
                {ACTIONS.map((a) => <CommandItem key={a.label} value={`action ${a.label}`} onSelect={() => go(a.href)}><Play aria-hidden />{a.label}</CommandItem>)}
              </CommandGroup>
              <CommandGroup heading="Pages">
                {pages.map(({ href, label, icon: Icon }) => <CommandItem key={href} value={`page ${label}`} onSelect={() => go(href)}><Icon aria-hidden />{label}</CommandItem>)}
              </CommandGroup>
              {agents.length ? (
                <CommandGroup heading="Agents">
                  {agents.map((a) => (
                    <CommandItem key={a.address} value={`agent ${a.name} ${a.address}`} keywords={[a.creator ?? "", a.purpose]} onSelect={() => go(agentHref(a.address))}>
                      <Bot aria-hidden />{a.name}<span className="text-muted-foreground">{a.card ? `scored ${Math.round(a.card.total)}` : "not tested"}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              ) : null}
              {data?.jobs.length ? (
                <CommandGroup heading="Jobs">
                  {data.jobs.toReversed().slice(0, 30).map((j, i) => (
                    <CommandItem key={j.execution_id ?? i} value={`job ${j.need} ${j.execution_id ?? i}`} onSelect={() => go(j.execution_id ? jobHref(j.execution_id) : "/broker?tab=receipts")}>
                      <Waypoints aria-hidden /><span className="min-w-0 truncate">{shorten(j.need, 70)}</span><span className="shrink-0 text-muted-foreground">{when(j.created_at)}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              ) : null}
            </CommandList>
          </Command>
        </DialogContent>
      </Dialog>
    </>
  );
}
