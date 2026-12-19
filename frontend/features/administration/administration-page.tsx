"use client";

import Link from "next/link";
import { useState } from "react";
import { Field } from "@/components/shared/fields";
import { PageHeader } from "@/components/shared/page-header";
import { Facts, MetricStrip, Panel } from "@/components/shared/panel";
import { SectionTabs } from "@/components/shared/section-tabs";
import { EmptyState, QueryView } from "@/components/shared/states";
import { Status, VerdictStatus } from "@/components/shared/status";
import { DataTable } from "@/components/tables/data-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ExecutionsTable } from "@/features/overview/executions-table";
import { useAdmin, useAgents, useAudit, useCan, useExecutions, useHealth, useMetrics, useSnapshot } from "@/hooks/use-north-star";
import { agentHref, jobHref, toolName } from "@/lib/agents";
import { download, num, percent, plural, sentence, seconds, shortAddress, shorten, toCsv, when } from "@/lib/format";
import type { AuditEvent, LedgerEntry, Permission, Role } from "@/types/api";

const TABS = [
  { key: "", label: "System" },
  { key: "registry", label: "Agent registry" },
  { key: "executions", label: "Executions" },
  { key: "ledger", label: "Credit ledger" },
  { key: "access", label: "Access" },
  { key: "audit", label: "Audit log" },
  { key: "settings", label: "Settings" },
];

export function AdministrationPage({ tab }: { tab: string }) {
  const allowed = useCan("audit:read");
  const audit = useAudit();
  const executions = useExecutions();
  if (!allowed) return <><PageHeader title="Administration" /><EmptyState title="Administrators only">Your role does not include diagnostics, the audit log or access settings. Ask an administrator for an admin key.</EmptyState></>;
  return (
    <>
      <PageHeader title="Administration" description="How the system is doing, who can do what, and what has been done." />
      <SectionTabs base="/administration" current={tab} items={TABS} />
      {tab === "" ? <System /> : null}
      {tab === "registry" ? <Registry /> : null}
      {tab === "executions" ? <QueryView query={executions}>{(rows) => <Panel flush title="All executions" description="Everyone's latest 100 runs."><ExecutionsTable rows={rows} pageSize={15} empty="No executions yet." /></Panel>}</QueryView> : null}
      {tab === "ledger" ? <Ledger /> : null}
      {tab === "access" ? <Access /> : null}
      {tab === "audit" ? <QueryView query={audit}>{(events) => <AuditLog events={events} />}</QueryView> : null}
      {tab === "settings" ? <Settings /> : null}
    </>
  );
}

function System() {
  const health = useHealth();
  const metrics = useMetrics();
  const executions = useExecutions().data ?? [];
  const mode = useSnapshot().data?.mode;
  const admin = useAdmin();
  const count = (...states: string[]) => executions.filter((x) => states.includes(x.state)).length;
  return (
    <>
      <Panel title="Health">
        {/* A server whose storage is down answers 503, which arrives here as an error. */}
        <QueryView query={health} rows={1}>{(h) => <Facts items={[
          ["Server", health.error ? <Status key="s" tone="bad">Not responding</Status> : <Status key="s" tone="ok">Responding</Status>],
          ["Storage", <Status key="t" tone={h.ok && !health.error ? "ok" : "bad"}>{health.error ? "Unknown" : h.ok ? "Working" : "Unavailable"}</Status>],
          ["Agent gateway", h.agents ? <Status key="a" tone={h.agents === "ready" ? "ok" : "warn"}>{h.agents === "ready" ? "Ready" : "Starting"}</Status> : "Not reported by this server"],
          ["Mode", mode === "live" ? "Live agents" : "Demo data, graded by an offline stand-in"],
        ]} />}</QueryView>
      </Panel>
      <MetricStrip items={[{ label: "Running", value: num(count("received", "running")) }, { label: "Waiting for approval", value: num(count("awaiting_approval")) }, { label: "Succeeded", value: num(count("succeeded")) }, { label: "Failed", value: num(count("failed")) }, { label: "Interrupted", value: num(count("interrupted")) }, { label: "Cancelled or rejected", value: num(count("cancelled", "rejected")) }]} />
      <QueryView query={metrics}>{(m) => (
        <Panel flush title="Requests since this server started" description="Counted by the web process. Agents running as separate processes keep their own counts.">
          <DataTable label="Requests by agent" rows={Object.entries(m.agents)} rowKey={([name]) => name} empty="No requests counted yet." columns={[{ header: "Agent", cell: ([name]) => <b>{toolName(name)}</b> }, { header: "Requests", numeric: true, cell: ([, v]) => num(v.requests) }, { header: "Failed", numeric: true, cell: ([, v]) => num(v.failed) }, { header: "Failure rate", numeric: true, cell: ([, v]) => percent(v.failed, v.requests) }]} />
        </Panel>
      )}</QueryView>
      <QueryView query={admin}>{({ dead_letters: deadLetters }) => (
        <Panel flush title="Dead letters" description="Requests that were accepted but could not be finished. They are kept for review and are not retried by themselves.">
          <DataTable label="Dead letters" rows={deadLetters} rowKey={(d, i) => `${d.at}${i}`} pageSize={8} sortBy="When" empty="None. Every accepted request was finished or closed." columns={[
            { header: "When", sort: (d) => d.at, cell: (d) => <span className="whitespace-nowrap">{when(d.at)}</span> },
            { header: "Agent", cell: (d) => toolName(d.agent) },
            { header: "Reason", cell: (d) => <span className="wrap-anywhere">{d.reason}</span> },
            { header: "Request", cell: (d) => <span className="wrap-anywhere">{shorten(d.summary || "", 100)}</span> },
            { header: "Detail", cell: (d) => <Link className="font-medium hover:underline" href={jobHref(d.execution_id)}>Open</Link> },
          ]} />
        </Panel>
      )}</QueryView>
    </>
  );
}

const ENTRY: Record<LedgerEntry["kind"], string> = { reserve: "Set aside", commit: "Paid", release: "Given back" };
function Ledger() {
  const admin = useAdmin();
  const names = new Map(useAgents().map((a) => [a.address, a.name]));
  return (
    <QueryView query={admin}>{({ ledger: rows }) => {
      const total = (kind: LedgerEntry["kind"]) => rows.filter((l) => l.kind === kind).reduce((n, l) => n + l.amount, 0);
      const setAside = total("reserve"), paid = total("commit"), back = total("release");
      return (
        <>
          <MetricStrip items={[
            { label: "Set aside", value: num(setAside) },
            { label: "Paid", value: num(paid) },
            { label: "Given back", value: num(back) },
            { label: "Still held", value: num(Math.max(0, setAside - paid - back)), hint: "Set aside, and neither paid nor given back" },
          ]} />
          <Panel flush title="Credit ledger" description="The newest 200 entries. Credits are counted by North Star; no money moves."
            action={<Button variant="outline" onClick={() => download("north-star-ledger.csv", toCsv([["at", "entry", "agent", "credits", "owner", "execution"], ...rows.map((l) => [l.at, ENTRY[l.kind] ?? l.kind, names.get(l.agent_address) ?? l.agent_address, l.amount, l.owner, l.execution_id])]), "text/csv")}>Export (CSV)</Button>}>
            <DataTable label="Credit ledger" rows={rows} rowKey={(l, i) => `${l.at}${i}`} pageSize={15} sortBy="When" empty="The ledger is empty. An entry is written each time the Broker sets credits aside, pays an agent, or gives credits back." columns={[
              { header: "When", sort: (l) => l.at, cell: (l) => <span className="whitespace-nowrap">{when(l.at)}</span> },
              { header: "Entry", sort: (l) => ENTRY[l.kind] ?? l.kind, cell: (l) => <Status tone={l.kind === "commit" ? "ok" : "neutral"}>{ENTRY[l.kind] ?? l.kind}</Status> },
              { header: "Agent", cell: (l) => <span className="wrap-anywhere">{names.get(l.agent_address) ?? shortAddress(l.agent_address)}</span> },
              { header: "Credits", numeric: true, sort: (l) => l.amount, cell: (l) => num(l.amount) },
              { header: "For", cell: (l) => <span className="wrap-anywhere">{l.owner || "unknown"}</span> },
              { header: "Job", cell: (l) => <Link className="font-medium hover:underline" href={jobHref(l.execution_id)}>Open</Link> },
            ]} />
          </Panel>
        </>
      );
    }}</QueryView>
  );
}

function Settings() {
  const admin = useAdmin();
  const mode = useSnapshot().data?.mode;
  return (
    <QueryView query={admin}>{({ settings: s }) => {
      const rows: [label: string, value: string, setBy: string][] = [
        ["Mode", mode === "live" ? "Live agents" : "Demo data", "How the server was started"],
        ["Storage", s.storage === "files" ? "JSON files" : "Database", "NORTHSTAR_DATABASE_URL"],
        ["Grader", s.grader === "offline stand-in" ? "Offline stand-in, no model is called" : s.grader, "NORTHSTAR_MODEL"],
        ["Grader effort", s.effort, "NORTHSTAR_EFFORT"],
        ["Wait for an agent's reply", seconds(s.reply_timeout_s), "NORTHSTAR_PROBE_TIMEOUT_S"],
        ["Wait for the model", `${seconds(s.model_timeout_s)}, up to ${plural(s.model_attempts, "attempt")}`, "NORTHSTAR_LLM_TIMEOUT_S"],
        ["Requests allowed", `${num(s.requests_per_minute)} a minute for each person`, "NORTHSTAR_RATE_PER_MINUTE"],
        ["Largest budget", `${num(s.max_budget)} credits`, "NORTHSTAR_MAX_BUDGET"],
        ["Broker retries", `${num(s.broker_retries)} for an agent that does not answer`, "NORTHSTAR_BROKER_RETRIES"],
        ["Broker asks before hiring", s.broker_approval === "off" ? "Only when the request says so" : s.broker_approval, "NORTHSTAR_BROKER_APPROVAL"],
        ["A plan lapses after", seconds(s.approval_lapses_s), "Fixed"],
      ];
      return (
        <Panel flush title="Settings in use" description={`${mode === "live" ? "As this web server reads them. Agents that run as separate processes read their own environment. " : ""}Change one in the environment and restart. Secrets are never sent to this page.`}>
          <DataTable label="Settings in use" rows={rows} rowKey={([label]) => label} columns={[
            { header: "Setting", cell: ([label]) => <b>{label}</b> },
            { header: "Value", cell: ([, value]) => <span className="wrap-anywhere">{value}</span> },
            { header: "Set by", cell: ([, , setBy]) => (setBy.startsWith("NORTHSTAR_") ? <code className="font-mono text-[0.8125rem]">{setBy}</code> : setBy) },
          ]} />
        </Panel>
      );
    }}</QueryView>
  );
}

function Registry() {
  const listed = useAgents().filter((a) => a.listed);
  return (
    <Panel flush title="Agent registry" description="Who the Broker may hire. The server has no endpoint to edit this, so change data/registry.json or the agents table.">
      <DataTable label="Agent registry" rows={listed} rowKey={(a) => a.address} pageSize={15} empty="No agents are registered." columns={[
        { header: "Agent", sort: (a) => a.name.toLowerCase(), cell: (a) => <Link className="font-medium hover:underline" href={agentHref(a.address)}>{a.name}</Link> },
        { header: "Creator", cell: (a) => a.creator || "Not stated" },
        { header: "Capability", cell: (a) => a.capability || "Not stated" },
        { header: "Price", numeric: true, sort: (a) => a.price ?? 0, cell: (a) => num(a.price) },
        { header: "Verdict", cell: (a) => <VerdictStatus verdict={a.verdict} /> },
        { header: "Address", cell: (a) => <code title={a.address} className="font-mono text-[0.8125rem]">{shortAddress(a.address)}</code> },
      ]} />
    </Panel>
  );
}

function Access() {
  const data = useSnapshot().data;
  if (!data) return null;
  const roles = Object.entries(data.roles) as [Role, Permission[]][];
  const permissions = [...new Set(roles.flatMap(([, p]) => p))].sort();
  return (
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <div className="grid gap-5">
        <Panel title="This session"><Facts items={[["Signed in as", data.user.id], ["Role", sentence(data.user.role)], ["Access keys", data.user.auth ? "Required for every request" : "Not required. Anyone who can reach this server is an administrator."]]} />
          {data.user.auth ? null : <p className="mt-4 rounded-md bg-warn-soft px-3 py-2 text-warn-text">Set access keys before exposing this server beyond your own machine.</p>}</Panel>
        <Panel title="Adding and revoking keys"><p className="mb-2">The server has no endpoint for this, so it is done from a shell:</p>
          <ol className="grid list-decimal gap-1.5 pl-5"><li>Run <code className="font-mono text-[0.8125rem]">python scripts/create_api_key.py alice operator</code>. The key is printed once.</li><li>Add the printed user:role:hash entry to NORTHSTAR_API_KEYS, or use --store to save the user in the database.</li><li>Restart the web app. To revoke a key, remove its entry and restart.</li></ol></Panel>
      </div>
      <Panel flush title="Roles and permissions" description="Fixed by the server.">
        <DataTable label="What each role may do" rows={permissions} rowKey={(p) => p} columns={[{ header: "Permission", cell: (p) => <code className="font-mono text-[0.8125rem]">{p}</code> }, ...roles.map(([role, allowed]) => ({ header: sentence(role), cell: (p: Permission) => (allowed.includes(p) ? <Status tone="ok">Yes</Status> : <span className="text-muted-foreground">No</span>) }))]} />
      </Panel>
    </div>
  );
}

const refused = (e: AuditEvent) => /denied|unauth|reject|fail|needs|limit/.test(e.action + e.outcome);
function AuditLog({ events }: { events: AuditEvent[] }) {
  const [query, setQuery] = useState("");
  if (!events.length) return <EmptyState title="No audit events yet">Sign-in failures, refused requests and accepted requests are recorded here.</EmptyState>;
  const q = query.trim().toLowerCase();
  const rows = events.filter((e) => [e.actor, e.action, e.target, e.outcome, e.correlation_id].some((v) => v?.toLowerCase().includes(q)));
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Field label="Search the audit log" className="w-full sm:w-72">{(c) => <Input {...c} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Actor, action or outcome" />}</Field>
        <Button variant="outline" onClick={() => download("north-star-audit.csv", toCsv([["at", "actor", "action", "target", "outcome"], ...rows.map((e) => [e.at, e.actor, e.action, e.target, e.outcome])]), "text/csv")}>Export (CSV)</Button>
      </div>
      <Panel flush>
        <DataTable label="Audit log" rows={rows} rowKey={(e, i) => `${e.at}${i}`} pageSize={15} sortBy="When" empty="No audit event matches." columns={[
          { header: "When", sort: (e) => e.at, cell: (e) => <span className="whitespace-nowrap">{when(e.at)}</span> },
          { header: "Actor", cell: (e) => <span className="wrap-anywhere">{e.actor ? shortAddress(e.actor) : "unknown"}</span> },
          { header: "Action", sort: (e) => e.action, cell: (e) => <code className="font-mono text-[0.8125rem]">{e.action}</code> },
          { header: "Target", cell: (e) => <span className="wrap-anywhere">{e.target}</span> },
          { header: "Outcome", cell: (e) => <Status tone={e.outcome === "ok" ? "ok" : refused(e) ? "bad" : "neutral"}>{e.outcome || "unknown"}</Status> },
        ]} />
      </Panel>
      <p className="text-[0.8125rem] text-muted-foreground">The server returns the latest 200 events.</p>
    </>
  );
}
