import { beforeEach, expect, test } from "vitest";
import { finished } from "@/lib/finished";
import type { ExecutionView } from "@/types/api";

const view = (id: string, state = "succeeded") => ({ execution: { id, state } }) as ExecutionView;
beforeEach(() => finished.clear());

test("keeps finished work only, newest first, and forgets on sign-out", () => {
  finished.keep(view("x_live", "running"));
  finished.keep(view("x_plan", "awaiting_approval"));
  for (let i = 0; i < 12; i++) finished.keep(view(`x_${i}`));
  expect(finished.get("x_live")).toBeUndefined();
  expect(finished.get("x_plan")).toBeUndefined();
  expect(finished.get("x_11")?.execution.id).toBe("x_11");
  expect(finished.get("x_0")).toBeUndefined();
  finished.clear();
  expect(finished.get("x_11")).toBeUndefined();
});
