import { cn } from "cn";
import { CircleAlert, CircleCheck, CircleDashed, CircleX, type LucideIcon, Ruler, Sparkles } from "lucide-react";
import { STATES } from "@/lib/executions";
import { type Tone, type Verdict } from "@/lib/scoring";
import type { ExecutionState } from "@/types/api";

const TONES: Record<Tone, { className: string; icon: LucideIcon }> = {
  ok: { className: "bg-ok-soft text-ok-text", icon: CircleCheck },
  warn: { className: "bg-warn-soft text-warn-text", icon: CircleAlert },
  bad: { className: "bg-bad-soft text-bad-text", icon: CircleX },
  measured: { className: "bg-measured-soft text-measured-text", icon: Ruler },
  judged: { className: "bg-judged-soft text-judged-text", icon: Sparkles },
  neutral: { className: "bg-secondary text-secondary-foreground", icon: CircleDashed },
};

/** Colour never stands alone: every status has an icon and words. */
export function Status({ tone, children, className }: { tone: Tone; children: React.ReactNode; className?: string }) {
  const { className: colours, icon: Icon } = TONES[tone];
  return (
    <span className={cn("inline-flex w-fit items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium", colours, className)}>
      <Icon aria-hidden className="size-3 shrink-0" />
      {children}
    </span>
  );
}
export const StateStatus = ({ state }: { state: ExecutionState }) => <Status tone={STATES[state].tone}>{STATES[state].label}</Status>;
export const VerdictStatus = ({ verdict }: { verdict: Verdict }) => <Status tone={verdict.tone}>{verdict.label}</Status>;
