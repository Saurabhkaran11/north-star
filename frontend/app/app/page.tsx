import type { Metadata } from "next";

export const metadata: Metadata = { title: "Moved", robots: { index: false } };

/** The earlier interface lived here. OldLinks (in the root layout) sends the reader on. */
export default function Moved() {
  return <p className="p-6">The workspace has moved. <a className="underline" href="/overview">Open the overview</a>.</p>;
}
