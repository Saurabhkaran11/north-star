"use client";

import { ErrorState } from "@/components/shared/states";

export default function PageError({ reset }: { error: Error; reset: () => void }) {
  return <ErrorState title="This page hit an error" error={{ message: "The rest of the workspace still works. Try again, or pick another page." }} onRetry={reset} />;
}
