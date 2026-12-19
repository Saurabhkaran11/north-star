import type { Metadata } from "next";
import { ComparePage } from "@/features/agents/compare-page";

export const metadata: Metadata = { title: "Compare agents" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { agents } = await searchParams;
  return <ComparePage addresses={typeof agents === "string" ? agents.split(",").filter(Boolean) : []} />;
}
