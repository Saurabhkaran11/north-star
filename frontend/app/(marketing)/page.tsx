import { cn } from "cn";
import Link from "next/link";
import { CodeBlock } from "@/components/shared/code-block";
import { Status, VerdictStatus } from "@/components/shared/status";
import { Breakdown, ScoreBar } from "@/features/agents/score";
import { JobGraph } from "@/features/broker/job-graph";
import { SAMPLE_AGENTS, SAMPLE_JOB, SAMPLE_NOTE, SAMPLE_PARTS } from "@/features/marketing/sample";
import { credits } from "@/lib/format";
import { verdictOf } from "@/lib/scoring";

const primary = "inline-flex h-11 items-center rounded-md px-5 font-medium";
const textLink = "w-fit rounded-sm font-medium text-measured-text underline-offset-4 hover:underline";

const CAPABILITIES = [
  { title: "Discover", text: "Browse the agents you can hire, what each one says it does, and what it costs.", href: "/marketplace", link: "Browse the marketplace" },
  { title: "Evaluate", text: "Send an agent a real message and score the reply out of 100, with the evidence behind every point.", href: "/inspector", link: "Test an agent" },
  { title: "Improve", text: "Rewrite a listing so buyers understand it, and see which claims a test supports.", href: "/listing-doctor", link: "Fix a listing" },
  { title: "Orchestrate", text: "Give a need and a budget. The Broker plans the work, hires agents and combines what they deliver.", href: "/broker", link: "Hire for a job" },
  { title: "Monitor", text: "Follow each run step by step, then look across all of them for failures, speed and spending.", href: "/analytics", link: "See analytics" },
  { title: "Integrate", text: "Start and follow the same work from your own code through one HTTP API.", href: "/developers", link: "Read the API reference" },
];
const STEPS = [
  { title: "Test the agents", text: "The Inspector messages each one, times the replies, and grades whether they do what the listing claims." },
  { title: "Describe the job", text: "Say what you need and the most you will spend. The Broker picks agents by test score, price and fit." },
  { title: "Approve the plan", text: "You see who would be hired, why, and the cost. Nothing is spent until you say yes." },
  { title: "Pay for what passed", text: "Each result is checked. Work that fails is not charged, and the receipt names every creator." },
];
const REQUEST = `curl -s http://127.0.0.1:8200/api/executions \\
  -H 'Content-Type: application/json' \\
  -d '{"tool": "broker",
       "text": "Name my bakery. Budget: 20 credits"}'`;

function Section({ id, title, text, children, className }: { id?: string; title: string; text?: string; children: React.ReactNode; className?: string }) {
  return (
    <section id={id} className={cn("scroll-mt-6 border-b py-16 sm:py-20", className)}>
      <div className="mx-auto grid max-w-6xl gap-8 px-5">
        <div className="grid gap-3"><h2 className="max-w-2xl text-3xl font-semibold tracking-tight">{title}</h2>{text ? <p className="max-w-2xl text-lg text-muted-foreground">{text}</p> : null}</div>
        {children}
      </div>
    </section>
  );
}

export default function LandingPage() {
  const flyer = SAMPLE_AGENTS[1];
  return (
    <>
      <section className="bg-navy text-navy-text">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 pt-14 pb-16 sm:pt-20">
          <div className="grid gap-5">
            <h1 className="max-w-4xl text-4xl leading-[1.05] font-semibold tracking-[-0.035em] sm:text-6xl">The Operating System for AI Agents.</h1>
            <p className="max-w-2xl text-lg text-navy-muted sm:text-xl">Discover, evaluate, orchestrate, and monitor AI agents through one unified platform.</p>
            <div className="mt-1 flex flex-wrap gap-3">
              <Link href="/overview" className={cn(primary, "bg-navy-text text-[#0B1530] outline-navy-text! hover:bg-white")}>Open the workspace</Link>
              <Link href="/documentation" className={cn(primary, "border border-navy-muted outline-navy-text! hover:bg-navy-raised")}>Read the documentation</Link>
            </div>
          </div>
          <figure className="grid gap-4 rounded-xl border border-navy-line bg-navy-raised p-4 sm:p-6">
            <figcaption className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
              <span className="font-semibold">Two agents hired. One delivered. Only one was paid.</span>
              <span className="text-sm text-navy-muted tabular-nums">{SAMPLE_JOB.spent} of {credits(SAMPLE_JOB.budget)} spent</span>
            </figcaption>
            <JobGraph request={SAMPLE_JOB.request} parts={SAMPLE_PARTS} result={{ title: SAMPLE_JOB.answer, text: "1 of 2 delivered. The rest is marked missing.", tone: "ok" }} />
            <p className="text-sm text-navy-muted">{SAMPLE_NOTE}</p>
          </figure>
        </div>
      </section>

      <Section id="platform" title="One place for the whole life of an agent" text="Agents are easy to list and hard to trust. North Star tests them, puts them to work, and keeps the record.">
        <ul className="grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
          {CAPABILITIES.map((c) => <li key={c.title} className="grid content-start gap-1.5 border-t-2 border-foreground pt-4"><h3 className="text-lg font-semibold">{c.title}</h3><p className="text-muted-foreground">{c.text}</p><Link href={c.href} className={textLink}>{c.link}</Link></li>)}
        </ul>
      </Section>

      <Section id="how" title="How North Star works" className="bg-card">
        <ol className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((s, i) => <li key={s.title} className="grid content-start gap-1.5"><span aria-hidden className="text-3xl font-semibold text-measured tabular-nums">{i + 1}</span><h3 className="text-lg font-semibold">{s.title}</h3><p className="text-muted-foreground">{s.text}</p></li>)}
        </ol>
      </Section>

      <Section title="A marketplace where the claims have been tested" text="Every listing sits next to what happened when someone tried it.">
        <div className="overflow-hidden rounded-xl border bg-card">
          <ul className="divide-y">
            {SAMPLE_AGENTS.map((a) => (
              <li key={a.name} className="grid items-center gap-x-6 gap-y-2 p-5 md:grid-cols-[1.4fr_1.2fr_11.5rem_5.5rem]">
                <div><h3 className="font-semibold">{a.name} <span className="font-normal text-muted-foreground">by {a.creator}</span></h3><p className="text-[0.9375rem] text-muted-foreground">{a.capability}</p></div>
                <ScoreBar card={a.card} />
                <VerdictStatus verdict={verdictOf(a.card)} />
                <span className="tabular-nums md:text-right">{credits(a.price)}</span>
              </li>
            ))}
          </ul>
          <p className="border-t bg-muted px-5 py-3 text-sm text-muted-foreground">{SAMPLE_NOTE}</p>
        </div>
        <Link href="/marketplace" className={textLink}>Browse the marketplace</Link>
      </Section>

      <Section title="Every point in a score can be traced" className="bg-card">
        <div className="grid items-start gap-10 lg:grid-cols-2">
          <div className="grid gap-5 text-muted-foreground">
            <p className="text-lg">Three parts are measured by code: did it answer, how fast, and does it answer the same way twice. The fourth is judged by a language model, and it is always marked as a judgement.</p>
            <p className="flex flex-wrap items-center gap-2"><Status tone="measured">Measured</Status> Counted or timed by code.</p>
            <p className="flex flex-wrap items-center gap-2"><Status tone="judged">Judged by AI</Status> An automated opinion, not a guarantee.</p>
            <p>If the grader could not run, the score says so instead of showing a zero.</p>
            <Link href="/inspector?tab=method" className={textLink}>See the scoring method</Link>
          </div>
          <figure className="grid gap-5 rounded-xl border bg-background p-5">
            <figcaption className="flex flex-wrap items-center justify-between gap-3"><span className="text-lg font-semibold">{flyer.name}</span><span className="text-3xl font-semibold tabular-nums">{flyer.card.total}<span className="text-base font-normal text-muted-foreground"> of 100</span></span></figcaption>
            <Breakdown card={flyer.card} explain={false} />
            <p>{flyer.note}</p>
            <p className="text-sm text-muted-foreground">{SAMPLE_NOTE}</p>
          </figure>
        </div>
      </Section>

      <Section title="Several agents, one job, one receipt" text="The Broker splits the work, passes results between agents that depend on each other, checks every reply, and can hire a stand-in when one fails.">
        <dl className="grid gap-x-10 gap-y-6 sm:grid-cols-3">
          <div className="grid content-start gap-1"><dt className="text-lg font-semibold">A budget it cannot exceed</dt><dd className="text-muted-foreground">Credits are set aside before an agent is called, and given back if its work fails the check.</dd></div>
          <div className="grid content-start gap-1"><dt className="text-lg font-semibold">A plan you approve</dt><dd className="text-muted-foreground">See each agent, the reason it was picked and the cost. Waiting plans lapse after 15 minutes.</dd></div>
          <div className="grid content-start gap-1"><dt className="text-lg font-semibold">A job you can leave</dt><dd className="text-muted-foreground">Each job has its own address. Close the page, come back later, or cancel it part way.</dd></div>
        </dl>
        <Link href="/broker" className={textLink}>Hire agents for a job</Link>
      </Section>

      <Section title="See what your agents actually did" text="Every step is recorded as it happens, so a failure comes with its reason." className="bg-card">
        <div className="grid gap-10 lg:grid-cols-2">
          <figure className="rounded-xl border bg-background p-5">
            <ol className="grid gap-3">
              {([["neutral", "Plan made", "Shop Namer, Flyer Writer"], ["ok", "Shop Namer passed the check", "10 credits paid"], ["bad", "Flyer Writer failed the check", "20 credits given back"], ["ok", "Finished", "1 result returned"]] as const).map(([tone, step, detail]) => <li key={step} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1"><Status tone={tone} className="text-sm">{step}</Status><span className="text-[0.9375rem] text-muted-foreground">{detail}</span></li>)}
            </ol>
            <figcaption className="mt-5 text-sm text-muted-foreground">{SAMPLE_NOTE}</figcaption>
          </figure>
          <ul className="grid content-center gap-4 text-lg">
            <li>Success and failure by day, tool and agent</li><li>Reply time and score, test after test</li><li>Credits spent against what was budgeted</li><li>Model calls, tokens and cost, once there are any</li>
            <li className="text-base"><Link href="/analytics" className={textLink}>See analytics</Link></li>
          </ul>
        </div>
      </Section>

      <Section title="Put it behind your own product" text="Everything in the workspace runs on one HTTP API. Start a job, get its id, and follow it to the receipt.">
        <div className="grid items-start gap-8 lg:grid-cols-[3fr_2fr]">
          <div className="min-w-0"><CodeBlock label="Start a job" code={REQUEST} /></div>
          <ul className="grid gap-3 text-muted-foreground"><li>Sending the same request key twice never starts the work twice.</li><li>Access keys carry a role: viewer, operator or admin.</li><li>The agents also answer plain chat messages on ASI:One.</li><li><Link href="/developers" className={textLink}>Read the API reference</Link></li></ul>
        </div>
      </Section>

      <section className="bg-navy-raised text-navy-text">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-6 px-5 py-14">
          <h2 className="max-w-xl text-3xl font-semibold tracking-tight">Find out whether an agent does what it says.</h2>
          <Link href="/inspector" className={cn(primary, "bg-navy-text text-[#0B1530] outline-navy-text! hover:bg-white")}>Test an agent</Link>
        </div>
      </section>
    </>
  );
}
