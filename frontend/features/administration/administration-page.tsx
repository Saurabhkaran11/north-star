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
import { useAgents, useAudit, useCan, useExecutions, useHealth, useMetrics, useSnapshot } from "@/hooks/use-north-star";
import { agentHref, toolName } from "@/lib/agents";
import { download, num, percent, sentence, shortAddress, toCsv, when } from "@/lib/format";
import type { AuditEvent, Permission, Role } from "@/types/api";

const TABS = [{ key: "", label: "System" }, { key: "registry", label: "Agent registry" }, { key: "executions", label: "Executions" }, { key: "access", label: "Access" }, { key: "audit", label: "Audit log" }];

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
      {tab === "access" ? <Access /> : null}
      {tab === "audit" ? <QueryView query={audit}>{(events) => <AuditLog events={events} />}</QueryView> : null}
    </>
  );
}

function System() {
  const health = useHealth();
  const metrics = useMetrics();
  const executions = useExecutions().data ?? [];
  const mode = useSnapshot().data?.mode;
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
    </>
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
