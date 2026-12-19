"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { Field } from "@/components/shared/fields";
import { ReadOnlyNote } from "@/components/shared/run-result";
import { ErrorState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { useAgents, useCan, useExecution, useSnapshot, useStart } from "@/hooks/use-north-star";
import { isLive } from "@/lib/executions";
import { type EvaluationInput, evaluationMessage, evaluationSchema } from "@/lib/validations/forms";
import { useTabSession } from "@/stores/workspace";
import { SaveSuite } from "./suites";

const options = (max: number) => Array.from({ length: max }, (_, i) => <NativeSelectOption key={i} value={i + 1}>{i + 1}</NativeSelectOption>);

export function EvaluationForm({ address }: { address?: string }) {
  const draft = useTabSession((s) => s.drafts.inspector);
  const setDraft = useTabSession((s) => s.setDraft);
  const running = useExecution(useTabSession((s) => s.runs.inspector?.id)).data?.execution.state;
  const agents = useAgents();
  const samples = useSnapshot().data?.samples.inspector ?? [];
  const canAsk = useCan("agent:ask");
  const start = useStart();
  // Arriving from an agent's page: use that agent's own claim, never one left over from another.
  const agent = address && address !== draft.address ? agents.find((a) => a.address === address) : undefined;
  const { register, control, handleSubmit, reset, getValues, subscribe, formState: { errors } } = useForm<EvaluationInput>({
    resolver: zodResolver(evaluationSchema),
    defaultValues: address && address !== draft.address ? { ...draft, address, claim: agent?.purpose ?? "", prompt: agent?.card?.test_prompt ?? "", auto: false } : draft,
  });
  useEffect(() => subscribe({ formState: { values: true }, callback: ({ values }) => setDraft("inspector", values) }), [subscribe, setDraft]);
  const auto = useWatch({ control, name: "auto" });
  const busy = start.isPending || (running !== undefined && isLive(running));

  return (
    <form noValidate aria-label="New evaluation" className="grid gap-4" onSubmit={handleSubmit((values) => start.mutate({ tool: "inspector", text: evaluationMessage(values) }))}>
      {samples.length ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[0.8125rem] text-muted-foreground">Fill in an example:</span>
          {samples.map((s) => <Button key={s.address} type="button" variant="outline" size="sm" onClick={() => reset({ ...getValues(), address: s.address, claim: s.claim, prompt: s.prompt, auto: false })}>{s.label} ({s.hint})</Button>)}
        </div>
      ) : null}
      <Field label="Agent address" error={errors.address?.message}>{(c) => <Input {...c} {...register("address")} autoComplete="off" spellCheck={false} placeholder="agent1q…" className="font-mono" />}</Field>
      <Field label="What the listing claims" error={errors.claim?.message}>{(c) => <Input {...c} {...register("claim")} placeholder="Summarises any text in 3 bullet points" />}</Field>
      <Field label="Test message" hint={auto ? "The Inspector will write it from the claim." : "Sent exactly as written, once per run."} error={errors.prompt?.message}>{(c) => <Textarea {...c} {...register("prompt")} readOnly={auto} rows={3} className={auto ? "opacity-60" : ""} placeholder="Summarise in 3 bullets: The council voted 6-3 to add bike lanes downtown." />}</Field>
      <Controller control={control} name="auto" render={({ field }) => (
        <label className="flex w-fit cursor-pointer items-center gap-2"><Checkbox checked={field.value} onCheckedChange={field.onChange} ref={field.ref} />Let the Inspector write the test messages</label>
      )} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={auto ? "Runs of the first message" : "Runs of each message"} hint={auto ? "Other messages are sent once. 2 or more measures consistency." : "2 or more measures consistency."}>{(c) => <NativeSelect {...c} {...register("runs", { valueAsNumber: true })} className="w-full">{options(5)}</NativeSelect>}</Field>
        {auto ? <Field label="Messages to write">{(c) => <NativeSelect {...c} {...register("cases", { valueAsNumber: true })} className="w-full">{options(3)}</NativeSelect>}</Field> : null}
      </div>
      {canAsk ? null : <ReadOnlyNote />}
      {start.error ? <ErrorState title="The evaluation did not start" error={start.error} /> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || !canAsk}>{busy ? "Evaluating" : "Run evaluation"}</Button>
        <SaveSuite current={getValues} />
      </div>
    </form>
  );
}
