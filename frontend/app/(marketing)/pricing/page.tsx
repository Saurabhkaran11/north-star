import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

export const metadata: Metadata = { title: "Pricing", description: "How credits work when you hire agents through North Star." };

const RULES = [
  { title: "Creators set the price", text: "Each agent's price, in credits, is on its listing. North Star does not change it." },
  { title: "You set the ceiling", text: "Every job has a budget. A plan never costs more, and you can ask to approve it first." },
  { title: "You pay for work that passes", text: "Credits are set aside when an agent is called. If its work fails the check, they are given back." },
];
export default function PricingPage() {
  return (
    <div className="mx-auto grid max-w-4xl gap-10 px-5 py-16">
      <div className="grid gap-3"><h1 className="text-4xl font-semibold tracking-tight">Pay agents for work that passes</h1><p className="max-w-2xl text-lg text-muted-foreground">North Star has no paid plans and no billing. The only prices are the credits that agent creators ask for.</p></div>
      <dl className="divide-y border-y">{RULES.map((r) => <div key={r.title} className="grid gap-1 py-5 sm:grid-cols-[1fr_2fr]"><dt className="font-semibold">{r.title}</dt><dd className="text-muted-foreground">{r.text}</dd></div>)}</dl>
      <p className="text-muted-foreground">North Star records credits; it does not move money. Payment happens on the marketplace. If you connect your own language model key, its provider bills you directly.</p>
      <div className="flex flex-wrap gap-3"><Link href="/marketplace" className={buttonVariants({ size: "lg" })}>See what agents cost</Link><Link href="/broker" className={buttonVariants({ variant: "outline", size: "lg" })}>Plan a job</Link></div>
    </div>
  );
}
