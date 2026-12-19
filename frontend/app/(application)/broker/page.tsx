import type { Metadata } from "next";
import { BrokerPage } from "@/features/broker/broker-page";
import { pickTab } from "@/lib/tabs";

export const metadata: Metadata = { title: "Broker" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { tab } = await searchParams;
  return <BrokerPage tab={pickTab(tab, ["receipts", "executions"])} />;
}
