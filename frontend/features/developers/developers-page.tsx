"use client";

import { useState } from "react";
import { cn } from "cn";
import { CodeBlock } from "@/components/shared/code-block";
import { CopyButton } from "@/components/shared/copy-button";
import { PageHeader } from "@/components/shared/page-header";
import { Panel } from "@/components/shared/panel";
import { StateStatus, Status } from "@/components/shared/status";
import { DataTable } from "@/components/tables/data-table";
import { Button } from "@/components/ui/button";
import { useSnapshot } from "@/hooks/use-north-star";
import { toolName } from "@/lib/agents";
import type { ToolKey } from "@/types/api";
import Link from "next/link";
import { CHAT_AGENT, ENDPOINTS, ERROR_RESPONSE, ERRORS, examples, MESSAGES, REGISTRY_ENTRY, REGISTRY_FIELDS, RESPONSE, RUN_STATES } from "./reference";

const AGENT: Record<ToolKey, string> = { inspector: "northstar-inspector", doctor: "northstar-listing-doctor", broker: "northstar-broker" };
const LANGUAGES = [{ key: "curl", label: "curl" }, { key: "python", label: "Python" }, { key: "javascript", label: "JavaScript" }] as const;
const code = "font-mono text-[0.8125rem]";

export function DevelopersPage() {
  const { data } = useSnapshot();
  const [language, setLanguage] = useState<(typeof LANGUAGES)[number]["key"]>("curl");
  if (!data) return null;
  const samples = examples(window.location.origin, data.user.auth);
  const addresses = Object.entries(data.agents) as [ToolKey, string][];
  return (
    <>
      <PageHeader title="Developers" description="Put the agents to work from your own code, over HTTP or the agent chat protocol." />
      <Panel title="Start a job and follow it" description={data.user.auth ? "Keep your access key in an environment variable, never in the code." : "This server is not asking for an access key."}>
        <ol className="mb-4 grid max-w-prose list-decimal gap-1 pl-5">
          <li>Send a tool and a message. You get an execution id straight away.</li>
          <li>Read that execution until its state is no longer received or running.</li>
          <li>If the state is awaiting_approval, approve or reject the plan.</li>
        </ol>
        <div role="group" aria-label="Language" className="mb-2 flex gap-1.5">{LANGUAGES.map((l) => <Button key={l.key} size="sm" variant="outline" aria-pressed={language === l.key} className={cn(language === l.key && "border-primary bg-measured-soft text-measured-text")} onClick={() => setLanguage(l.key)}>{l.label}</Button>)}</div>
        <div className="grid gap-4"><CodeBlock label={LANGUAGES.find((l) => l.key === language)!.label} code={samples[language]} />
          <div className="grid gap-4 lg:grid-cols-[3fr_2fr]"><CodeBlock label="Response (shortened)" code={RESPONSE} /><CodeBlock label="Error response" code={ERROR_RESPONSE} /></div></div>
      </Panel>
      <Panel flush title="HTTP endpoints">
        <DataTable label="HTTP endpoints" rows={ENDPOINTS} rowKey={(e) => e.method + e.path} columns={[
          { header: "Endpoint", cell: (e) => <code className={cn(code, "whitespace-nowrap")}><b>{e.method}</b> {e.path}</code> },
          { header: "What it does", cell: (e) => <span className="block min-w-56">{e.text}</span> },
          { header: "Permission", cell: (e) => (e.needs ? <code className={code}>{e.needs}</code> : "None") },
          { header: "Your role", cell: (e) => (!e.needs || data.permissions.includes(e.needs) ? <Status tone="ok">Allowed</Status> : <Status tone="neutral">Not allowed</Status>) },
        ]} />
      </Panel>
      <Panel flush title="Errors" description="Every error has the same shape, and its reply is safe to show to a person.">
        <DataTable label="Errors" rows={ERRORS} rowKey={(e) => e.status} columns={[{ header: "Status", cell: (e) => <b className="tabular-nums">{e.status}</b> }, { header: "When", cell: (e) => <span className="block min-w-48">{e.when}</span> }, { header: "What to do", cell: (e) => <span className="block min-w-48">{e.fix}</span> }]} />
      </Panel>
      <Panel flush title="Run states" description="The value of state in a reply, and the name this workspace shows for it.">
        <DataTable label="Run states" rows={RUN_STATES} rowKey={([state]) => state} columns={[
          { header: "State", cell: ([state]) => <code className={code}>{state}</code> },
          { header: "Shown as", cell: ([state]) => <StateStatus state={state} /> },
          { header: "Meaning", cell: ([, meaning]) => <span className="block min-w-56">{meaning}</span> },
        ]} />
      </Panel>
      <Panel flush title="Message formats" description="The agents take plain text. These are the forms each one understands, over HTTP or chat.">
        <DataTable label="Message formats" rows={MESSAGES} rowKey={(m) => m.agent + m.purpose} columns={[
          { header: "Agent", cell: (m) => <span className="whitespace-nowrap">{m.agent}</span> }, { header: "Purpose", cell: (m) => m.purpose },
          { header: "Message", cell: (m) => <pre className={cn(code, "min-w-64 whitespace-pre-wrap")}>{m.text}</pre> },
          { header: "Copy", cell: (m) => <CopyButton text={m.text} name={`${m.agent}, ${m.purpose}`} /> },
        ]} />
      </Panel>
      <Panel flush title="Agent addresses" description={data.mode === "live" ? "Message these on ASI:One, or from any uAgent that speaks the chat protocol." : "Demo mode runs the agents inside this server. These addresses cannot be reached on ASI:One."}>
        <DataTable label="Agent addresses" rows={addresses} rowKey={([key]) => key} empty="This server did not report any agent address." columns={[
          { header: "Agent", cell: ([key]) => <b>{toolName(AGENT[key])}</b> }, { header: "Address", cell: ([, address]) => <code className={cn(code, "wrap-anywhere")}>{address}</code> }, { header: "Copy", cell: ([key, address]) => <CopyButton text={address} name={`${toolName(AGENT[key])} address`} /> },
        ]} />
      </Panel>
      <Panel title="Add an agent the Broker can hire" description="Any agent that speaks the Agent Chat Protocol can be listed. These steps are for your own server.">
        {data.mode === "live" ? null : <p className="mb-4 text-sm text-warn-text">This is a demo workspace with a fixed set of sample agents. These steps are for your own server.</p>}
        <ol className="mb-4 grid max-w-prose list-decimal gap-2 pl-5">
          <li><b>Make it answer chat messages.</b> Any agent that speaks the Agent Chat Protocol works. The example answers every message; replace its reply with your own work. The repo&apos;s agents/template_agent.py does the same job through northstar.chat.</li>
          <li><b>List it.</b> Copy <code className={code}>data/registry.example.json</code> to <code className={code}>data/registry.json</code> and add an entry. There is no form or API for this. The Broker reads the file for each job, so no restart is needed. An entry that is not valid, or repeats a name or address, is skipped and logged.</li>
          <li><b>Test it.</b> Run the Inspector on its address with the claim from your listing. The Broker can hire an untested agent, but it has no score to prefer it by. <Link href="/inspector" className="font-medium text-measured-text hover:underline">Test an agent</Link></li>
        </ol>
        <h3 className="mb-2 font-medium">Entry fields</h3>
        <DataTable label="Entry fields" rows={REGISTRY_FIELDS} rowKey={([field]) => field} columns={[
          { header: "Field", cell: ([field]) => <code className={code}>{field}</code> },
          { header: "Rule", cell: ([, rule]) => <span className="block min-w-56">{rule}</span> },
        ]} />
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <CodeBlock label="A minimal chat agent (Python)" code={CHAT_AGENT} />
          <CodeBlock label="data/registry.json" code={REGISTRY_ENTRY} />
        </div>
      </Panel>
    </>
  );
}
