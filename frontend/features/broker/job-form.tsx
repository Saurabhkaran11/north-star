"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { Field } from "@/components/shared/fields";
import { Panel } from "@/components/shared/panel";
import { ReadOnlyNote } from "@/components/shared/run-result";
import { EmptyState, ErrorState } from "@/components/shared/states";
import { Status } from "@/components/shared/status";
import { DataTable } from "@/components/tables/data-table";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ScoreBar } from "@/features/agents/score";
import { useAgents, useCan, useSnapshot, useStart } from "@/hooks/use-north-star";
import { agentHref, jobHref } from "@/lib/agents";
import { num } from "@/lib/format";
import { type JobInput, jobMessage, jobSchema } from "@/lib/validations/forms";
import { useTabSession } from "@/stores/workspace";

export function JobForm() {
  const draft = useTabSession((s) => s.drafts.broker);
  const setDraft = useTabSession((s) => s.setDraft);
  const sample = useSnapshot().data?.samples.broker;
  const listed = useAgents().filter((a) => a.listed);
  const canAsk = useCan("agent:ask");
  const start = useStart();
  const router = useRouter();
  const { register, control, handleSubmit, reset, getValues, subscribe, formState: { errors } } = useForm<JobInput>({ resolver: zodResolver(jobSchema), defaultValues: draft });
  useEffect(() => subscribe({ formState: { values: true }, callback: ({ values }) => setDraft("broker", values) }), [subscribe, setDraft]);
  const [review, budget] = useWatch({ control, name: ["review", "budget"] });
  return (
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <Panel title="Describe the job">
        <form noValidate aria-label="New job" className="grid gap-4" onSubmit={handleSubmit((values) => start.mutate({ tool: "broker", text: jobMessage(values) }, { onSuccess: (view) => router.push(jobHref(view.execution.id)) }))}>
          {sample ? <div className="flex flex-wrap items-center gap-2"><span className="text-[0.8125rem] text-muted-foreground">Fill in an example:</span><Button type="button" variant="outline" size="sm" onClick={() => reset({ ...getValues(), ...sample })}>A pop-up shop launch</Button></div> : null}
          <Field label="What you need" error={errors.need?.message}>{(c) => <Textarea {...c} {...register("need")} rows={4} placeholder="Launch my winter pop-up shop: a name, flyer text and an opening-week plan." />}</Field>
          <Field label="Budget in credits" hint="The plan never costs more than this. You are charged only for work that passes its check." error={errors.budget?.message}>{(c) => <Input {...c} {...register("budget", { valueAsNumber: true })} type="number" min={1} max={10000} className="sm:w-40" />}</Field>
          <Controller control={control} name="review" render={({ field }) => <label className="flex w-fit cursor-pointer items-center gap-2"><Checkbox checked={field.value} onCheckedChange={field.onChange} ref={field.ref} />Show me the plan and its cost before hiring anyone</label>} />
          {canAsk ? null : <ReadOnlyNote />}
          {start.error ? <ErrorState title="The job did not start" error={start.error} /> : null}
          <Button type="submit" className="justify-self-start" disabled={start.isPending || !canAsk}>{start.isPending ? "Starting" : review ? "Plan this job" : "Hire agents"}</Button>
        </form>
      </Panel>
      <Panel flush={listed.length > 0} title="Agents the Broker can choose from" description="It picks by test score, price and fit. You can turn its plan down, but not choose the agents yourself.">
        {listed.length ? <DataTable label="Agents available to hire" rows={listed} rowKey={(a) => a.address} pageSize={6} sortBy="Score" columns={[
          { header: "Agent", sort: (a) => a.name.toLowerCase(), cell: (a) => <Link href={agentHref(a.address)} className="font-medium hover:underline">{a.name}</Link> },
          { header: "Score", sort: (a) => a.card?.total ?? -1, cell: (a) => <ScoreBar card={a.card} /> },
          { header: "Price", numeric: true, sort: (a) => a.price ?? 0, cell: (a) => num(a.price) },
          { header: "Budget", cell: (a) => ((a.price ?? 0) <= budget ? <Status tone="ok">Fits</Status> : <Status tone="warn">Over budget</Status>) },
        ]} /> : <EmptyState title="No agents to hire yet">The Broker can only hire agents in its registry (data/registry.json). Add the agents you bought, then test them with the Inspector.</EmptyState>}
      </Panel>
    </div>
  );
}
