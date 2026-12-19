import { CopyButton } from "@/components/shared/copy-button";
import { Facts } from "@/components/shared/panel";
import { Reply } from "@/components/shared/reply";
import { Status } from "@/components/shared/status";
import { DataTable } from "@/components/tables/data-table";
import { sentence } from "@/lib/format";
import { factLines, parseReview } from "@/lib/listing";

const CONFIDENCE = { high: "ok", medium: "warn", low: "bad" } as const;

export function Review({ listing, reply }: { listing: string; reply: string }) {
  const r = parseReview(reply);
  if (!r) return <><Reply text={reply} /><div><CopyButton text={reply} label="Copy reply" /></div></>;
  const level = r.confidence?.level;
  return (
    <div className="grid gap-5">
      <div className="grid gap-4 md:grid-cols-2">
        <section className="grid content-start gap-2 rounded-lg border p-3">
          <h3 className="font-semibold">Before</h3>
          <p className="whitespace-pre-wrap wrap-anywhere">{listing}</p>
        </section>
        <section className="grid content-start gap-2 rounded-lg border border-judged p-3">
          <div className="flex items-center gap-2"><h3 className="font-semibold">After</h3><Status tone="judged">Written by AI</Status></div>
          <Facts items={r.rewritten} />
          <div><CopyButton text={[...r.rewritten.map(([k, v]) => `${k}: ${v}`), ...factLines(listing)].join("\n")} label="Copy rewritten listing" /></div>
        </section>
      </div>
      {r.confidence ? (
        <section className="grid gap-2">
          <div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold">Is the listing accurate?</h3><Status tone={level === "high" || level === "medium" || level === "low" ? CONFIDENCE[level] : "neutral"}>{sentence(r.confidence.level)} confidence</Status><Status tone={r.tested ? "measured" : "neutral"}>{r.tested ? "Based on an Inspector test" : "No test on record"}</Status></div>
          <p className="max-w-prose wrap-anywhere">{r.confidence.why}</p>
          {r.tested ? null : <p className="max-w-prose text-muted-foreground">Nothing here has been checked against the agent itself. Test the agent, then run this again with its address in the listing.</p>}
        </section>
      ) : null}
      {r.claims.length ? (
        <section className="grid gap-2"><h3 className="font-semibold">Claim by claim</h3>
          <div className="rounded-lg border"><DataTable label="Each claim and whether it is supported" rows={r.claims} rowKey={(_, i) => String(i)} columns={[
            { header: "Claim", cell: (c) => <span className="wrap-anywhere">{c.claim}</span> },
            { header: "Finding", cell: (c) => <span className="wrap-anywhere">{c.finding}</span> },
            { header: "Status", cell: (c) => <Status tone={c.tone}>{c.label}</Status> },
          ]} /></div>
        </section>
      ) : null}
      <Bullets title="Claims to fix or prove" items={r.toProve} />
      <Bullets title="What changed" items={r.changes} />
      <Bullets title="To rank higher on the marketplace" items={r.ranking} />
      <Bullets title="Check before publishing" items={r.checks} />
      <details><summary className="w-fit cursor-pointer font-medium">The Listing Doctor&apos;s full reply</summary><div className="mt-2"><Reply text={reply} /></div></details>
    </div>
  );
}
function Bullets({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return <section className="grid gap-1"><h3 className="font-semibold">{title}</h3><ul className="max-w-prose list-disc space-y-1 pl-5 wrap-anywhere">{items.map((i) => <li key={i}><Reply text={i} /></li>)}</ul></section>;
}
