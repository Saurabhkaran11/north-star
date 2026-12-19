"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { Field } from "@/components/shared/fields";
import { PageHeader } from "@/components/shared/page-header";
import { Panel } from "@/components/shared/panel";
import { Reply } from "@/components/shared/reply";
import { ReadOnlyNote, RunResult } from "@/components/shared/run-result";
import { SectionTabs } from "@/components/shared/section-tabs";
import { EmptyState, ErrorState, Loading, QueryView } from "@/components/shared/states";
import { StateStatus } from "@/components/shared/status";
import { DataTable } from "@/components/tables/data-table";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useCan, useExecution, useExecutions, useSnapshot } from "@/hooks/use-north-star";
import { useStart } from "@/hooks/use-north-star";
import { api } from "@/lib/api/endpoints";
import { isLive } from "@/lib/executions";
import { shorten, when } from "@/lib/format";
import { type ListingInput, listingSchema } from "@/lib/validations/forms";
import { useTabSession } from "@/stores/workspace";
import { useMutation } from "@tanstack/react-query";
import { Review } from "./review";

const VERSIONS = /^\s*versions\b/i;

export function ListingDoctorPage({ tab }: { tab: string }) {
  return (
    <>
      <PageHeader title="Listing Doctor" description="Rewrite a listing so buyers understand it, and see which claims a test supports." />
      <SectionTabs base="/listing-doctor" current={tab} items={[{ key: "", label: "Improve a listing" }, { key: "history", label: "History" }]} />
      {tab === "history" ? <History /> : (
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <Panel title="Your draft listing"><ListingForm /></Panel>
          <Panel title="Result">
            <RunResult tool="doctor" progress="Reading your listing and checking its claims." idle="The rewritten listing appears here beside your draft, with each claim marked as supported by a test, unsupported, or not testable.">
              {({ execution }) => <Review listing={execution.input} reply={execution.result} />}
            </RunResult>
          </Panel>
        </div>
      )}
    </>
  );
}

function ListingForm() {
  const draft = useTabSession((s) => s.drafts.doctor);
  const setDraft = useTabSession((s) => s.setDraft);
  const running = useExecution(useTabSession((s) => s.runs.doctor?.id)).data?.execution.state;
  const sample = useSnapshot().data?.samples.doctor;
  const canAsk = useCan("agent:ask");
  const start = useStart();
  const { register, handleSubmit, setValue, subscribe, formState: { errors } } = useForm<ListingInput>({ resolver: zodResolver(listingSchema), defaultValues: draft });
  useEffect(() => subscribe({ formState: { values: true }, callback: ({ values }) => setDraft("doctor", values) }), [subscribe, setDraft]);
  const busy = start.isPending || (running !== undefined && isLive(running));
  return (
    <form noValidate aria-label="Improve a listing" className="grid gap-4" onSubmit={handleSubmit(({ listing }) => start.mutate({ tool: "doctor", text: listing }))}>
      {sample ? <div className="flex flex-wrap items-center gap-2"><span className="text-[0.8125rem] text-muted-foreground">Fill in an example:</span><Button type="button" variant="outline" size="sm" onClick={() => setValue("listing", sample, { shouldDirty: true, shouldValidate: true })}>An over-sold listing</Button></div> : null}
      <Field label="Listing text" hint="Include your agent's address, and its latest test result is used to judge your claims." error={errors.listing?.message}>{(c) => <Textarea {...c} {...register("listing")} rows={9} placeholder="Paste the title, description, price and test prompt you plan to publish." />}</Field>
      {canAsk ? null : <ReadOnlyNote />}
      {start.error ? <ErrorState title="The rewrite did not start" error={start.error} /> : null}
      <Button type="submit" className="justify-self-start" disabled={busy || !canAsk}>{busy ? "Rewriting" : "Rewrite my listing"}</Button>
    </form>
  );
}

function History() {
  const executions = useExecutions();
  const [open, setOpen] = useState<string>();
  return (
    <>
      <QueryView query={executions}>
        {(all) => {
          const rows = all.filter((x) => x.agent === "northstar-listing-doctor" && !VERSIONS.test(x.summary));
          return rows.length ? (
            <Panel flush title="Rewrites">
              <DataTable label="Rewrites" rows={rows} rowKey={(x) => x.id} pageSize={10} columns={[
                { header: "When", cell: (x) => <span className="whitespace-nowrap">{when(x.created_at)}</span> },
                { header: "Draft", cell: (x) => <span className="wrap-anywhere">{shorten(x.summary, 120)}</span> },
                { header: "Status", cell: (x) => <StateStatus state={x.state} /> },
                { header: "Result", cell: (x) => <Button variant="outline" size="sm" aria-label={`Open the rewrite from ${when(x.created_at)}`} onClick={() => setOpen(x.id)}>Open</Button> },
              ]} />
            </Panel>
          ) : <EmptyState title="No rewrites yet" action={<Link href="/listing-doctor" className={buttonVariants()}>Improve a listing</Link>}>Each rewrite is recorded by the server and listed here.</EmptyState>;
        }}
      </QueryView>
      <Versions />
      <Dialog open={open !== undefined} onOpenChange={(next) => { if (!next) setOpen(undefined); }}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-3xl">
          <DialogTitle>Rewrite</DialogTitle>
          <DialogDescription>Your draft, the suggestion, and what the claims rest on.</DialogDescription>
          {open ? <PastReview id={open} /> : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
function PastReview({ id }: { id: string }) {
  const { data, error } = useExecution(id);
  if (!data) return error ? <ErrorState error={error} /> : <Loading />;
  const x = data.execution;
  return x.state === "succeeded" ? <Review listing={x.input} reply={x.result} /> : <ErrorState title="No result" error={{ message: x.error || "This rewrite did not finish." }} />;
}

/** Asks the agent itself, because the server has no endpoint that lists stored versions. */
function Versions() {
  const [address, setAddress] = useState("");
  const [id, setId] = useState<string>();
  const canAsk = useCan("agent:ask");
  const ask = useMutation({ mutationFn: () => api.start({ tool: "doctor", text: `versions ${address.trim()}`.trim() }), onSuccess: (view) => setId(view.execution.id) });
  const { data } = useExecution(id);
  const x = data?.execution;
  return (
    <Panel title="Versions saved on the server" description="Asks the Listing Doctor for the earlier rewrites it has stored for you. Add the agent's address if the listing included one.">
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); ask.mutate(); }}>
        <Field label="Agent address (optional)" className="w-full sm:w-96">{(c) => <Input {...c} value={address} onChange={(e) => setAddress(e.target.value)} autoComplete="off" spellCheck={false} placeholder="agent1q…" className="font-mono" />}</Field>
        <Button type="submit" variant="outline" disabled={!canAsk || ask.isPending}>Load saved versions</Button>
      </form>
      <div aria-live="polite" className="mt-4 empty:hidden">
        {ask.error ? <ErrorState error={ask.error} /> : x ? isLive(x.state) ? <Loading rows={1} /> : x.error ? <ErrorState error={{ message: x.error }} /> : <Reply text={x.result} /> : null}
      </div>
    </Panel>
  );
}
