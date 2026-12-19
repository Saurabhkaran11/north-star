"use client";

import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

export function CopyButton({ text, label = "Copy", name }: { text: string; label?: string; /** What is copied, for screen readers. */ name?: string }) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-label={name ? `${label} ${name}` : undefined}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          toast.success("Copied");
        } catch {
          toast.error("Copy failed. Select the text instead.");
        }
      }}
    >
      <Copy aria-hidden /> {label}
    </Button>
  );
}
