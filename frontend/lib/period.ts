import { day } from "./format";

export const PERIODS = [
  { key: "24h", label: "24 hours", ms: 864e5 },
  { key: "7d", label: "7 days", ms: 6048e5 },
  { key: "30d", label: "30 days", ms: 2592e6 },
  { key: "all", label: "All time", ms: Infinity },
] as const;
export type PeriodKey = (typeof PERIODS)[number]["key"];

export const within = (iso: string, period: PeriodKey, now: number) =>
  now - new Date(iso).getTime() <= PERIODS.find((p) => p.key === period)!.ms;

/** Rows grouped by local calendar day, oldest first. */
export function byDay<T extends { created_at: string }>(rows: T[]): { day: string; items: T[] }[] {
  const groups = new Map<string, { day: string; items: T[] }>();
  for (const row of [...rows].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    const key = new Date(row.created_at).toDateString(); // with the year; the label leaves it out
    const group = groups.get(key) ?? { day: day(row.created_at), items: [] };
    group.items.push(row);
    groups.set(key, group);
  }
  return [...groups.values()];
}
