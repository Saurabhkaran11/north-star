"use client";

import { useId } from "react";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { PERIODS, type PeriodKey } from "@/lib/period";
import { useTabSession } from "@/stores/workspace";

interface ControlProps {
  id: string;
  "aria-describedby": string | undefined;
  "aria-invalid": boolean | undefined;
}
/** A label, its control, a hint and an error, wired together for assistive technology. */
export function Field({ label, hint, error, className, children }: { label: string; hint?: string; error?: string; className?: string; children: (props: ControlProps) => React.ReactNode }) {
  const id = useId();
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
  return (
    <div className={className}>
      <Label htmlFor={id} className="mb-1.5">{label}</Label>
      {children({ id, "aria-describedby": describedBy, "aria-invalid": error ? true : undefined })}
      {hint ? <p id={`${id}-hint`} className="mt-1 text-[0.8125rem] text-muted-foreground">{hint}</p> : null}
      {error ? <p id={`${id}-error`} role="alert" className="mt-1 text-[0.8125rem] text-bad-text">{error}</p> : null}
    </div>
  );
}

export function SelectField({ label, value, onChange, options, className }: { label: string; value: string; onChange: (value: string) => void; options: readonly { key: string; label: string }[]; className?: string }) {
  return (
    <Field label={label} className={className}>
      {(control) => (
        <NativeSelect {...control} className="w-full" value={value} onChange={(e) => onChange(e.target.value)}>
          {options.map((o) => <NativeSelectOption key={o.key} value={o.key}>{o.label}</NativeSelectOption>)}
        </NativeSelect>
      )}
    </Field>
  );
}

export function PeriodSelect() {
  const period = useTabSession((s) => s.period);
  const setPeriod = useTabSession((s) => s.setPeriod);
  return (
    <NativeSelect aria-label="Period" value={period} onChange={(e) => setPeriod(e.target.value as PeriodKey)}>
      {PERIODS.map((p) => <NativeSelectOption key={p.key} value={p.key}>{p.label}</NativeSelectOption>)}
    </NativeSelect>
  );
}
