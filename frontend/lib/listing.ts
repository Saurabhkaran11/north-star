/** The Listing Doctor answers in light Markdown. This reads the parts out of it (northstar/listing_doctor.py). */
import type { Tone } from "./scoring";

export interface ListingReview {
  rewritten: [string, string][];
  confidence: { level: string; why: string } | null;
  /** The Inspector has a result for this agent, so claims were checked against it. */
  tested: boolean;
  claims: { claim: string; finding: string; tone: Tone; label: string }[];
  toProve: string[];
  changes: string[];
  ranking: string[];
  checks: string[];
}

export function parseReview(reply: string): ListingReview | null {
  const fields: Record<string, string> = {};
  const lists: Record<string, string[]> = {};
  let current: string | null = null;
  let source = "";
  let confidence: ListingReview["confidence"] = null;
  for (const raw of reply.split("\n")) {
    const line = raw.trim();
    const sure = line.match(/^\*\*Confidence[^:]*:\s*([a-z]+)\.?\*\*\s*(.*)$/i);
    if (sure) {
      confidence = { level: sure[1].toLowerCase(), why: sure[2] };
      current = null;
      continue;
    }
    const head = line.match(/^\*\*([^*]+?):?\*\*:?\s*(.*)$/);
    if (head) {
      const title = head[1].replace(/:$/, "").trim();
      if (head[2] && !head[2].startsWith("(")) {
        fields[title] = head[2];
        current = null;
      } else {
        current = title;
        lists[title] = [];
        if (/^Claims/i.test(title)) source = head[2];
      }
      continue;
    }
    if (current && /^[-*]\s+/.test(line)) lists[current].push(line.replace(/^[-*]\s+/, ""));
  }
  if (!fields.Title) return null;
  const list = (start: string) => Object.entries(lists).find(([key]) => key.toLowerCase().startsWith(start))?.[1] ?? [];
  return {
    rewritten: ["Title", "One-line job", "Test prompt", "Keywords"].flatMap((k) => (fields[k] ? [[k, fields[k]] as [string, string]] : [])),
    confidence,
    tested: /Inspector (scored|tested)|Inspector's test/i.test((confidence?.why ?? "") + source),
    claims: list("each claim").map(splitClaim),
    toProve: list("claims to fix"),
    changes: list("what i changed"),
    ranking: list("to rank higher"),
    checks: list("check before"),
  };
}

/** The server writes "claim: finding (evidence)". The claim is the seller's own wording and may hold
    colons or words such as "failed", so only the finding is judged. */
function splitClaim(text: string) {
  const known = text.search(/: (verified by test|not supported by test|cannot be tested as written)( \(|$)/);
  const split = known >= 0 ? known : text.lastIndexOf(": ");
  const finding = split < 0 ? "" : text.slice(split + 2);
  // The evidence in brackets explains the finding; it must not overturn it.
  return { claim: split < 0 ? text : text.slice(0, split).trim(), finding, ...judge(split < 0 ? text : finding.split(" (")[0]) };
}

/** Lines of a draft that a rewrite never touches, so copying the new listing must not lose them. */
export const factLines = (listing: string) => listing.split("\n").filter((l) => /^\s*(address|price|handle|avatar|creator)\s*:/i.test(l)).map((l) => l.trim());

function judge(text: string): { tone: Tone; label: string } {
  if (/cannot be tested|not checked|too (vague|broad)/i.test(text)) return { tone: "neutral", label: "Cannot be tested" };
  if (/not (confirmed|supported|shown)|unsupported|contradict|failed|did not/i.test(text)) return { tone: "bad", label: "Not supported" };
  if (/confirmed|supported|verified|passed/i.test(text)) return { tone: "ok", label: "Supported by test" };
  return { tone: "warn", label: "Unverified" };
}
