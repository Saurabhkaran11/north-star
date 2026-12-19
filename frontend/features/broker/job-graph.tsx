import { cn } from "cn";
import { Fragment } from "react";
import { Status } from "@/components/shared/status";
import type { JobPart } from "@/lib/executions";
import { credits } from "@/lib/format";
import { type Edge, layoutJob } from "@/lib/graph";
import type { Tone } from "@/lib/scoring";

const STROKE: Record<Tone, string> = { ok: "var(--ok)", bad: "var(--bad)", warn: "var(--warn)", measured: "var(--measured)", judged: "var(--judged)", neutral: "var(--input)" };
const centre = (row: number, rows: number) => ((row + 0.5) / rows) * 100;

/** A job drawn from its recorded plan. Every row in a column has the same height, so the lines meet the boxes. */
export function JobGraph({ request, parts, result }: { request: string; parts: JobPart[]; result: { title: string; text: string; tone: Tone } }) {
  const { columns, edges } = layoutJob(parts);
  return (
    <div role="group" aria-label="How the job is split and combined" className="flex gap-y-3 max-md:flex-col md:overflow-x-auto md:pb-1">
      {columns.map((slots, c) => (
        <Fragment key={c}>
          <div className="grid min-w-44 flex-1 auto-rows-fr gap-y-3">
            {slots.map((slot) => {
              if (slot.kind === "wire") return <div key={slot.id} aria-hidden className="flex items-center max-md:hidden"><span className="h-0.5 w-full" style={{ background: STROKE[slot.tone] }} /></div>;
              if (slot.kind === "part") return <div key={slot.id} className="flex items-center"><PartNode part={slot.part} /></div>;
              return slot.kind === "request"
                ? <div key={slot.id} className="flex items-center"><Node title="Request"><p className="text-[0.8125rem] text-muted-foreground wrap-anywhere">{request}</p></Node></div>
                : <div key={slot.id} className="flex items-center"><Node title={result.title} tone={result.tone}><p className="text-[0.8125rem] text-muted-foreground wrap-anywhere">{result.text}</p></Node></div>;
            })}
          </div>
          {c < edges.length ? <Connector edges={edges[c]} left={slots.length} right={columns[c + 1].length} /> : null}
        </Fragment>
      ))}
    </div>
  );
}

function Connector({ edges, left, right }: { edges: Edge[]; left: number; right: number }) {
  return (
    <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="w-10 shrink-0 self-stretch max-md:hidden lg:w-14">
      {edges.map((e) => {
        const y1 = centre(e.from, left), y2 = centre(e.to, right);
        return <path key={`${e.from}-${e.to}`} d={`M0 ${y1} C50 ${y1} 50 ${y2} 100 ${y2}`} fill="none" stroke={STROKE[e.tone]} strokeWidth={2} strokeDasharray={e.tone === "bad" ? "4 4" : undefined} vectorEffect="non-scaling-stroke" />;
      })}
    </svg>
  );
}

function Node({ title, tone = "neutral", children }: { title: string; tone?: Tone; children?: React.ReactNode }) {
  return (
    <div className={cn("grid w-full gap-1 rounded-lg border bg-card p-3 text-card-foreground", tone === "ok" && "border-ok", tone === "bad" && "border-dashed border-bad", tone === "measured" && "border-measured")}>
      <p className="font-semibold wrap-anywhere">{title}</p>
      {children}
    </div>
  );
}

function PartNode({ part }: { part: JobPart }) {
  return (
    <Node title={part.name} tone={part.tone}>
      {part.creator ? <p className="text-[0.8125rem] text-muted-foreground">by {part.creator}{part.price == null ? "" : `, ${credits(part.price)}`}</p> : null}
      <Status tone={part.tone}>{part.state}</Status>
      {(part.attempts ?? 1) > 1 ? <p className="text-[0.8125rem] text-muted-foreground">{part.attempts} attempts</p> : null}
      {part.replaces ? <p className="text-[0.8125rem] text-muted-foreground">Stands in for {part.replaces}</p> : null}
      {part.depends_on?.length ? <p className="text-[0.8125rem] text-muted-foreground">Uses the result of {part.depends_on.join(" and ")}</p> : null}
      {part.whyNot ? <p className="text-[0.8125rem] wrap-anywhere">{part.whyNot}</p> : null}
    </Node>
  );
}
