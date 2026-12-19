"use client";

import { cn } from "cn";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";

export interface Column<T> {
  header: string;
  cell: (row: T) => React.ReactNode;
  /** Present when the column can be sorted. */
  sort?: (row: T) => string | number;
  numeric?: boolean;
}
interface Props<T> {
  label: string;
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T, index: number) => string;
  pageSize?: number;
  sortBy?: string;
  sortDir?: "asc" | "desc";
  empty?: string;
}

export function DataTable<T>({ label, columns, rows, rowKey, pageSize = 0, sortBy, sortDir = "desc", empty = "Nothing to show." }: Props<T>) {
  const [order, setOrder] = useState({ by: sortBy, dir: sortDir });
  const [wantedPage, setPage] = useState(0);
  const sort = columns.find((c) => c.header === order.by)?.sort;
  const direction = order.dir === "asc" ? 1 : -1;
  const sorted = sort
    ? [...rows].sort((a, b) => {
        const x = sort(a), y = sort(b);
        return (x < y ? -1 : x > y ? 1 : 0) * direction;
      })
    : rows;
  const pages = pageSize ? Math.max(1, Math.ceil(sorted.length / pageSize)) : 1;
  const page = Math.min(wantedPage, pages - 1); // filters can shorten the list under us
  const shown = pageSize ? sorted.slice(page * pageSize, (page + 1) * pageSize) : sorted;

  return (
    <div>
      <div tabIndex={0} role="region" aria-label={label} className="overflow-x-auto -outline-offset-2!">
        <table className="w-full text-left">
          <caption className="sr-only">{label}</caption>
          <thead>
            <tr className="border-b text-[0.8125rem] text-muted-foreground">
              {columns.map((c) => {
                const active = order.by === c.header;
                const Icon = active ? (order.dir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
                return (
                  <th key={c.header} scope="col" aria-sort={active && c.sort ? (order.dir === "asc" ? "ascending" : "descending") : undefined} className={cn("px-4 py-2 font-medium whitespace-nowrap", c.numeric && "text-right")}>
                    {c.sort ? (
                      <button type="button" className="inline-flex items-center gap-1 rounded-sm hover:text-foreground" onClick={() => { setOrder({ by: c.header, dir: active && order.dir === "desc" ? "asc" : "desc" }); setPage(0); }}>
                        {c.header}<Icon aria-hidden className="size-3" />
                      </button>
                    ) : c.header}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {shown.map((row, i) => (
              <tr key={rowKey(row, page * pageSize + i)} className="border-b last:border-0 hover:bg-muted/50">
                {columns.map((c) => <td key={c.header} className={cn("px-4 py-2.5 align-top", c.numeric && "text-right tabular-nums whitespace-nowrap")}>{c.cell(row)}</td>)}
              </tr>
            ))}
            {shown.length ? null : <tr><td colSpan={columns.length} className="px-4 py-6 text-muted-foreground">{empty}</td></tr>}
          </tbody>
        </table>
      </div>
      {pages > 1 ? (
        <div data-no-print className="flex items-center justify-between gap-2 border-t px-4 py-2 text-[0.8125rem] text-muted-foreground">
          <span role="status">{page * pageSize + 1} to {Math.min(sorted.length, (page + 1) * pageSize)} of {sorted.length}</span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
            <Button variant="outline" size="sm" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>Next</Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
