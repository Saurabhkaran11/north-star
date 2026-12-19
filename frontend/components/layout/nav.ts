import { Blocks, Bot, ChartNoAxesCombined, CodeXml, LayoutDashboard, type LucideIcon, ScanSearch, ShieldCheck, Stethoscope, Store, Waypoints } from "lucide-react";
import type { Permission } from "@/types/api";

export interface NavItem { href: string; label: string; icon: LucideIcon; needs?: Permission }
export const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  { label: "Discover", items: [
    { href: "/overview", label: "Overview", icon: LayoutDashboard },
    { href: "/marketplace", label: "Marketplace", icon: Store },
    { href: "/agents", label: "Agents", icon: Bot },
  ] },
  { label: "Work", items: [
    { href: "/inspector", label: "Inspector", icon: ScanSearch },
    { href: "/listing-doctor", label: "Listing Doctor", icon: Stethoscope },
    { href: "/broker", label: "Broker", icon: Waypoints },
  ] },
  { label: "Operate", items: [
    { href: "/analytics", label: "Analytics", icon: ChartNoAxesCombined },
    { href: "/developers", label: "Developers", icon: CodeXml },
    { href: "/administration", label: "Administration", icon: ShieldCheck, needs: "audit:read" },
  ] },
];
export const SECTIONS: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/agents/compare", label: "Compare agents", icon: Blocks },
  { href: "/inspector?tab=history", label: "Evaluation history", icon: ScanSearch },
  { href: "/inspector?tab=method", label: "Scoring method", icon: ScanSearch },
  { href: "/broker?tab=receipts", label: "Receipts", icon: Waypoints },
  { href: "/broker?tab=executions", label: "Executions", icon: Waypoints },
  { href: "/documentation", label: "Documentation", icon: CodeXml },
];
