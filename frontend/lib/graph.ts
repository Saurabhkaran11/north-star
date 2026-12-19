/** Lays a Broker job out in columns: the request, each round of hired agents, then the result. */
import type { JobPart } from "./executions";
import type { Tone } from "./scoring";

export type Slot = { id: string; kind: "request" | "result" } | { id: string; kind: "part"; part: JobPart } | { id: string; kind: "wire"; tone: Tone };
export interface Edge { from: number; to: number; tone: Tone }
export interface GraphLayout { columns: Slot[][]; /** edges[i] joins column i to column i + 1, by row. */ edges: Edge[][] }

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function layoutJob(parts: JobPart[]): GraphLayout {
  const sources = parts.map((p) => [...(p.depends_on ?? []), ...(p.replaces ? [p.replaces] : [])]
    .map((name) => parts.findIndex((q) => same(q.name, name))).filter((i) => i >= 0 && parts[i] !== p));
  const depths = new Map<number, number>();
  const depth = (i: number, trail: number[] = []): number => {
    const known = depths.get(i);
    if (known) return known;
    if (trail.includes(i)) return 1; // the server breaks cycles; never loop if one slips through
    const value = 1 + Math.max(0, ...sources[i].map((s) => depth(s, [...trail, i])));
    depths.set(i, value);
    return value;
  };
  const end = 1 + Math.max(0, ...parts.map((_, i) => depth(i)));
  const columns: Slot[][] = Array.from({ length: end + 1 }, () => []);
  columns[0].push({ id: "request", kind: "request" });
  parts.forEach((part, i) => columns[depth(i)].push({ id: `part-${i}`, kind: "part", part }));
  columns[end].push({ id: "result", kind: "result" });

  const edges: Edge[][] = Array.from({ length: end }, () => []);
  const row = (column: number, id: string) => columns[column].findIndex((s) => s.id === id);
  function connect(from: string, fromColumn: number, to: string, toColumn: number, tone: Tone) {
    let at = from;
    for (let c = fromColumn; c < toColumn; c++) {
      const next = c + 1 === toColumn ? to : `wire-${from}-${c + 1}`;
      if (row(c + 1, next) < 0) columns[c + 1].push({ id: next, kind: "wire", tone }); // passes through this column
      const edge = { from: row(c, at), to: row(c + 1, next), tone };
      if (!edges[c].some((e) => e.from === edge.from && e.to === edge.to)) edges[c].push(edge);
      at = next;
    }
  }
  parts.forEach((part, i) => {
    if (!sources[i].length) connect("request", 0, `part-${i}`, depth(i), "neutral");
    for (const s of sources[i]) connect(`part-${s}`, depth(s), `part-${i}`, depth(i), parts[s].tone);
    if (!sources.some((list) => list.includes(i))) connect(`part-${i}`, depth(i), "result", end, part.tone);
  });
  return { columns, edges };
}
