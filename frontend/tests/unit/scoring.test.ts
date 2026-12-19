import { expect, test } from "vitest";
import { changes, pointsLost } from "@/lib/scoring";
import type { PartKey, Scorecard } from "@/types/api";

const card = (over: Partial<Omit<Scorecard, "parts">> & { parts?: Partial<Record<PartKey, number>> } = {}): Scorecard => {
  const { parts, ...rest } = over;
  return {
    address: "agent-1", claim: "Answers quickly", test_prompt: "Hello", runs: 2, replies: 2, median_latency_s: 2,
    total: 100, graded: true, reason: "", notes: [], created_at: "2026-01-02T00:00:00Z", semantic_checked: true,
    ...rest,
    parts: { answers: 30, speed: 15, quality: 40, consistency: 15, ...parts },
  } as Scorecard;
};

test("changes marks each measured part Better, Worse or Same", () => {
  const before = card({ parts: { answers: 30, speed: 10, consistency: 15 } });
  const after = card({ parts: { answers: 15, speed: 10.3, consistency: 15 } });
  const out = changes(before, after);
  expect(out.find((c) => c.key === "answers")).toEqual({ key: "answers", label: "Answers at all", delta: -15, verdict: "Worse" });
  expect(out.find((c) => c.key === "speed")?.verdict).toBe("Same");
  expect(out.find((c) => c.key === "consistency")?.verdict).toBe("Same");
  expect(out.find((c) => c.key === "quality")?.verdict).toBe("Same");
});

test("changes calls a rise Better", () => {
  const out = changes(card({ parts: { speed: 5 } }), card({ parts: { speed: 14 } }));
  expect(out.find((c) => c.key === "speed")).toMatchObject({ delta: 9, verdict: "Better" });
});

test("changes leaves out the judged part when either card is ungraded", () => {
  const graded = card({ parts: { quality: 40 } });
  const ungraded = card({ graded: false, parts: { quality: 0 } });
  const out = changes(graded, ungraded);
  expect(out.map((c) => c.key)).toEqual(["answers", "speed", "consistency"]);
  expect(changes(ungraded, ungraded).map((c) => c.key)).not.toContain("quality");
});

test("pointsLost lists only parts under full weight, with a reason", () => {
  const lost = pointsLost(card({ replies: 1, median_latency_s: 30, parts: { answers: 15, speed: 0, consistency: 15 } }));
  expect(lost.map((l) => [l.key, l.lost])).toEqual([["answers", 15], ["speed", 15]]);
  expect(lost[0].reason).toBe("1 of 2 messages got no reply within the time limit.");
  expect(lost[1].reason).toBe("The median reply took 30.0s. Full marks need 5 seconds or less.");
});

test("pointsLost is empty for a full score", () => {
  expect(pointsLost(card())).toEqual([]);
});

test("pointsLost skips quality on an ungraded card", () => {
  const lost = pointsLost(card({ graded: false, parts: { quality: 0 } }));
  expect(lost.map((l) => l.key)).not.toContain("quality");
  expect(lost).toEqual([]);
});
