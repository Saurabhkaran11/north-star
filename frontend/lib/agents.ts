import type { RegistryEntry, Scorecard, Snapshot } from "@/types/api";
import { shortAddress } from "./format";
import { type Verdict, verdictOf } from "./scoring";

export interface AgentRecord extends Partial<RegistryEntry> {
  address: string;
  name: string;
  /** In the Broker's registry, so it can be hired. */
  listed: boolean;
  card: Scorecard | null;
  verdict: Verdict;
  /** What it says it does: its listing, or the claim it was tested on. */
  purpose: string;
  categories: string[];
}

/** The registry has no category field. These are read from each listing's own words and labelled so. */
const CATEGORIES: [string, RegExp][] = [
  ["Writing", /\b(writ\w*|text|copy|blog|flyer|article|email|caption|summar\w*|rewrit\w*)\b/i],
  ["Naming and brand", /\b(nam(?:e|es|ing|er)|brand\w*|logo|slogan)\b/i],
  ["Planning", /\b(plan\w*|schedul\w*|itinerary|roadmap|agenda)\b/i],
  ["Research and data", /\b(research\w*|data|analy\w*|search\w*|report\w*|price\w*|compar\w*)\b/i],
  ["Code", /\b(code|coding|program\w*|debug\w*|api|script\w*|software)\b/i],
  ["Design and media", /\b(design\w*|image\w*|photo\w*|video\w*|illustrat\w*|audio)\b/i],
  ["Language", /\b(translat\w*|language\w*|grammar)\b/i],
];
export function categoriesOf(text: string): string[] {
  const found = CATEGORIES.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
  return found.length ? found : ["Other"];
}

/** The registry and the scorecards, joined by address. */
export function joinAgents(data: Snapshot): AgentRecord[] {
  const listings = new Map(data.registry.map((r) => [r.address, r]));
  const addresses = new Set([...listings.keys(), ...Object.keys(data.scorecards)]);
  return [...addresses].map((address) => {
    const listing = listings.get(address);
    const card = data.scorecards[address] ?? null;
    const purpose = listing?.capability || card?.claim || "";
    return {
      ...listing,
      address,
      name: listing?.name ?? data.names[address] ?? shortAddress(address),
      listed: Boolean(listing),
      card,
      verdict: verdictOf(card),
      purpose,
      categories: categoriesOf(purpose),
    };
  });
}

const TOOL_NAMES: Record<string, string> = {
  "northstar-inspector": "Inspector",
  "northstar-listing-doctor": "Listing Doctor",
  "northstar-broker": "Broker",
  web: "Web app",
};
export const toolName = (agent: string) => TOOL_NAMES[agent] ?? agent;
export const isBroker = (agent: string) => agent === "northstar-broker";
export const agentHref = (address: string) => `/agents/${encodeURIComponent(address)}`;
export const jobHref = (id: string) => `/broker/jobs/${encodeURIComponent(id)}`;
export const testHref = (address: string) => `/inspector?address=${encodeURIComponent(address)}`;
/** Every word of the query, in any order and in any of these fields. */
export const matches = (a: AgentRecord, query: string) => {
  const text = [a.name, a.creator, a.capability, a.card?.claim, a.address].join(" ").toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((word) => text.includes(word));
};
