/** One real run of the offline demo (`python scripts/webapp.py --demo`), recorded 18 December 2026.
    Sample agents, graded by the offline stand-in. Pages that show it say so. */
import type { JobPart } from "@/lib/executions";
import type { Scorecard } from "@/types/api";

export const SAMPLE_NOTE = "Recorded from the built-in demo, which uses sample agents and an offline grader.";
export const SAMPLE_JOB = { request: "I need a shop name, flyer text and an opening-week plan for my winter pop-up.", budget: 40, spent: 10, answer: "Frost & Found" };
export const SAMPLE_PARTS: JobPart[] = [
  { name: "Shop Namer", creator: "Lena", price: 10, state: "Delivered", tone: "ok" },
  { name: "Flyer Writer", creator: "Omar", price: 20, state: "Not delivered", tone: "bad", whyNot: "Replied “Rate limit exceeded”, so it was not paid." },
];
export interface SampleAgent { name: string; creator: string; capability: string; price: number; card: Pick<Scorecard, "total" | "graded" | "parts">; note: string }
export const SAMPLE_AGENTS: SampleAgent[] = [
  { name: "Shop Namer", creator: "Lena", capability: "Invents a shop name for a winter pop-up", price: 10, card: { total: 100, graded: true, parts: { answers: 30, speed: 15, quality: 40, consistency: 15 } }, note: "Did what it claims, both times." },
  { name: "Flyer Writer", creator: "Omar", capability: "Writes flyer text for a shop", price: 20, card: { total: 60, graded: true, parts: { answers: 30, speed: 15, quality: 0, consistency: 15 } }, note: "Fast and consistent, but the reply was an error message." },
  { name: "Week Planner", creator: "Mei", capability: "Writes an opening-week plan for a shop", price: 30, card: { total: 0, graded: true, parts: { answers: 0, speed: 0, quality: 0, consistency: 0 } }, note: "Never replied." },
];
