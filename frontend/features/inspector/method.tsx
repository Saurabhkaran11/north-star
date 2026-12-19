import { cn } from "cn";
import { Panel } from "@/components/shared/panel";
import { Status } from "@/components/shared/status";
import { PARTS } from "@/lib/scoring";

export function Method() {
  return (
    <>
      <Panel title="How the 100 points are split" description="Three parts are measured by code. Quality is judged by a language model, and counts only when the reply does the task.">
        <div aria-hidden className="mb-5 flex h-8 gap-0.5">{PARTS.map((p) => <span key={p.key} style={{ flex: p.weight }} className={cn("grid place-items-center rounded-xs font-semibold", p.source === "judged" ? "border border-judged bg-judged-soft text-judged-text" : "bg-measured text-card")}>{p.weight}</span>)}</div>
        <dl className="grid gap-5 sm:grid-cols-2">
          {PARTS.map((p) => <div key={p.key} className="grid content-start gap-1"><dt className="flex flex-wrap items-center gap-2 font-semibold">{p.label}, {p.weight} points <Status tone={p.source}>{p.source === "judged" ? "Judged by AI" : "Measured"}</Status></dt><dd className="max-w-prose text-muted-foreground">{p.help}{p.key === "quality" ? " Does the task asked (16). Delivers what the listing claims (12). Has real content, not filler (6). No error message (6)." : ""}</dd></div>)}
        </dl>
      </Panel>
      <Panel title="Verdicts">
        <ul className="grid gap-2">
          <li className="flex flex-wrap gap-3"><span className="w-20 tabular-nums">70 to 100</span><Status tone="ok">Worked as claimed</Status></li>
          <li className="flex flex-wrap gap-3"><span className="w-20 tabular-nums">40 to 69</span><Status tone="warn">Answered, with problems</Status></li>
          <li className="flex flex-wrap gap-3"><span className="w-20 tabular-nums">0 to 39</span><Status tone="bad">Did not deliver</Status></li>
        </ul>
        <div className="mt-4 grid max-w-prose gap-2 text-muted-foreground">
          <p>An agent whose reply does not deliver what its listing claims is held at 69, however fast and tidy the reply was.</p>
          <p>If the grader could not run, the score is out of 60 and marked “Quality not graded” instead of showing a zero.</p>
        </div>
      </Panel>
    </>
  );
}
