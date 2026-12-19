import Link from "next/link";
import { Status } from "@/components/shared/status";
import { jobHref } from "@/lib/agents";
import { num, sentence, when } from "@/lib/format";
import type { Job } from "@/types/api";

export function Receipt({ job, link }: { job: Job; link?: boolean }) {
  return (
    <article className="grid h-fit gap-3 rounded-lg border bg-card p-4">
      <div><p className="font-semibold wrap-anywhere">{job.need}</p><time dateTime={job.created_at} className="text-[0.8125rem] text-muted-foreground">{when(job.created_at)}</time></div>
      <ul className="divide-y border-y">
        {job.hires.map((h, i) => (
          <li key={i} className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 py-2.5">
            <span className="flex flex-wrap items-center gap-2 font-medium">{h.name}<Status tone={h.delivered ? "ok" : "bad"}>{h.delivered ? "Delivered" : "Not delivered"}</Status></span>
            <span className="text-right tabular-nums">{h.delivered ? h.price : <><s className="text-muted-foreground">{h.price}</s> 0</>}</span>
            <span className="col-span-2 text-[0.8125rem] text-muted-foreground wrap-anywhere">Made by {h.creator || "an unnamed creator"}, {h.score == null ? "not tested" : `scored ${Math.round(h.score)}`}. {sentence(h.status)}</span>
          </li>
        ))}
      </ul>
      <p className="flex justify-between gap-4 font-semibold"><span>Credits for work delivered</span><span className="tabular-nums">{num(job.spent)} of {num(job.budget)}</span></p>
      {job.dropped?.map((d) => <p key={d} className="text-[0.8125rem] text-muted-foreground">Not used: {d}</p>)}
      {job.unmet ? <p className="text-[0.8125rem] text-muted-foreground">Not covered by any agent: {job.unmet}</p> : null}
      {link && job.execution_id ? <Link href={jobHref(job.execution_id)} className="w-fit rounded-sm font-medium text-measured-text hover:underline">Open this job</Link> : null}
    </article>
  );
}
