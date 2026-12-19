"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Field } from "@/components/shared/fields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { keys } from "@/hooks/use-north-star";
import { accessKey, type ApiError } from "@/lib/api/client";

export function SignIn({ error }: { error: ApiError }) {
  const client = useQueryClient();
  const [value, setValue] = useState("");
  const [problem, setProblem] = useState(
    accessKey.get() ? (error.status === 403 ? "That key may not view this workspace. Try another." : "That key was not accepted. Check it and try again.") : undefined,
  );
  const [busy, setBusy] = useState(false);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!value.trim()) return setProblem("Enter your access key.");
    setBusy(true);
    setProblem(undefined);
    accessKey.set(value.trim());
    await client.refetchQueries({ queryKey: keys.snapshot });
    // Still here means the server said no; success replaces this form.
    setBusy(false);
    setProblem("That key was not accepted. Check it and try again.");
  }
  return (
    <form onSubmit={submit} noValidate className="mx-auto mt-16 grid w-full max-w-sm gap-4 rounded-lg border bg-card p-6">
      <div className="grid gap-1">
        <h1 className="text-xl font-semibold">Sign in to North Star</h1>
        <p className="text-muted-foreground">This workspace needs an access key. Its administrator can give you one.</p>
      </div>
      <Field label="Access key" hint="Kept for this browser tab only." error={problem}>
        {(control) => <Input {...control} type="password" autoComplete="current-password" value={value} onChange={(e) => setValue(e.target.value)} />}
      </Field>
      <Button type="submit" disabled={busy}>{busy ? "Signing in" : "Sign in"}</Button>
    </form>
  );
}
