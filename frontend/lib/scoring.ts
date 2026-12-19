/** The published rubric, as northstar/scoring.py applies it. Display only: scores come from the server. */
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
