"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { joinAgents } from "@/lib/agents";
import { ApiError } from "@/lib/api/client";
import { api } from "@/lib/api/endpoints";
import { isLive } from "@/lib/executions";
import { finished } from "@/lib/finished";
import { useTabSession } from "@/stores/workspace";
import type { ExecutionAction, ExecutionView, Permission, StartRequest } from "@/types/api";

/** Queries refresh on this timer only while the tab is visible. */
const POLL_MS = 8000;

export const keys = {
  all: ["northstar"] as const,
  snapshot: ["northstar", "snapshot"] as const,
  executions: ["northstar", "executions"] as const,
  execution: (id: string) => ["northstar", "execution", id] as const,
  history: ["northstar", "history"] as const,
  metrics: ["northstar", "metrics"] as const,
  audit: ["northstar", "audit"] as const,
  admin: ["northstar", "admin"] as const,
  health: ["northstar", "health"] as const,
};

export const useSnapshot = () =>
  useQuery({ queryKey: keys.snapshot, queryFn: ({ signal }) => api.snapshot(signal), refetchInterval: POLL_MS });

export function useCan(permission: Permission) {
  return useSnapshot().data?.permissions.includes(permission) ?? false;
}

export function useAgents() {
  const { data } = useSnapshot();
  return useMemo(() => (data ? joinAgents(data) : []), [data]);
}

export const useExecutions = () =>
  useQuery({ queryKey: keys.executions, queryFn: ({ signal }) => api.executions(signal), refetchInterval: POLL_MS });
export const useHistory = () =>
  useQuery({ queryKey: keys.history, queryFn: ({ signal }) => api.history(signal), refetchInterval: POLL_MS });
export const useHealth = () =>
  useQuery({ queryKey: keys.health, queryFn: ({ signal }) => api.health(signal), refetchInterval: POLL_MS });
export const useMetrics = () =>
  useQuery({ queryKey: keys.metrics, queryFn: ({ signal }) => api.metrics(signal), refetchInterval: POLL_MS, enabled: useCan("metrics:read") });
export const useAudit = () =>
  useQuery({ queryKey: keys.audit, queryFn: ({ signal }) => api.audit(signal), refetchInterval: POLL_MS, enabled: useCan("audit:read") });

export const useAdmin = () =>
  useQuery({ queryKey: keys.admin, queryFn: ({ signal }) => api.admin(signal), refetchInterval: POLL_MS, enabled: useCan("audit:read") });

/** One execution, followed until it ends. A finished one never changes, so it is not fetched again. */
export function useExecution(id: string | undefined) {
  return useQuery({
    queryKey: keys.execution(id ?? ""),
    queryFn: async ({ signal }) => {
      try {
        return await api.execution(id!, signal);
      } catch (error) {
        // A server without lasting storage forgets finished work. This tab saw it end, so it can still show it.
        const seen = error instanceof ApiError && error.status === 404 ? finished.get(id!) : undefined;
        if (seen) return seen;
        throw error;
      }
    },
    enabled: Boolean(id),
    staleTime: ({ state }) => (state.data && !isLive(state.data.execution.state) && state.data.execution.state !== "awaiting_approval" ? Infinity : 0),
    refetchInterval: ({ state }) => {
      if (!state.data) return false;
      const { state: now, created_at } = state.data.execution;
      if (now === "awaiting_approval") return 2000;
      if (!isLive(now)) return false;
      return Date.now() - new Date(created_at).getTime() < 30_000 ? 900 : 2500;
    },
  });
}

function useRecorded() {
  const client = useQueryClient();
  return (view: ExecutionView) => {
    client.setQueryData(keys.execution(view.execution.id), view);
    finished.keep(view);
    for (const key of [keys.snapshot, keys.executions, keys.history]) void client.invalidateQueries({ queryKey: key });
  };
}

/** Start work. The server records it before anyone does it, so the id comes back at once. */
export function useStart() {
  const recorded = useRecorded();
  const setRun = useTabSession((s) => s.setRun);
  return useMutation<ExecutionView, ApiError, StartRequest>({
    mutationFn: api.start,
    onSuccess: (view, { tool, text }) => {
      recorded(view);
      setRun(tool, { id: view.execution.id, startedAt: Date.now(), input: text });
    },
  });
}

export function useAct(id: string) {
  const client = useQueryClient();
  const recorded = useRecorded();
  return useMutation<ExecutionView, ApiError, ExecutionAction>({
    mutationFn: (action) => api.act(id, action),
    onSuccess: recorded,
    // 409 means it moved on without us: show where it is now.
    onError: () => void client.invalidateQueries({ queryKey: keys.execution(id) }),
  });
}
