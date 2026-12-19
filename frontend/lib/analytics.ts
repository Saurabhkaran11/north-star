import type { OutcomeDay } from "@/components/charts/charts";
import type { ExecutionSummary } from "@/types/api";
import { byDay } from "./period";

export const outcomesByDay = (runs: ExecutionSummary[]): OutcomeDay[] =>
  byDay(runs).map(({ day, items }) => {
    const succeeded = items.filter((x) => x.state === "succeeded").length;
    const failed = items.filter((x) => x.state === "failed").length;
    return { day, succeeded, failed, other: items.length - succeeded - failed };
  });
