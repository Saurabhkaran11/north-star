import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { finished } from "@/lib/finished";
import type { PeriodKey } from "@/lib/period";
import type { EvaluationInput, JobInput, ListingInput } from "@/lib/validations/forms";
import type { ToolKey } from "@/types/api";

/** Preferences that outlive the tab. Server data never goes in a store: TanStack Query holds it. */
interface Preferences {
  collapsed: boolean;
  noticesSeenAt: number;
  suites: (Omit<EvaluationInput, "address"> & { name: string })[];
  toggleCollapsed: () => void;
  markNoticesSeen: () => void;
  saveSuite: (suite: Preferences["suites"][number]) => void;
  deleteSuite: (name: string) => void;
}
export const usePreferences = create<Preferences>()(
  persist(
    (set) => ({
      collapsed: false,
      noticesSeenAt: 0,
      suites: [],
      toggleCollapsed: () => set((s) => ({ collapsed: !s.collapsed })),
      markNoticesSeen: () => set({ noticesSeenAt: Date.now() }),
      saveSuite: (suite) => set((s) => ({ suites: [...s.suites.filter((x) => x.name !== suite.name), suite] })),
      deleteSuite: (name) => set((s) => ({ suites: s.suites.filter((x) => x.name !== name) })),
    }),
    { name: "northstar-next-preferences", skipHydration: true },
  ),
);

export interface Run {
  id: string;
  startedAt: number;
  input: string;
}
interface Drafts {
  inspector: EvaluationInput;
  doctor: ListingInput;
  broker: JobInput;
}
/** What this tab was doing: drafts and the latest run of each tool survive a reload. */
interface TabSession {
  ready: boolean;
  period: PeriodKey;
  compare: string[];
  runs: Partial<Record<ToolKey, Run>>;
  drafts: Drafts;
  setPeriod: (period: PeriodKey) => void;
  toggleCompare: (address: string) => void;
  clearCompare: () => void;
  setRun: (tool: ToolKey, run: Run) => void;
  setDraft: <K extends keyof Drafts>(tool: K, draft: Partial<Drafts[K]>) => void;
  reset: () => void;
}
const blank = {
  compare: [],
  runs: {},
  drafts: {
    inspector: { address: "", claim: "", prompt: "", runs: 2, cases: 2, auto: false },
    doctor: { listing: "" },
    broker: { need: "", budget: 40, review: true },
  },
} satisfies Pick<TabSession, "compare" | "runs" | "drafts">;

export const MAX_COMPARE = 3;
export const useTabSession = create<TabSession>()(
  persist(
    (set) => ({
      ...blank,
      ready: false,
      period: "all",
      setPeriod: (period) => set({ period }),
      toggleCompare: (address) =>
        set((s) => {
          if (s.compare.includes(address)) return { compare: s.compare.filter((a) => a !== address) };
          return s.compare.length < MAX_COMPARE ? { compare: [...s.compare, address] } : s;
        }),
      clearCompare: () => set({ compare: [] }),
      setRun: (tool, run) => set((s) => ({ runs: { ...s.runs, [tool]: run } })),
      setDraft: (tool, draft) => set((s) => ({ drafts: { ...s.drafts, [tool]: { ...s.drafts[tool], ...draft } } })),
      reset: () => {
        finished.clear();
        set(blank);
      },
    }),
    {
      name: "northstar-next-session",
      storage: createJSONStorage(() => sessionStorage),
      skipHydration: true,
      partialize: ({ period, compare, runs, drafts }) => ({ period, compare, runs, drafts }),
    },
  ),
);
