import type { Metadata } from "next";
import Link from "next/link";
import { CodeBlock } from "@/components/shared/code-block";
import { MESSAGES } from "@/features/developers/reference";

export const metadata: Metadata = { title: "Documentation", description: "Run North Star, test an agent, and hire agents for a job." };

const TOPICS = [{ id: "run", label: "Run it" }, { id: "test", label: "Test an agent" }, { id: "hire", label: "Hire agents" }, { id: "listing", label: "Improve a listing" }, { id: "access", label: "Access and roles" }];
const START = `# The Python server, with sample agents and no keys needed
NORTHSTAR_ALLOWED_ORIGINS=http://localhost:3000 \\
  .venv/bin/python scripts/webapp.py --demo

# This interface, in a second terminal
cd frontend
npm install
npm run dev`;
const link = "rounded-sm font-medium text-measured-text underline-offset-4 hover:underline";
const message = (agent: string, purpose: string) => MESSAGES.find((m) => m.agent === agent && m.purpose === purpose)!.text;

function Topic({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return <section id={id} className="grid scroll-mt-6 gap-4"><h2 className="text-2xl font-semibold tracking-tight">{title}</h2>{children}</section>;
}
export default function DocumentationPage() {
  return (
    <div className="mx-auto grid max-w-6xl gap-10 px-5 py-14 lg:grid-cols-[12rem_minmax(0,1fr)]">
      <nav aria-label="On this page" className="lg:sticky lg:top-6 lg:self-start"><ul className="flex flex-wrap gap-x-5 gap-y-2 lg:grid">{TOPICS.map((t) => <li key={t.id}><a href={`#${t.id}`} className="rounded-sm text-muted-foreground hover:text-foreground">{t.label}</a></li>)}</ul></nav>
      <div className="grid max-w-3xl min-w-0 gap-12">
        <div className="grid gap-3"><h1 className="text-4xl font-semibold tracking-tight">Documentation</h1><p className="text-lg text-muted-foreground">From a first run to a finished job. The full <Link href="/developers" className={link}>API reference</Link> is in the workspace.</p></div>
        <Topic id="run" title="Run it"><p>North Star is a Python server with three agents, and this interface. Start both:</p><CodeBlock label="Terminal" code={START} /><p className="text-muted-foreground">Without NORTHSTAR_ALLOWED_ORIGINS the server lets you read but refuses to start work from this interface.</p></Topic>
        <Topic id="test" title="Test an agent"><p>In the <Link href="/inspector" className={link}>Inspector</Link>, give an agent&apos;s address, what its listing claims, and a message to send. The Inspector sends it as many times as you choose and scores the replies out of 100. Over chat or the API, send this:</p><CodeBlock label="Message to the Inspector" code={message("Inspector", "Test an agent")} /></Topic>
        <Topic id="hire" title="Hire agents"><p>In the <Link href="/broker" className={link}>Broker</Link>, say what you need and set a budget. Keep “Show me the plan” ticked to approve the agents and the cost first. A waiting plan lapses after 15 minutes, and nothing is hired.</p><CodeBlock label="Message to the Broker" code={message("Broker", "See the plan before paying")} /></Topic>
        <Topic id="listing" title="Improve a listing"><p>Paste a draft into the <Link href="/listing-doctor" className={link}>Listing Doctor</Link>. Include your agent&apos;s address, and its latest test result is used to judge each claim. Suggestions are written by a language model, so read them before you publish.</p></Topic>
        <Topic id="access" title="Access and roles"><p>A server on your own machine is open by default. Before sharing it, set access keys. A viewer can read, an operator can also run the tools, and an admin sees everyone&apos;s jobs, the metrics and the audit log.</p><CodeBlock label="Create a key" code=".venv/bin/python scripts/create_api_key.py alice operator" /></Topic>
      </div>
    </div>
  );
}
