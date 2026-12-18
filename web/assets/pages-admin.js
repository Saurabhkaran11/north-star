// Analytics, Developers, Administration. Each shows only what the server really provides.
import {
  el, store, need, agents, can, RANGES, inRange, mean, num, plural, when, shortAddr,
  badge, table, emptyState, errorState, skeleton, stat, card, linkButton, segmented, field, copyButton,
  download, csv, BANDS,
} from "./core.js";
import { lineChart, stackChart, hbars, buckets } from "./charts.js";
import { demoBanner, toolName } from "./pages-agents.js";

const ui = { range: "all", auditQ: "" };
const secs = x => (new Date(x.updated_at) - new Date(x.created_at)) / 1000;
const pct = (n, d) => (d ? `${num(100 * n / d)}%` : "n/a");

// ---------------------------------------------------------------- Analytics
export function analytics({ rerender }) {
  const d = store.data, ex = need("/api/executions"), hist = need("/api/history");
  const metrics = can("metrics:read") ? need("/api/metrics") : null;
  const body = el("div", "stack");
  body.append(demoBanner());
  const base = { title: "Analytics", lede: "Computed from the executions, evaluations and receipts this server has stored.", crumbs: [], actions: [segmented("Period", RANGES, ui.range, v => { ui.range = v; rerender(); })], body };
  if (ex?.error) { body.append(errorState(ex.error, rerender)); return base; }
  if (!ex || !hist) { body.append(skeleton(true)); return base; }
  const runs = ex.value.executions.filter(x => inRange(x.created_at, ui.range));
  const cards = Object.values(hist.value?.history || {}).flat().filter(c => inRange(c.created_at, ui.range));
  const jobs = d.jobs.filter(j => inRange(j.created_at, ui.range));
  if (!runs.length && !cards.length && !jobs.length) {
    body.append(emptyState("No activity in this period", "Analytics are built from real requests. Run an evaluation or a Broker job, or pick a longer period.", linkButton("Test an agent", "#/inspector", "primary")));
    return base;
  }
  const done = runs.filter(x => ["succeeded", "failed"].includes(x.state)), ok = runs.filter(x => x.state === "succeeded");
  const hires = jobs.flatMap(j => j.hires || []), delivered = hires.filter(h => h.delivered);
  const stats = el("dl", "grid stats");
  stats.append(
    stat("Executions", num(runs.length), `${ok.length} succeeded, ${runs.filter(x => x.state === "failed").length} failed`),
    stat("Success rate", pct(ok.length, done.length), "of executions that finished"),
    stat("Median duration", done.length ? [num([...done].map(secs).sort((a, b) => a - b)[Math.floor(done.length / 2)], 1), el("small", {}, " s")] : "n/a", "finished executions"),
    stat("Evaluations", num(cards.length), cards.length ? `average score ${num(mean(cards.map(c => c.total)))}` : "none in this period"),
    stat("Hires delivered", pct(delivered.length, hires.length), `${delivered.length} of ${hires.length} hires passed the check`),
    stat("Credits spent", num(jobs.reduce((s, j) => s + j.spent, 0)), `of ${num(jobs.reduce((s, j) => s + j.budget, 0))} budgeted`));
  body.append(stats);

  const perDay = buckets(runs).map(g => ({ x: g.x, title: g.title, ok: g.items.filter(x => x.state === "succeeded").length, bad: g.items.filter(x => x.state === "failed").length, other: g.items.filter(x => !["succeeded", "failed"].includes(x.state)).length }));
  const tools = [...new Set(runs.map(x => x.agent))].map(a => { const mine = runs.filter(x => x.agent === a), fin = mine.filter(x => ["succeeded", "failed"].includes(x.state)); return { a, n: mine.length, ok: mine.filter(x => x.state === "succeeded").length, fin: fin.length, avg: mean(fin.map(secs)) }; });
  body.append(el("div", "grid two",
    card("Executions per day", stackChart(perDay, { label: "Executions by day" })),
    el("section", "card flush", el("div", "card-head", el("h2", {}, "By tool")), table({ label: "Executions by tool", pageSize: 0, empty: "No executions in this period.", columns: [
      { label: "Tool", cell: t => toolName(t.a) }, { label: "Executions", num: true, cell: t => t.n }, { label: "Success rate", num: true, cell: t => pct(t.ok, t.fin) }, { label: "Average duration", num: true, cell: t => (t.avg == null ? "n/a" : `${num(t.avg, 1)}s`) }], rows: tools }))));

  const verdicts = BANDS.map(b => ({ label: b.label, value: cards.filter(c => c.graded !== false && c.total >= b.min && c.total < (b.min === 70 ? 101 : b.min === 40 ? 70 : 40)).length }));
  verdicts.push({ label: "Quality not graded", value: cards.filter(c => c.graded === false).length });
  const latency = buckets(cards.filter(c => c.median_latency_s != null)).map(g => ({ x: g.x, title: g.title, y: mean(g.items.map(c => c.median_latency_s)) }));
  body.append(el("div", "grid two",
    card("Evaluation verdicts", cards.length ? hbars(verdicts) : el("p", "muted small", "No evaluations in this period.")),
    card("Agent reply time", el("p", "muted small", "Average of each day's median reply times, in seconds."), lineChart(latency, { label: "Average reply time by day", unit: "s" }))));

  const spend = new Map();
  for (const h of delivered) spend.set(h.name, (spend.get(h.name) || 0) + h.price);
  const spendRows = [...spend.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([label, value]) => ({ label, value }));
  const scoreByDay = buckets(cards).map(g => ({ x: g.x, title: g.title, y: mean(g.items.map(c => c.total)) }));
  body.append(el("div", "grid two",
    card("Credits paid, by agent", spendRows.length ? hbars(spendRows, { unit: " cr" }) : el("p", "muted small", "No credits were paid in this period.")),
    card("Average evaluation score", lineChart(scoreByDay, { label: "Average evaluation score by day", max: 100 }))));

  if (metrics?.value) {
    const m = metrics.value, timings = Object.entries(m.timings || {}).map(([name, t]) => ({ name, ...t }));
    body.append(card("Language model usage", el("p", "muted small", "Counted by this server process since it last started. Agents running as separate processes keep their own counts."),
      el("dl", "grid stats", stat("Model calls", num(m.llm.calls), `${num(m.llm.failed)} failed`), stat("Input tokens", num(m.llm.input_tokens)), stat("Output tokens", num(m.llm.output_tokens)), stat("Estimated cost", `$${num(m.llm.cost_usd, 4)}`, "from published prices")),
      timings.length ? table({ label: "Timings", pageSize: 8, columns: [{ label: "Measurement", cell: t => el("code", {}, t.name) }, { label: "Count", num: true, cell: t => t.count }, { label: "Median", num: true, cell: t => `${t.p50_s}s` }, { label: "95th percentile", num: true, cell: t => `${t.p95_s}s` }, { label: "Slowest", num: true, cell: t => `${t.max_s}s` }], rows: timings }) : null));
  }
  return base;
}

// ---------------------------------------------------------------- Developers
const FORMATS = [
  ["Inspector", "Test an agent", "agent1q…\nclaim: Summarises any text in 3 bullet points\nruns: 2\nprompt: Summarise in 3 bullets: The council voted 6-3 to add bike lanes."],
  ["Inspector", "Let it write the tests", "agent1q…\nclaim: Summarises any text in 3 bullet points\ncases: 2"],
  ["Inspector", "Past results", "history agent1q…"],
  ["Listing Doctor", "Rewrite a listing", "Title: Best AI helper\nDescription: Does everything instantly.\nPrice: 10 credits"],
  ["Listing Doctor", "Saved versions", "versions agent1q…"],
  ["Broker", "Hire for a job", "Launch my winter pop-up shop: a name, flyer text and an opening-week plan. Budget: 40 credits"],
  ["Broker", "Answer a plan that needs approval", "approve p_1a2b3c4d"],
];
const ENDPOINTS = [
  ["GET", "/healthz", "none", "Whether the server and its storage are up."],
  ["GET", "/api/data", "data:read", "Agents, scorecards, receipts, the registry and your permissions."],
  ["POST", "/api/ask", "agent:ask", "Send {\"tool\": \"inspector\" | \"doctor\" | \"broker\", \"text\": \"…\"} and wait for the reply."],
  ["POST", "/api/executions", "agent:ask", "Start the same work and get its id at once. Send an optional \"key\": repeating it returns the first run instead of starting another."],
  ["GET", "/api/executions/{id}", "data:read", "State, steps, result, receipt, scorecard and credit ledger of one run."],
  ["POST", "/api/executions/{id}/approve", "agent:ask", "Hire the agents in a plan that is waiting. Use /reject to turn it down."],
  ["POST", "/api/executions/{id}/cancel", "job:cancel", "Stop a run. Credits set aside are given back."],
  ["GET", "/api/executions", "data:read", "The latest 100 executions you may see."],
  ["GET", "/api/history", "data:read", "Up to 20 past evaluations per agent."],
  ["GET", "/api/metrics", "metrics:read", "Counters, timings and model usage for this process."],
  ["GET", "/api/audit", "audit:read", "The latest 200 audit events."],
];
export function developers() {
  const d = store.data, origin = location.origin;
  const body = el("div", "stack");
  body.append(demoBanner());
  const rows = Object.entries(d.agents || {}).map(([name, address]) => ({ name, address }));
  body.append(el("section", "card flush", el("div", "card-head", el("h2", {}, "Agent addresses"), el("p", "muted small", d.mode === "live" ? "Message these on ASI:One or from any uAgent that speaks the chat protocol." : "Demo mode runs the agents inside this server. These addresses are not reachable on ASI:One.")),
    table({ label: "North Star agent addresses", pageSize: 0, empty: "This server did not report any agent address.", columns: [
      { label: "Agent", cell: r => el("b", {}, r.name[0].toUpperCase() + r.name.slice(1).replace("doctor", "Listing Doctor")) }, { label: "Address", cell: r => el("code", {}, r.address) }, { label: "Copy", cell: r => copyButton("Copy", r.address) }], rows })));
  body.append(el("section", "card flush", el("div", "card-head", el("h2", {}, "Message formats"), el("p", "muted small", "The agents take plain chat messages. These are the forms each one understands.")),
    table({ label: "Message formats", pageSize: 0, columns: [{ label: "Agent", cell: f => f[0] }, { label: "Purpose", cell: f => f[1] }, { label: "Message", cell: f => el("pre", { style: "margin:0;white-space:pre-wrap;font:inherit" }, el("code", {}, f[2])) }, { label: "Copy", cell: f => copyButton("Copy", f[2]) }], rows: FORMATS })));
  body.append(el("section", "card flush", el("div", "card-head", el("h2", {}, "HTTP API"), el("p", "muted small", d.user?.auth ? "Send your access key as an Authorization: Bearer header." : "This server is not asking for an access key.")),
    table({ label: "HTTP endpoints", pageSize: 0, columns: [{ label: "Method", cell: e => badge(e[0], "plain") }, { label: "Path", cell: e => el("code", {}, e[1]) }, { label: "Needs", cell: e => (e[2] === "none" ? "nothing" : el("code", {}, e[2])) },
      { label: "Returns", cell: e => el("span", "wrap", e[3]) }, { label: "You", cell: e => (e[2] === "none" || can(e[2]) ? badge("Allowed", "pass") : badge("Not allowed", "")) }], rows: ENDPOINTS })));
  const curl = `curl -s ${origin}/api/ask \\\n  -H 'Content-Type: application/json' \\\n${d.user?.auth ? "  -H 'Authorization: Bearer YOUR_KEY' \\\n" : ""}  -d '{"tool": "broker", "text": "Name my bakery. Budget: 20 credits"}'`;
  body.append(card("Try it from a terminal", el("pre", { style: "margin:0;white-space:pre-wrap;overflow-wrap:anywhere", tabIndex: 0 }, el("code", {}, curl)), el("div", "row", copyButton("Copy command", curl))));
  return { title: "Developers", lede: "Addresses, message formats and the HTTP API this page itself uses.", crumbs: [], body };
}

// ---------------------------------------------------------------- Administration
export function admin({ rerender }) {
  const d = store.data;
  const body = el("div", "stack");
  if (!can("audit:read")) return { title: "Administration", crumbs: [], body: emptyState("Administrators only", "Your role does not include the audit log or access settings.") };
  body.append(demoBanner());
  const audit = need("/api/audit"), metrics = need("/api/metrics");
  const facts = el("dl", "kv");
  facts.append(el("dt", {}, "Signed in as"), el("dd", {}, d.user.id || "local user"), el("dt", {}, "Role"), el("dd", {}, d.user.role), el("dt", {}, "Access keys"), el("dd", {}, d.user.auth ? "Required for every request" : "Not required. Anyone who can reach this server is an administrator."), el("dt", {}, "Mode"), el("dd", {}, d.mode === "live" ? "Live agents" : "Demo data"));
  const perms = [...new Set(Object.values(d.roles || {}).flat())].sort();
  body.append(el("div", "grid two", card("This workspace", facts, d.user.auth ? null : el("p", "banner", "Set access keys before exposing this server beyond your own machine.")),
    el("section", "card flush", el("div", "card-head", el("h2", {}, "Roles and permissions"), el("p", "muted small", "Fixed by the server. Roles cannot be edited here.")),
      table({ label: "What each role may do", pageSize: 0, columns: [{ label: "Permission", cell: p => el("code", {}, p) }, ...Object.keys(d.roles || {}).map(role => ({ label: role[0].toUpperCase() + role.slice(1), cell: p => (d.roles[role].includes(p) ? badge("Yes", "pass") : el("span", "muted", "No")) }))], rows: perms }))));
  body.append(card("Users and access keys", el("p", {}, "There is no API for creating or revoking keys, so this page has no buttons for it. An administrator with shell access manages them:"),
    el("ol", {}, el("li", {}, "Generate a long random key and keep it secret."), el("li", {}, "Add user:role:sha256-of-the-key to the NORTHSTAR_API_KEYS setting (see docs/DEPLOYMENT.md). Only the hash is stored."), el("li", {}, "Restart the web app. Remove the entry and restart to revoke.")),
    el("p", "muted small", "Billing, workspaces and single sign-on are not implemented.")));
  if (metrics?.value) {
    const rows = Object.entries(metrics.value.agents || {}).map(([a, v]) => ({ a, ...v }));
    body.append(el("section", "card flush", el("div", "card-head", el("h2", {}, "Usage since this server started")), table({ label: "Requests by agent", pageSize: 0, empty: "No requests counted yet.", columns: [{ label: "Agent", cell: r => toolName(r.a) }, { label: "Requests", num: true, cell: r => num(r.requests) }, { label: "Failed", num: true, cell: r => num(r.failed) }, { label: "Failure rate", num: true, cell: r => `${num(100 * r.failure_rate, 1)}%` }], rows })));
  }
  const events = audit?.value?.events || [];
  const search = el("input", { type: "search", value: ui.auditQ, placeholder: "Actor, action or outcome" });
  const out = el("div");
  const shown = () => events.filter(e => !ui.auditQ || JSON.stringify(e).toLowerCase().includes(ui.auditQ.toLowerCase()));
  const draw = () => out.replaceChildren(table({ label: "Audit log", pageSize: 15, sortBy: "When", empty: "No audit event matches.", columns: [
    { label: "When", sort: e => e.at, cell: e => when(e.at) }, { label: "Actor", cell: e => el("span", "wrap", (e.actor || "").startsWith("agent1") ? shortAddr(e.actor) : e.actor || "unknown") },
    { label: "Action", sort: e => e.action, cell: e => el("code", {}, e.action) }, { label: "Target", cell: e => el("span", "wrap", e.target || "") },
    { label: "Outcome", cell: e => (e.outcome === "ok" ? badge("ok", "pass") : badge(e.outcome || "unknown", /denied|unauth|reject|fail/.test(e.action + e.outcome) ? "fail" : "warn")) }], rows: shown() }));
  search.addEventListener("input", () => { ui.auditQ = search.value; draw(); });
  const section = el("section", "stack", el("h2", {}, "Audit log"));
  if (audit?.error) section.append(errorState(audit.error, rerender));
  else if (!audit) section.append(skeleton());
  else if (!events.length) section.append(emptyState("No audit events yet", "Sign-in failures, refused requests and accepted requests are recorded here."));
  else { draw(); section.append(el("div", "toolbar", field("Search the audit log", search, { cls: "search" }), el("button", { class: "btn", type: "button", onclick: () => download("north-star-audit.csv", csv([["at", "actor", "action", "target", "outcome"], ...shown().map(e => [e.at, e.actor, e.action, e.target, e.outcome])]), "text/csv") }, "Export (CSV)")), el("p", "muted small", `The latest ${plural(events.length, "event")}. The server returns at most 200.`), out); }
  body.append(section);
  return { title: "Administration", lede: "Who can do what, and what has been done.", crumbs: [], body };
}
