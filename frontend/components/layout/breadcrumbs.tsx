"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAgents } from "@/hooks/use-north-star";
import { shortAddress } from "@/lib/format";
import { NAV_GROUPS } from "./nav";

export function Breadcrumbs() {
  const [section, ...rest] = usePathname().split("/").filter(Boolean).map(decodeURIComponent);
  const agents = useAgents();
  const root = NAV_GROUPS.flatMap((g) => g.items).find((i) => i.href === `/${section}`);
  if (!root) return null;
  let leaf: string | undefined;
  if (section === "agents" && rest[0]) leaf = rest[0] === "compare" ? "Compare" : (agents.find((a) => a.address === rest[0])?.name ?? shortAddress(rest[0]));
  if (section === "broker" && rest[0] === "jobs") leaf = "Job";
  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
        <li className="max-sm:hidden"><Link href="/overview" className="rounded-sm hover:text-foreground">North Star</Link></li>
        <li aria-hidden className="max-sm:hidden"><ChevronRight className="size-3.5" /></li>
        <li className={leaf ? "shrink-0" : "truncate font-medium text-foreground"}>
          {leaf ? <Link href={root.href} className="rounded-sm hover:text-foreground">{root.label}</Link> : <span aria-current="page">{root.label}</span>}
        </li>
        {leaf ? <><li aria-hidden><ChevronRight className="size-3.5" /></li><li className="truncate font-medium text-foreground"><span aria-current="page">{leaf}</span></li></> : null}
      </ol>
    </nav>
  );
}
