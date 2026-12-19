import type { Metadata } from "next";
import { InspectorPage } from "@/features/inspector/inspector-page";
import { pickTab } from "@/lib/tabs";

export const metadata: Metadata = { title: "Inspector" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { tab, address } = await searchParams;
  return <InspectorPage tab={pickTab(tab, ["history", "compare", "suites", "method"])} address={typeof address === "string" ? address : undefined} />;
}
