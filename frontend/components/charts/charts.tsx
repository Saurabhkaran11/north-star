"use client";

import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { num } from "@/lib/format";

const AXIS = { stroke: "var(--border)", tick: { fill: "var(--muted-foreground)", fontSize: 12 }, tickLine: false } as const;
const TOOLTIP = {
  contentStyle: { background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 6, color: "var(--popover-foreground)", fontSize: 13 },
  itemStyle: { color: "var(--popover-foreground)" },
} as const;

/** Every chart has the same numbers in a table, for anyone who cannot use the picture. */
function Frame({ label, headers, rows, children }: { label: string; headers: string[]; rows: (string | number)[][]; children: React.ReactNode }) {
  return (
    <figure aria-label={label}>
      <div aria-hidden className="h-52">{children}</div>
      <details className="mt-2 text-[0.8125rem]">
        <summary className="w-fit cursor-pointer text-muted-foreground hover:text-foreground">Show as a table</summary>
        <table className="mt-2 w-full text-left tabular-nums">
          <caption className="sr-only">{label}</caption>
          <thead><tr className="border-b">{headers.map((h) => <th key={h} scope="col" className="py-1 pr-3 font-medium">{h}</th>)}</tr></thead>
          <tbody>{rows.map((row, i) => <tr key={i} className="border-b last:border-0">{row.map((c, n) => <td key={n} className="py-1 pr-3">{c}</td>)}</tr>)}</tbody>
        </table>
      </details>
    </figure>
  );
}

export interface TrendPoint { x: string; y: number }
export function TrendChart({ label, points, unit = "", max, colour = "var(--measured)" }: { label: string; points: TrendPoint[]; unit?: string; max?: number; colour?: string }) {
  if (!points.length) return <p className="text-muted-foreground">No data in this period.</p>;
  if (points.length === 1) {
    return <p className="text-muted-foreground"><b className="text-2xl font-semibold text-foreground tabular-nums">{num(points[0].y, 1)}{unit}</b> on {points[0].x}. A trend line appears once there are two points.</p>;
  }
  // Two tests on one day share a label, so the position is the key.
  const data = points.map((p, i) => ({ ...p, i }));
  return (
    <Frame label={label} headers={["When", "Value"]} rows={points.map((p) => [p.x, `${num(p.y, 1)}${unit}`])}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: -12 }} accessibilityLayer={false}>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis dataKey="i" tickFormatter={(i: number) => points[i]?.x ?? ""} minTickGap={32} {...AXIS} />
          <YAxis domain={[0, max ?? "auto"]} axisLine={false} width={48} {...AXIS} />
          <Tooltip {...TOOLTIP} labelFormatter={(i) => points[Number(i)]?.x ?? ""} formatter={(value) => [`${num(Number(value), 1)}${unit}`, "Value"]} />
          <Line dataKey="y" stroke={colour} strokeWidth={2} dot={{ r: 4, fill: colour, stroke: "var(--card)", strokeWidth: 2 }} activeDot={{ r: 5 }} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </Frame>
  );
}

export interface OutcomeDay { day: string; succeeded: number; failed: number; other: number }
const SERIES = [
  { key: "succeeded", label: "Succeeded", colour: "var(--ok)" },
  { key: "failed", label: "Failed", colour: "var(--bad)" },
  { key: "other", label: "Open or stopped", colour: "var(--input)" },
] as const;
export function OutcomeChart({ label, days }: { label: string; days: OutcomeDay[] }) {
  if (!days.length) return <p className="text-muted-foreground">No executions in this period.</p>;
  return (
    <>
      <ul aria-hidden className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-[0.8125rem] text-muted-foreground">
        {SERIES.map((s) => <li key={s.key} className="flex items-center gap-1.5"><i className="size-2.5 rounded-xs" style={{ background: s.colour }} />{s.label}</li>)}
      </ul>
      <Frame label={label} headers={["Day", ...SERIES.map((s) => s.label)]} rows={days.map((d) => [d.day, d.succeeded, d.failed, d.other])}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={days} margin={{ top: 8, right: 12, bottom: 0, left: -12 }} accessibilityLayer={false}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="day" minTickGap={24} {...AXIS} />
            <YAxis allowDecimals={false} axisLine={false} width={48} {...AXIS} />
            <Tooltip {...TOOLTIP} cursor={{ fill: "var(--muted)" }} />
            {SERIES.map((s) => <Bar key={s.key} dataKey={s.key} name={s.label} stackId="outcome" fill={s.colour} stroke="var(--card)" strokeWidth={1} maxBarSize={40} isAnimationActive={false} />)}
          </BarChart>
        </ResponsiveContainer>
      </Frame>
    </>
  );
}

/** Magnitudes by name. The number is printed, so no axis is needed. */
export function BarList({ rows, unit = "" }: { rows: { label: string; value: number }[]; unit?: string }) {
  const top = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="grid gap-2.5">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
          <span className="wrap-anywhere">{r.label}</span>
          <span className="tabular-nums">{num(r.value)}{unit}</span>
          <span aria-hidden className="col-span-2 h-1.5 rounded-full bg-track"><i className="block h-full rounded-full bg-measured" style={{ width: `${(100 * r.value) / top}%` }} /></span>
        </li>
      ))}
    </ul>
  );
}
