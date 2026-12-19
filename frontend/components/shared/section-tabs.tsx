import { cn } from "cn";
import Link from "next/link";

/** Sections of one page. They are links, so each has an address that can be shared or reloaded. */
export function SectionTabs({ base, current, items }: { base: string; current: string; items: { key: string; label: string }[] }) {
  return (
    <nav data-no-print aria-label="Sections of this page" className="flex gap-1 overflow-x-auto border-b">
      {items.map(({ key, label }) => (
        <Link
          key={key}
          href={key ? `${base}?tab=${key}` : base}
          aria-current={key === current ? "page" : undefined}
          className={cn(
            "-mb-px border-b-2 px-3 py-2 font-medium whitespace-nowrap -outline-offset-2!",
            key === current ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
          )}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
