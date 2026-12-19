import type { Metadata } from "next";
import { AgentProfile } from "@/features/agents/agent-profile";

export const metadata: Metadata = { title: "Agent" };

export default async function Page({ params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  return <AgentProfile address={decodeURIComponent(address)} />;
}
