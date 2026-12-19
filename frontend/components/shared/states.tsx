"use client";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

export function EmptyState({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-2 rounded-lg border border-dashed border-input/60 p-6">
      <p className="text-base font-semibold">{title}</p>
      <p className="max-w-prose text-muted-foreground">{children}</p>
      {action ? <div className="mt-2 flex flex-wrap gap-2">{action}</div> : null}
    </div>
  );
}

export function ErrorState({ error, onRetry, title = "This could not be loaded" }: { error: { message: string }; onRetry?: () => void; title?: string }) {
  return (
    <div role="alert" className="flex flex-col items-start gap-2 rounded-lg bg-bad-soft p-4 text-bad-text">
      <p className="font-semibold">{title}</p>
      <p className="max-w-prose">{error.message}</p>
      {onRetry ? <Button variant="outline" size="sm" className="text-foreground" onClick={onRetry}>Try again</Button> : null}
    </div>
  );
}

export function Loading({ rows = 3, label = "Loading" }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="grid gap-3">
      {Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-10 w-full" />)}
    </div>
  );
}

interface QueryLike<T> {
  data: T | undefined;
  error: { message: string } | null;
  refetch: () => unknown;
}
/** Loading, failure and success for one query. Data already shown stays up if a refresh fails. */
export function QueryView<T>({ query, children, rows }: { query: QueryLike<T>; children: (data: T) => React.ReactNode; rows?: number }) {
  if (query.data !== undefined) return <>{children(query.data)}</>;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  return <Loading rows={rows} />;
}
