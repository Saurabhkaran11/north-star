"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Field } from "@/components/shared/fields";
import { Panel } from "@/components/shared/panel";
import { EmptyState } from "@/components/shared/states";
import { DataTable } from "@/components/tables/data-table";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { EvaluationInput } from "@/lib/validations/forms";
import { usePreferences, useTabSession } from "@/stores/workspace";

export function SaveSuite({ current }: { current: () => EvaluationInput }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string>();
  const save = usePreferences((s) => s.saveSuite);
  return (
    <>
      <Button type="button" variant="outline" onClick={() => { setError(undefined); setOpen(true); }}>Save as suite</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogTitle>Save this test as a suite</DialogTitle>
          <DialogDescription>Reuse the same claim and message on other agents. Suites are kept in this browser only.</DialogDescription>
          <form noValidate className="grid gap-4" onSubmit={(e) => {
            e.preventDefault();
            e.stopPropagation(); // this dialog sits inside the evaluation form
            const trimmed = name.trim();
            if (!trimmed) return setError("Name the suite.");
            const { claim, prompt, runs, cases, auto } = current();
            save({ name: trimmed, claim, prompt, runs, cases, auto });
            toast.success(`Saved “${trimmed}”`);
            setOpen(false);
          }}>
            <Field label="Suite name" hint="An existing suite with this name is replaced." error={error}>{(c) => <Input {...c} value={name} maxLength={60} autoComplete="off" onChange={(e) => setName(e.target.value)} />}</Field>
            <Button type="submit" className="justify-self-start">Save suite</Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function Suites() {
  const suites = usePreferences((s) => s.suites);
  const remove = usePreferences((s) => s.deleteSuite);
  const setDraft = useTabSession((s) => s.setDraft);
  const router = useRouter();
  if (!suites.length) return <EmptyState title="No saved suites" action={<Link href="/inspector" className={buttonVariants()}>Go to the form</Link>}>Fill in the evaluation form, then choose “Save as suite” to reuse the same test on other agents. Suites are kept in this browser only.</EmptyState>;
  return (
    <Panel flush title="Saved suites" description="Kept in this browser only; the server does not store them.">
      <DataTable label="Saved suites" rows={suites} rowKey={(s) => s.name} pageSize={10} columns={[
        { header: "Name", cell: (s) => <b>{s.name}</b> },
        { header: "Claim", cell: (s) => s.claim },
        { header: "Test", cell: (s) => (s.auto ? `${s.cases} messages written from the claim` : s.prompt) },
        { header: "Runs", numeric: true, cell: (s) => s.runs },
        { header: "Actions", cell: (s) => (
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => { const { name, ...test } = s; setDraft("inspector", { ...test, address: "" }); router.push("/inspector"); toast(`Loaded “${name}”. Add an agent address and run it.`); }}>Use</Button>
            <Button size="sm" variant="ghost" onClick={() => { remove(s.name); toast(`Deleted “${s.name}”`); }}>Delete</Button>
          </div>
        ) },
      ]} />
    </Panel>
  );
}
