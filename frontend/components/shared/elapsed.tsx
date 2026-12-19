"use client";

import { LoaderCircle } from "lucide-react";
import { useNow } from "@/hooks/use-now";
import { ago, when } from "@/lib/format";

export function Working({ since, children }: { since: number; children: React.ReactNode }) {
  const now = useNow(1000);
  return (
    <div className="flex items-start gap-3">
      <LoaderCircle aria-hidden className="mt-0.5 size-4 shrink-0 animate-spin text-measured" />
      <div>
        <p role="status">{children}</p>
        <p className="text-[0.8125rem] text-muted-foreground tabular-nums">{Math.max(0, Math.round((now - since) / 1000))}s so far</p>
      </div>
    </div>
  );
}

export function Ago({ iso }: { iso: string }) {
  const now = useNow();
  return <time dateTime={iso} title={when(iso)} className="whitespace-nowrap">{ago(iso, now)}</time>;
}
