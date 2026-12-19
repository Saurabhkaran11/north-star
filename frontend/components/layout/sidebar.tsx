"use client";

import { cn } from "cn";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSnapshot } from "@/hooks/use-north-star";
import { usePreferences } from "@/stores/workspace";
import { Mark } from "./brand";
import { NAV_GROUPS } from "./nav";

const LINK = "flex h-9 items-center gap-2.5 rounded-md px-2.5 font-medium";

export function NavLinks({ collapsed = false, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const permissions = useSnapshot().data?.permissions;
  return (
    <nav aria-label="Main" className="grid gap-4">
      {NAV_GROUPS.map((group) => (
        <div key={group.label}>
          <p className={cn("px-2.5 pb-1 text-xs text-sidebar-foreground", collapsed && "sr-only")}>{group.label}</p>
          <ul className="grid gap-0.5">
            {group.items.filter((item) => !item.needs || permissions?.includes(item.needs)).map(({ href, label, icon: Icon }) => {
              const active = pathname === href || pathname.startsWith(`${href}/`);
              return (
                <li key={href}>
                  <Link
                    href={href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    title={collapsed ? label : undefined}
                    className={cn(LINK, "outline-sidebar-ring!", collapsed && "justify-center px-0", active ? "bg-sidebar-accent text-sidebar-accent-foreground" : "text-sidebar-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground")}
                  >
                    <Icon aria-hidden className={cn("size-4 shrink-0", active && "text-star")} />
                    <span className={cn(collapsed && "sr-only")}>{label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function Sidebar() {
  const collapsed = usePreferences((s) => s.collapsed);
  const toggle = usePreferences((s) => s.toggleCollapsed);
  const Icon = collapsed ? PanelLeftOpen : PanelLeftClose;
  return (
    <aside data-no-print className={cn("sticky top-0 flex h-dvh shrink-0 flex-col gap-5 overflow-y-auto bg-sidebar p-3 max-lg:hidden", collapsed ? "w-15" : "w-56")}>
      <Link href="/" aria-label="North Star home" className={cn(LINK, "text-[0.9375rem] font-semibold text-sidebar-accent-foreground outline-sidebar-ring!", collapsed && "justify-center px-0")}>
        <Mark />{collapsed ? null : "North Star"}
      </Link>
      <NavLinks collapsed={collapsed} />
      <button type="button" onClick={toggle} aria-label={collapsed ? "Expand navigation" : "Collapse navigation"} className={cn(LINK, "mt-auto text-sidebar-foreground outline-sidebar-ring! hover:text-sidebar-accent-foreground", collapsed && "justify-center px-0")}>
        <Icon aria-hidden className="size-4" />{collapsed ? null : "Collapse"}
      </button>
    </aside>
  );
}
