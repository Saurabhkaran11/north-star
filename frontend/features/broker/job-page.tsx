"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ConfirmButton } from "@/components/shared/confirm-button";
import { CopyButton } from "@/components/shared/copy-button";
import { Working } from "@/components/shared/elapsed";
import { PageHeader } from "@/components/shared/page-header";
import { Facts, Panel } from "@/components/shared/panel";
import { Reply } from "@/components/shared/reply";
import { EmptyState, ErrorState, Loading } from "@/components/shared/states";
import { StateStatus, Status } from "@/components/shared/status";
import { DataTable } from "@/components/tables/data-table";
import { Button, buttonVariants } from "@/components/ui/button";
import { useAct, useAgents, useCan, useExecution, useSnapshot } from "@/hooks/use-north-star";
import { agentHref, isBroker, toolName } from "@/lib/agents";
import { ApiError } from "@/lib/api/client";
import { isLive, isOpen, type JobPart, lastEvent, partsOf, STATES, tookSeconds } from "@/lib/executions";
import { clock, credits, download, num, seconds, shortAddress, shorten, when } from "@/lib/format";
import { useTabSession } from "@/stores/workspace";
import type { ExecutionView, Job } from "@/types/api";
import { JobGraph } from "./job-graph";
import { Receipt } from "./receipt";
import { Timeline } from "./timeline";

export function JobPage({ id }: { id: string }) {
  const { data, error, refetch } = useExecution(id);
  if (data) return <JobView view={data} stale={error !== null} />;
  if (error instanceof ApiError && error.status === 404) {
    return <><PageHeader title="Job not found" /><EmptyState title="This job is not here" action={<Link href="/broker" className={buttonVariants()}>Start a new job</Link>}>The address may be wrong, the job may belong to someone else, or a demo server may have forgotten it.</EmptyState></>;
  }
  return <><PageHeader title="Job" />{error ? <ErrorState error={error} onRetry={() => void refetch()} /> : <Loading rows={5} />}</>;
}

function JobView({ view, stale }: { view: ExecutionView; stale: boolean }) {
  const { execution: x, events, job, approval } = view;
  const agents = useAgents();
  const background = useSnapshot().data?.background;
  const canCancel = useCan("job:cancel");
  const canAsk = useCan("agent:ask");
  const act = useAct(x.id);
  const router = useRouter();
  const setDraft = useTabSession((s) => s.setDraft);
  const parts = partsOf(view, agents);
  const plan = lastEvent(events, "planned");
  const live = isLive(x.state);
  const waiting = x.state === "awaiting_approval";
  const request = (job?.need || plan?.need || x.input || x.summary).trim();
  const unmet = job?.unmet || plan?.unmet;
  const dropped = job?.dropped ?? plan?.not_used ?? [];
  const delivered = parts.filter((p) => p.tone === "ok").length;

  const actions = (
    <>
      {isOpen(x.state) && background && canCancel ? <ConfirmButton label="Cancel job" disabled={act.isPending} title="Cancel this job?" description="Work in progress stops and credits that were set aside are given back. Agents that already delivered are still paid." action="Cancel the job" onConfirm={() => act.mutate("cancel", { onError: (e) => toast.error(e.message) })} /> : null}
      {!isOpen(x.state) && canAsk && isBroker(x.agent) ? <Button variant="outline" onClick={() => { setDraft("broker", { need: request, budget: job?.budget ?? plan?.budget ?? 40 }); router.push("/broker"); }}>Use as a new job</Button> : null}
    </>
  );
  return (
    <>
      <PageHeader title={shorten(request, 90)} description={`${isBroker(x.agent) ? "" : `${toolName(x.agent)} run. `}Reference ${x.correlation_id}`} actions={actions} />
      {stale ? <p role="alert" className="rounded-lg bg-warn-soft px-4 py-2.5 text-warn-text">The server stopped answering, so this may be out of date.</p> : null}
      <div className="flex flex-wrap items-center gap-2"><StateStatus state={x.state} />{job ? <Outcome job={job} /> : null}<span className="text-muted-foreground">Started {when(x.created_at)}{isOpen(x.state) ? "" : `, took ${seconds(tookSeconds(x))}`}</span></div>

      {waiting && approval ? <Approval key={approval.id} view={view} parts={parts} dropped={dropped} unmet={unmet} act={act} /> : null}
      {live ? <Panel title="In progress"><Working since={new Date(x.created_at).getTime()}>{plan ? "Sending each agent its part and checking what comes back." : "Choosing agents that fit the request and the budget."}</Working><p className="mt-3 text-muted-foreground">You can leave or reload this page. The job stays at this address.</p></Panel> : null}
      {!isOpen(x.state) ? job?.answer ? <Panel title="Result"><div className="grid gap-4"><Reply text={job.answer} /><div><CopyButton text={job.answer} label="Copy result" /></div></div></Panel>
        : job ? <ErrorState title="No agent delivered usable work" error={{ message: "There is no result, and nothing was charged. The steps below say what went wrong with each agent." }} />
        : <Panel title={x.state === "succeeded" ? "Reply" : x.state === "rejected" ? "Nothing was hired" : STATES[x.state].label}><Reply text={x.result || x.error || "No reason was recorded."} /></Panel> : null}

      {parts.length ? (
        <Panel title="How the job is split">
          <JobGraph request={shorten(request, 110)} parts={parts} result={job?.answer ? { title: "One combined result", text: `${delivered} of ${parts.length} delivered`, tone: "ok" } : isOpen(x.state) ? { title: "Result to come", text: waiting ? "After you approve" : `${delivered} of ${parts.length} delivered`, tone: "neutral" } : { title: "No result", text: `${delivered} of ${parts.length} delivered`, tone: "bad" }} />
        </Panel>
      ) : null}
      {parts.length && !waiting ? <Panel flush title="Why these agents"><Choices parts={parts} /><LeftOut dropped={dropped} unmet={unmet} /></Panel> : null}
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Panel title="Steps"><Timeline events={events} /></Panel>
        <Budget view={view} budget={job?.budget ?? plan?.budget} />
      </div>
      {job ? <section className="grid gap-3"><h2 className="text-[0.9375rem] font-semibold">Receipt</h2><Receipt job={job} /><div data-no-print className="flex gap-2"><Button variant="outline" size="sm" onClick={() => download(`north-star-receipt-${job.created_at.slice(0, 19).replace(/[:T]/g, "-")}.json`, JSON.stringify(job, null, 2), "application/json")}>Export receipt</Button><Button variant="outline" size="sm" onClick={() => window.print()}>Print</Button></div></section> : null}
    </>
  );
}

function Outcome({ job }: { job: Job }) {
  if (!job.answer) return <Status tone="bad">Nothing delivered</Status>;
  return job.status === "partial" || job.unmet ? <Status tone="warn">Partly delivered</Status> : <Status tone="ok">Delivered in full</Status>;
}

function Approval({ view, parts, dropped, unmet, act }: { view: ExecutionView; parts: JobPart[]; dropped: string[]; unmet?: string; act: ReturnType<typeof useAct> }) {
  const canAsk = useCan("agent:ask");
  const user = useSnapshot().data?.user;
  const { approval, execution } = view;
  const budget = lastEvent(view.events, "planned")?.budget ?? 0;
  const cost = parts.reduce((sum, p) => sum + (p.price ?? 0), 0);
  // The server lets only the person who asked answer the plan. A hosted demo hides the owner.
  const mine = !execution.owner || execution.owner === user?.id;
  const answered = act.isPending || act.isSuccess;
  const until = approval ? new Date(new Date(approval.asked_at).getTime() + approval.expires_in_s * 1000) : null;
  const decide = (action: "approve" | "reject") => act.mutate(action, { onError: (e) => toast.error(e.message) });
  return (
    <section aria-label="Plan waiting for approval" className="grid gap-4 rounded-lg border-2 border-warn bg-card p-4">
      <h2 className="text-lg font-semibold">Approve this plan?</h2>
      <p className="max-w-prose">Nothing has been hired. If every agent delivers, this costs {credits(cost)} of your {credits(budget)}. You pay only for work that passes its check.</p>
      <div className="rounded-lg border"><Choices parts={parts} plan /></div>
      <LeftOut dropped={dropped} unmet={unmet} />
      {mine ? (
        <div className="flex flex-wrap gap-2">
          <Button disabled={answered || !canAsk} onClick={() => decide("approve")}>Approve, up to {credits(cost)}</Button>
          <Button variant="outline" disabled={answered || !canAsk} onClick={() => decide("reject")}>Reject plan</Button>
        </div>
      ) : <p className="text-muted-foreground">Only the person who asked for this job can answer its plan.</p>}
      <p role="status" className="text-[0.8125rem] text-muted-foreground">{answered ? "Answer sent. Waiting for the Broker to act on it." : until ? `This plan is held until ${until.toLocaleTimeString("en", { hour: "numeric", minute: "2-digit" })}.` : null}</p>
    </section>
  );
}

function Choices({ parts, plan }: { parts: JobPart[]; plan?: boolean }) {
  return (
    <DataTable label="Agents chosen and why" rows={parts} rowKey={(p, i) => `${p.name}${i}`} empty="No agent was chosen." columns={[
      { header: "Agent", cell: (p) => <div className="grid">{p.address ? <Link className="font-medium hover:underline" href={agentHref(p.address)}>{p.name}</Link> : <b>{p.name}</b>}{p.creator ? <span className="text-[0.8125rem] text-muted-foreground">by {p.creator}</span> : null}</div> },
      { header: "Why it was chosen", cell: (p) => (p.replaces ? `Stands in for ${p.replaces}` : p.why || "Not recorded for this job") },
      { header: "Test score", numeric: true, cell: (p) => (p.score == null ? "not tested" : Math.round(p.score)) },
      { header: "Price", numeric: true, cell: (p) => num(p.price) },
      ...(plan ? [] : [{ header: "Status", cell: (p: JobPart) => <Status tone={p.tone}>{p.state}</Status> }]),
    ]} />
  );
}

function LeftOut({ dropped, unmet }: { dropped: string[]; unmet?: string }) {
  if (!dropped.length && !unmet) return null;
  return (
    <div className="grid gap-2 p-4">
      {dropped.length ? <div><h3 className="font-semibold">Considered but not used</h3><ul className="list-disc pl-5 wrap-anywhere">{dropped.map((d) => <li key={d}>{d}</li>)}</ul></div> : null}
      {unmet ? <p className="rounded-md bg-warn-soft px-3 py-2 text-warn-text wrap-anywhere">Not covered by any agent: {unmet}</p> : null}
    </div>
  );
}

const ENTRY = { reserve: "Set aside", commit: "Paid", release: "Given back" };
function Budget({ view: { ledger }, budget }: { view: ExecutionView; budget?: number }) {
  const agents = useAgents();
  if (budget == null) return null;
  const sum = (kind: keyof typeof ENTRY) => ledger.filter((l) => l.kind === kind).reduce((total, l) => total + l.amount, 0);
  const spent = sum("commit");
  const held = Math.max(0, sum("reserve") - spent - sum("release"));
  const width = (n: number) => `${Math.min(100, (100 * n) / budget)}%`;
  return (
    <Panel title="Budget">
      <div className="grid gap-4">
        <div role="img" aria-label={`${spent} spent and ${held} set aside, of ${credits(budget)}`} className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-track"><i className="bg-measured" style={{ width: width(spent) }} /><i className="bg-warn" style={{ width: width(held) }} /></div>
        <Facts items={[["Budget", credits(budget)], ["Spent", `${credits(spent)}, for work that passed its check`], ["Set aside now", credits(held)], ["Left", credits(budget - spent - held)]]} />
        {ledger.length ? <details><summary className="w-fit cursor-pointer font-medium">Credit ledger</summary><div className="mt-2 rounded-lg border"><DataTable label="Credit ledger for this job" rows={ledger} rowKey={(_, i) => String(i)} columns={[
          { header: "Entry", cell: (l) => ENTRY[l.kind] },
          { header: "Agent", cell: (l) => agents.find((a) => a.address === l.agent_address)?.name ?? shortAddress(l.agent_address) },
          { header: "Credits", numeric: true, cell: (l) => num(l.amount) },
          { header: "When", cell: (l) => clock(l.at) },
        ]} /></div></details> : null}
      </div>
    </Panel>
  );
}
