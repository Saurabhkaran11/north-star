import { expect, test } from "vitest";
import { matches, type AgentRecord } from "@/lib/agents";
import { seconds } from "@/lib/format";
import { factLines, parseReview } from "@/lib/listing";
import { newAddress } from "@/lib/old-links";
import { byDay } from "@/lib/period";

const reply = (claim: string) => `**Title:** Namer\n\n**Each claim:**\n- ${claim}`;

test("a claim is judged by its finding, not by the words the seller used", () => {
  const [c] = parseReview(reply("Never failed a customer: verified by test (passed 3 of 3)"))!.claims;
  expect(c).toMatchObject({ claim: "Never failed a customer", label: "Supported by test" });
  const [d] = parseReview(reply("Speed: replies in 2 seconds: not supported by test"))!.claims;
  expect(d).toMatchObject({ claim: "Speed: replies in 2 seconds", label: "Not supported" });
  expect(parseReview(reply("Fast: cannot be tested as written (too vague)"))!.claims[0].label).toBe("Cannot be tested");
});

test("copying a rewrite keeps the address and price of the draft", () => {
  expect(factLines("SuperNamer, the best!\nAddress: agent1qabc\n price: 10 credits")).toEqual(["Address: agent1qabc", "price: 10 credits"]);
});

test("search needs every word, in any order", () => {
  const agent = { name: "Flyer Writer", creator: "Omar", capability: "writes flyers", address: "agent1q" } as AgentRecord;
  expect(matches(agent, "omar flyer")).toBe(true);
  expect(matches(agent, "omar namer")).toBe(false);
});

test("the same date a year apart is two days, and long work reads in minutes", () => {
  expect(byDay([{ created_at: "2025-12-18T12:00:00Z" }, { created_at: "2026-12-18T12:00:00Z" }])).toHaveLength(2);
  expect([seconds(0.05), seconds(12), seconds(612), seconds(7200)]).toEqual(["under 0.1s", "12.0s", "10 min 12s", "2.0 hours"]);
});

test("links from the earlier interface lead to the new pages", () => {
  expect(newAddress("/app", "#/broker/job/x_1")).toBe("/broker/jobs/x_1");
  expect(newAddress("/app", "#/inspector?address=agent1q")).toBe("/inspector?address=agent1q");
  expect(newAddress("/app", "#/admin/audit")).toBe("/administration?tab=audit");
  expect(newAddress("/", "#/agents/agent1q")).toBe("/agents/agent1q");
  expect(newAddress("/app", "")).toBe("/overview");
  expect(newAddress("/", "#method")).toBeNull();
});
