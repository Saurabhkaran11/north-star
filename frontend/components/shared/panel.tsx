import { cn } from "cn";

/** The one surface that holds content. `flush` lets a table run to its edges. */
export function Panel({ title, description, action, flush, className, children }: {
  title?: string; description?: React.ReactNode; action?: React.ReactNode; flush?: boolean; className?: string; children: React.ReactNode;
}) {
  return (
    <section className={cn("flex min-w-0 flex-col rounded-lg border bg-card text-card-foreground", className)}>
      {title ? (
        <div className={cn("flex flex-wrap items-start justify-between gap-x-4 gap-y-1 px-4 pt-3.5", flush && "pb-2.5")}>
          <div className="grid gap-0.5">
            <h2 className="text-[0.9375rem] font-semibold">{title}</h2>
            {description ? <p className="max-w-prose text-[0.8125rem] text-muted-foreground">{description}</p> : null}
          </div>
          {action}
        </div>
      ) : null}
      <div className={cn("min-w-0 grow", flush ? title && "border-t" : "p-4")}>{children}</div>
    </section>
  );
}

/** Headline figures in one strip, divided by rules instead of boxed one by one. */
export function MetricStrip({ items }: { items: { label: string; value: React.ReactNode; hint?: string }[] }) {
  return (
    <dl className={`grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-3 ${items.length === 4 ? "xl:grid-cols-4" : "xl:grid-cols-6"}`}>
      {items.map((item) => (
        <div key={item.label} className="flex flex-col gap-0.5 bg-card px-4 py-3">
          <dt className="text-[0.8125rem] text-muted-foreground">{item.label}</dt>
          <dd className="text-2xl font-semibold tracking-tight tabular-nums">{item.value}</dd>
          {item.hint ? <dd className="text-xs text-muted-foreground">{item.hint}</dd> : null}
        </div>
      ))}
    </dl>
  );
}

export function Facts({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-[minmax(7rem,auto)_1fr]">
      {items.map(([term, value]) => (
        <div key={term} className="contents">
          <dt className="text-muted-foreground">{term}</dt>
          <dd className="min-w-0 wrap-anywhere max-sm:mb-1">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
