import { cn } from "cn";
import { describeEvent } from "@/lib/executions";
import { clock } from "@/lib/format";
import type { ExecutionEvent } from "@/types/api";

const DOT = { ok: "bg-ok", bad: "bg-bad", warn: "bg-warn", measured: "bg-measured", judged: "bg-judged", neutral: "bg-input" };

export function Timeline({ events }: { events: ExecutionEvent[] }) {
  if (!events.length) return <p className="text-muted-foreground">No steps recorded yet.</p>;
  return (
    <ol className="grid">
      {events.map((event, i) => {
        const { text, tone } = describeEvent(event);
        return (
          <li key={i} className="relative grid grid-cols-[0.75rem_1fr_auto] gap-x-3 pb-3 last:pb-0">
            {i < events.length - 1 ? <span aria-hidden className="absolute top-3 bottom-0 left-[0.34rem] w-px -translate-y-px bg-border" /> : null}
            <span aria-hidden className={cn("relative mt-1.5 size-2.5 justify-self-center rounded-full", DOT[tone])} />
            <span className="min-w-0 wrap-anywhere">{text}</span>
            <time dateTime={event.at} className="text-[0.8125rem] text-muted-foreground tabular-nums">{clock(event.at)}</time>
          </li>
        );
      })}
    </ol>
  );
}
