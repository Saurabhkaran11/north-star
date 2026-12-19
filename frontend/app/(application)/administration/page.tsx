import type { Metadata } from "next";
import { AdministrationPage } from "@/features/administration/administration-page";
import { pickTab } from "@/lib/tabs";

export const metadata: Metadata = { title: "Administration" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { tab } = await searchParams;
  return <AdministrationPage tab={pickTab(tab, ["registry", "executions", "ledger", "access", "audit", "settings"])} />;
}
