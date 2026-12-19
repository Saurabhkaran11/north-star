/** The published rubric, as northstar/scoring.py applies it. Display only: scores come from the server. */
import { plural, seconds } from "@/lib/format";
import type { PartKey, Scorecard } from "@/types/api";

export interface Part {
  key: PartKey;
  label: string;
  weight: number;
  source: "measured" | "judged";
  help: string;
}
export const PARTS: Part[] = [
  { key: "answers", label: "Answers at all", weight: 30, source: "measured", help: "The share of test messages that got a reply in time." },
  { key: "speed", label: "Speed", weight: 15, source: "measured", help: "Full marks at a median reply of 5 seconds or less, none at 60." },
  { key: "quality", label: "Quality", weight: 40, source: "judged", help: "A language model answers four yes-or-no questions about each reply." },
  { key: "consistency", label: "Consistency", weight: 15, source: "measured", help: "Repeat replies come back in the same format, at a similar length. When a model also compared their meaning, that decides 60% of these marks." },
];

export type Tone = "ok" | "warn" | "bad" | "measured" | "judged" | "neutral";
export interface Verdict {
  key: "pass" | "mixed" | "fail" | "ungraded" | "untested";
  label: string;
  tone: Tone;
}
export const VERDICTS: Verdict[] = [
  { key: "pass", label: "Worked as claimed", tone: "ok" },
  { key: "mixed", label: "Answered, with problems", tone: "warn" },
  { key: "fail", label: "Did not deliver", tone: "bad" },
  { key: "ungraded", label: "Quality not graded", tone: "warn" },
  { key: "untested", label: "Not tested", tone: "neutral" },
];
const byKey = (key: Verdict["key"]) => VERDICTS.find((v) => v.key === key)!;

/** The server's own cut-offs: 70 and 40. An ungraded card is out of 60, so it gets no verdict. */
export function verdictOf(card: Pick<Scorecard, "total" | "graded"> | null | undefined): Verdict {
  if (!card) return byKey("untested");
  if (!card.graded) return byKey("ungraded");
  return byKey(card.total >= 70 ? "pass" : card.total >= 40 ? "mixed" : "fail");
}
export const outOf = (card: Pick<Scorecard, "graded">) => (card.graded ? 100 : 60);

export type ChangeVerdict = "Better" | "Worse" | "Same";
export interface PartChange {
  key: PartKey;
  label: string;
  /** After minus before, in points. */
  delta: number;
  verdict: ChangeVerdict;
}

/**
 * Part by part, what moved from `before` to `after`. Under half a point is Same.
 * A judged part is left out unless both cards were graded, because an ungraded quality is not a score.
 */
export function changes(before: Scorecard, after: Scorecard): PartChange[] {
  const bothGraded = before.graded && after.graded;
  return PARTS.filter((p) => p.source === "measured" || bothGraded).map((p) => {
    const delta = after.parts[p.key] - before.parts[p.key];
    const verdict: ChangeVerdict = Math.abs(delta) < 0.5 ? "Same" : delta > 0 ? "Better" : "Worse";
    return { key: p.key, label: p.label, delta, verdict };
  });
}

export interface PointsLost {
  key: PartKey;
  label: string;
  /** Points under full weight, in points. */
  lost: number;
  reason: string;
}

/** Where the points went: each part under full weight, with a short reason, worded as the old results page did. */
export function pointsLost(card: Scorecard): PointsLost[] {
  const missed = card.runs - card.replies;
  const reason: Record<PartKey, string> = {
    answers: missed === card.runs ? "No test message got a reply within the time limit." : `${missed} of ${plural(card.runs, "message")} got no reply within the time limit.`,
    speed: card.replies ? `The median reply took ${seconds(card.median_latency_s)}. Full marks need 5 seconds or less.` : "There was no reply to time.",
    quality: !card.replies ? "There was no reply to judge."
      : card.parts.quality < 0.5 ? "The grader found that the reply does not do the task it was sent, so nothing else about its quality counts."
      : "At least one quality check failed: doing the task, matching the claim, having real content, or being free of errors.",
    consistency: card.replies < 2 ? "Comparing replies needs at least two to the same message."
      : card.parts.consistency < 0.5 ? "There were no two replies to the same message to compare."
      : `Repeat replies differed in ${card.semantic_checked ? "format, length or meaning" : "format or length"}.`,
  };
  return PARTS.filter((p) => p.source === "measured" || card.graded).flatMap((p) => {
    const lost = p.weight - card.parts[p.key];
    return lost >= 0.5 ? [{ key: p.key, label: p.label, lost, reason: reason[p.key] }] : [];
  });
}
