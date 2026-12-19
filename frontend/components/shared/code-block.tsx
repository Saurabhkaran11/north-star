import { CopyButton } from "./copy-button";

export function CodeBlock({ code, label }: { code: string; label: string }) {
  return (
    <figure className="overflow-hidden rounded-lg border bg-muted">
      <figcaption className="flex items-center justify-between gap-2 border-b bg-card px-3 py-1.5 text-[0.8125rem] font-medium">
        {label}
        <CopyButton text={code} name={label} />
      </figcaption>
      <pre tabIndex={0} aria-label={label} className="overflow-x-auto p-3 font-mono text-[0.8125rem] leading-relaxed">
        <code>{code}</code>
      </pre>
    </figure>
  );
}
