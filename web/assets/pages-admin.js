// Analytics and Administration. Each shows only what the server really provides.
import {
  el, store, need, agents, agentName, can, RANGES, inRange, mean, num, secs, plural, when, shortAddr, metrics as keyFigures, scoreLine,
  badge, stateBadge, table, emptyState, errorState, skeleton, stat, card, linkButton, segmented, field,
  download, csv, BANDS,
} from "./core.js";
import { lineChart, stackChart, hbars, sparkline, buckets } from "./charts.js";
import { toolName, took, median } from "./pages-agents.js";
import { tabs } from "./pages-tools.js";

const ui = { range: "all", tool: "", agent: "", auditQ: "", auditOnly: "" };
const pct = (n, d) => (d ? `${num(100 * n / d)}%` : "n/a");
/** For the large figures, where "under 0.1s" would wrap. */
const brief = s => secs(s).replace("under ", "< ");
const ended = x => ["succeeded", "failed"].includes(x.state);

// ---------------------------------------------------------------- Analytics
/** How the language model and the agents behaved, as this process counted it. */
function processCard(m) {
  const names = { agent_call_seconds: "Messages to hired or tested agents" };
  const rows = Object.entries(m.timings || {}).filter(([k]) => !k.startsWith("span_")).map(([k, t]) => ({ ...t, name: names[k] || (k.startsWith("request_seconds") ? `Requests to the ${toolName(k.match(/agent=([\w-]+)/)?.[1] || "")}` : k.replace(/_/g, " ")) }));
  return el("section", "card flush", el("div", "card-head", el("h2", {}, "Model usage and speed"), el("p", "muted small", "Counted by this server process since it started, so the filters above do not apply. Agents that run as separate processes keep their own counts.")),
    el("div", "pad stack", m.llm.calls ? el("dl", "grid stats", stat("Model calls", num(m.llm.calls), `${num(m.llm.failed)} failed`), stat("Input tokens", num(m.llm.input_tokens)), stat("Output tokens", num(m.llm.output_tokens)), stat("Estimated cost", `$${num(m.llm.cost_usd, 4)}`, "from published prices")) : el("p", {}, "No language model call has been counted here, so there are no tokens or cost to show."),
      rows.length ? table({ label: "Response times", pageSize: 0, columns: [{ label: "Measured", cell: t => t.name }, { label: "Count", num: true, cell: t => num(t.count) }, { label: "Median", num: true, cell: t => secs(t.p50_s) }, { label: "95 in 100 within", num: true, cell: t => secs(t.p95_s) }, { label: "Slowest", num: true, cell: t => secs(t.max_s) }], rows }) : null));
}
export function analytics({ rerender }) {
  const d = store.data, ex = need("/api/executions"), hist = need("/api/history");
  const metrics = can("metrics:read") ? need("/api/metrics") : null, body = el("div", "stack");
  const base = { title: "Analytics", lede: "Worked out from the runs, evaluations and receipts this server has stored.", crumbs: [], body };
  if (ex?.error || hist?.error) { body.append(errorState(ex?.error || hist.error, rerender)); return base; }
  if (!ex || !hist) { body.append(skeleton(true)); return base; }
  const all = ex.value.executions, histories = hist.value?.history || {};
  const pick = (label, key, options) => field(label, el("select", { id: "an-" + key, onchange: e => { ui[key] = e.target.value; rerender(); } }, el("option", { value: "" }, "All"), options.map(([v, n]) => el("option", { value: v, selected: ui[key] === v }, n))));
  const known = agents().filter(a => a.card || d.jobs.some(j => j.hires?.some(h => h.address === a.address)));
  body.append(el("div", "toolbar", el("div", "field fit", el("span", "label", "Period"), segmented("Period", RANGES, ui.range, v => { ui.range = v; rerender(); })),
    pick("Tool", "tool", [...new Set(all.map(x => x.agent))].map(a => [a, toolName(a)])), pick("Agent tested or hired", "agent", known.map(a => [a.address, a.name]))));
  const runs = all.filter(x => inRange(x.created_at, ui.range) && (!ui.tool || x.agent === ui.tool));
  const cards = Object.values(histories).flat().filter(c => inRange(c.created_at, ui.range) && (!ui.agent || c.address === ui.agent));
  const jobs = d.jobs.filter(j => inRange(j.created_at, ui.range)), hires = jobs.flatMap(j => (j.hires || []).map(h => ({ ...h, job: j }))).filter(h => !ui.agent || h.address === ui.agent);
  if (!runs.length && !cards.length && !hires.length) {
    body.append(emptyState("Nothing matches these filters", "Analytics come from real requests. Widen the filters, or run an evaluation or a Broker job.", el("button", { class: "btn", type: "button", onclick: () => { Object.assign(ui, { range: "all", tool: "", agent: "" }); rerender(); } }, "Clear filters"), linkButton("Test an agent", "#/inspector", "primary")));
    return base;
  }
  const done = runs.filter(ended), ok = runs.filter(x => x.state === "succeeded"), delivered = hires.filter(h => h.delivered), graded = cards.filter(c => c.graded !== false), answered = cards.filter(c => c.median_latency_s != null);
  body.append(keyFigures([
    { title: "Runs", items: [{ label: "Started", value: num(runs.length), href: "#/broker/executions" + (ui.tool ? "?tool=" + ui.tool : "") }, { label: "Succeeded", value: pct(ok.length, done.length), help: `${ok.length} of ${done.length} runs that finished. Cancelled runs and rejected plans are not counted as failures.` }, { label: "Typical time", value: brief(median(done.map(took))), help: "The middle value of all finished runs, so one slow run does not distort it." }] },
    { title: "Evaluations", items: [{ label: "Tests", value: num(cards.length) }, { label: "Average score", value: graded.length ? num(mean(graded.map(c => c.total))) : "n/a", help: "Fully graded tests only." }, { label: "Typical reply", value: answered.length ? brief(median(answered.map(c => c.median_latency_s))) : "n/a" }] },
    { title: "Hiring", items: [{ label: "Hires", value: num(hires.length) }, { label: "Passed the check", value: pct(delivered.length, hires.length) }, { label: "Credits paid", help: "From receipts. A cancelled job writes none, so the credit ledger can show more.", value: num(delivered.reduce((s, h) => s + h.price, 0)) }] }]));

  const groups = buckets(runs), between = g => `#/broker/executions?from=${g.from}&to=${g.to}${ui.tool ? "&tool=" + ui.tool : ""}`;
  const perDay = groups.map(g => ({ x: g.x, title: g.title, href: between(g), ok: g.items.filter(x => x.state === "succeeded").length, bad: g.items.filter(x => x.state === "failed").length, other: g.items.filter(x => !ended(x)).length }));
  const tools = [...new Set(runs.map(x => x.agent))].map(a => { const mine = runs.filter(x => x.agent === a), fin = mine.filter(ended); return { a, n: mine.length, ok: fin.filter(x => x.state === "succeeded").length, bad: fin.filter(x => x.state === "failed").length, fin: fin.length, mid: median(fin.map(took)) }; });
  body.append(el("div", "grid two", card("Runs over time", el("p", "muted small", "Select a column to see its runs."), stackChart(perDay, { label: "Runs over time" })),
    el("section", "card flush", el("div", "card-head", el("h2", {}, "By tool")), table({ label: "Runs by tool", pageSize: 0, empty: "No runs match.", rows: tools, columns: [
      { label: "Tool", cell: t => el("a", { class: "title", href: "#/broker/executions?tool=" + t.a }, toolName(t.a)) }, { label: "Runs", num: true, cell: t => t.n }, { label: "Failed", num: true, cell: t => (t.bad ? el("a", { class: "link", href: `#/broker/executions?tool=${t.a}&state=failed` }, String(t.bad)) : "0") },
      { label: "Succeeded", num: true, cell: t => pct(t.ok, t.fin) }, { label: "Typical time", num: true, cell: t => secs(t.mid) }] }))));

  const people = known.filter(a => !ui.agent || a.address === ui.agent).map(a => { const mine = cards.filter(c => c.address === a.address), hired = hires.filter(h => h.address === a.address), good = hired.filter(h => h.delivered), full = mine.filter(c => c.graded !== false);
    return { a, tests: mine.length, now: mine[0], avg: full.length ? mean(full.map(c => c.total)) : null, trend: [...full].reverse().map(c => c.total), hired: hired.length, good: good.length, paid: good.reduce((s, h) => s + h.price, 0) }; }).filter(r => r.tests || r.hired);
  body.append(el("section", "card flush", el("div", "card-head", el("h2", {}, "Agent performance"), el("p", "muted small", "Tests by the Inspector beside results in real jobs. Select an agent for its full record.")), table({ label: "Agent performance", pageSize: 10, sortBy: "Average score", rows: people, empty: "No agent was tested or hired in this period.", columns: [
    { label: "Agent", sort: r => r.a.name, cell: r => el("a", { class: "title", href: "#/agents/" + r.a.address }, r.a.name) }, { label: "Newest score", sort: r => r.now?.total ?? -1, cell: r => scoreLine(r.now) }, { label: "Average score", num: true, sort: r => r.avg ?? -1, cell: r => (r.avg == null ? "n/a" : num(r.avg)) },
    { label: "Trend", cell: r => sparkline(r.trend) }, { label: "Tests", num: true, sort: r => r.tests, cell: r => r.tests }, { label: "Hired", num: true, sort: r => r.hired, cell: r => r.hired }, { label: "Passed", num: true, sort: r => (r.hired ? r.good / r.hired : -1), cell: r => pct(r.good, r.hired) }, { label: "Credits earned", num: true, sort: r => r.paid, cell: r => num(r.paid) }] })));

  const series = (rows, value) => buckets(rows).map(g => ({ x: g.x, title: g.title, y: g.items.length ? mean(g.items.map(value)) : null, note: `average of ${plural(g.items.length, "test")}` }));
  body.append(el("div", "grid two", card("Quality over time", el("p", "muted small", "Average score of fully graded tests, out of 100."), lineChart(series(graded, c => c.total), { label: "Average score over time", max: 100, what: "average score" })),
    card("Reply time", el("p", "muted small", "Average of each test's median reply, for tests that got an answer."), lineChart(series(answered, c => c.median_latency_s), { label: "Average reply time", unit: "s", what: "average reply" }))));

  const verdicts = BANDS.map((b, i) => ({ label: b.label, value: graded.filter(c => c.total >= b.min && (i === 0 || c.total < BANDS[i - 1].min)).length }));
  if (graded.length < cards.length) verdicts.push({ label: "Quality not graded", value: cards.length - graded.length });
  const unpaid = hires.filter(h => !h.delivered).sort((x, y) => (x.job.created_at < y.job.created_at ? 1 : -1));
  body.append(el("div", "grid two", card("Verdicts", cards.length ? hbars(verdicts) : el("p", "muted", "No evaluations match.")),
    el("section", "card flush", el("div", "card-head", el("h2", {}, "Why hires were not paid")), table({ label: "Hires that were not paid", pageSize: 5, empty: "Every hire that matches passed its check.", rows: unpaid, columns: [{ label: "Agent", cell: h => h.name }, { label: "Reason", cell: h => el("span", "wrap", h.status[0].toUpperCase() + h.status.slice(1)) }, { label: "Job", cell: h => (h.job.execution_id ? el("a", { class: "link", href: "#/broker/job/" + h.job.execution_id, "aria-label": `Open the job from ${when(h.job.created_at)}` }, "Open") : when(h.job.created_at)) }] }))));
  if (metrics?.value) body.append(processCard(metrics.value));
  body.append(el("p", "muted small", "The server returns its newest 100 runs and up to 20 tests for each agent, so older activity may be missing from these figures."));
  base.actions = [el("button", { class: "btn", type: "button", onclick: () => download("north-star-runs.csv", csv([["started", "tool", "state", "seconds", "id"], ...runs.map(x => [x.created_at, toolName(x.agent), x.state, took(x), x.id])]), "text/csv") }, "Export runs (CSV)")];
  return base;
}

// ---------------------------------------------------------------- Administration
const block = (title, lede, ...rest) => el("section", "card flush", el("div", "card-head", el("h2", {}, title), lede ? el("p", "muted small", lede) : null), ...rest);
const TOOLS = ["northstar-inspector", "northstar-listing-doctor", "northstar-broker"];
const open = x => x.state === "received" || x.state === "running" || x.state === "awaiting_approval";
const runLink = id => el("a", { class: "link", href: "#/broker/executions?open=" + encodeURIComponent(id) }, "Open");

function health(rerender) {
  const h = need("/healthz"), ex = need("/api/executions"), metrics = need("/api/metrics"), info = need("/api/admin");
  if (ex?.error || info?.error) return [errorState((ex?.error || info.error), rerender)];
  if (!h || !ex || !info) return [skeleton(true)];
  const runs = ex.value.executions, live = runs.filter(open), lost = info.value.dead_letters, up = h.value, count = metrics?.value?.agents || {}, day = runs.filter(x => inRange(x.created_at, "24h")), failed = day.filter(x => x.state === "failed");
  const check = (name, good, words, note) => el("li", {}, el("b", {}, name), badge(words, good ? "pass" : "fail"), el("span", "muted small", note));
  return [el("section", "card stack", el("h2", {}, "Platform health"), el("ul", "health",
    check("Web server", true, "Answering", "It served this page's data"),
    check("Storage", up?.storage === "ok", up?.storage === "ok" ? "Working" : "Unavailable", info.value.settings.storage === "files" ? "JSON files on this machine" : "Database"),
    check("Agents", up?.agents === "ready" || up?.agents == null, up?.agents === "ready" ? "Reachable" : up?.agents === "starting" ? "Starting" : "Not reported", "Checked through the agent gateway"),
    check("Last 24 hours", !failed.length, failed.length ? `${failed.length} failed` : "No failures", `${plural(day.length, "run")} started`))),
  block("Agent status", "Counts are for this server process since it started. The last run comes from stored records.", table({ label: "Agent status", pageSize: 0, rows: TOOLS.map(a => ({ a, n: count[a], last: runs.find(x => x.agent === a), live: live.filter(x => x.agent === a).length })), columns: [
    { label: "Agent", cell: r => el("b", {}, toolName(r.a)) }, { label: "Open now", num: true, cell: r => r.live }, { label: "Requests", num: true, cell: r => num(r.n?.requests || 0) }, { label: "Failed", num: true, cell: r => num(r.n?.failed || 0) },
    { label: "Last run", cell: r => (r.last ? el("span", "row", stateBadge(r.last.state), when(r.last.created_at)) : "Never") }] })),
  block("Open runs", "Queued, running, or waiting for an answer.", table({ label: "Open runs", pageSize: 8, empty: "Nothing is running or waiting.", rows: live, columns: [{ label: "Agent", cell: x => toolName(x.agent) }, { label: "Status", cell: x => stateBadge(x.state) }, { label: "Started", cell: x => when(x.created_at) }, { label: "By", cell: x => x.owner || "unknown" }, { label: "Detail", cell: x => runLink(x.id) }] })),
  block("Dead letters", "Requests that were accepted but could not be finished. They are kept for review and are not retried by themselves.", table({ label: "Dead letters", pageSize: 8, empty: "None. Every accepted request was finished or closed.", rows: lost, columns: [{ label: "When", cell: x => when(x.at) }, { label: "Agent", cell: x => toolName(x.agent) }, { label: "Reason", cell: x => el("span", "wrap", x.reason) }, { label: "Request", cell: x => el("span", "wrap", (x.summary || "").slice(0, 100)) }, { label: "Detail", cell: x => runLink(x.execution_id) }] }))];
}
const ENTRY = { reserve: "Set aside", commit: "Paid", release: "Given back" };
function ledger(rerender) {
  const info = need("/api/admin"), jobs = store.data.jobs;
  if (info?.error) return [errorState(info.error, rerender)];
  if (!info) return [skeleton()];
  const rows = info.value.ledger, total = kind => rows.filter(l => l.kind === kind).reduce((n, l) => n + l.amount, 0);
  if (!rows.length) return [emptyState("The ledger is empty", "An entry is written each time the Broker sets credits aside, pays an agent, or gives credits back.", linkButton("Give the Broker a job", "#/broker", "primary"))];
  return [keyFigures([{ title: "Entries shown", items: [{ label: "Set aside", value: num(total("reserve")) }, { label: "Paid", value: num(total("commit")) }, { label: "Given back", value: num(total("release")) }, { label: "Still held", value: num(Math.max(0, total("reserve") - total("commit") - total("release"))), help: "Set aside and neither paid nor given back. Only open jobs should hold credits." }] }, { title: "On receipts", span: 2, items: [{ label: "Credits paid", help: "Can be lower than the ledger: a cancelled job pays for work already delivered but writes no receipt.", value: num(jobs.reduce((n, j) => n + j.spent, 0)) }, { label: "Credits budgeted", value: num(jobs.reduce((n, j) => n + j.budget, 0)) }] }]),
    el("div", "row", el("button", { class: "btn", type: "button", onclick: () => download("north-star-ledger.csv", csv([["at", "entry", "agent", "credits", "owner", "execution"], ...rows.map(l => [l.at, ENTRY[l.kind] || l.kind, agentName(l.agent_address), l.amount, l.owner, l.execution_id])]), "text/csv") }, "Export (CSV)"), el("span", "muted small", "The newest 200 entries. Credits are counted by North Star; no money moves.")),
    table({ label: "Credit ledger", pageSize: 15, rows, sortBy: "When", columns: [{ label: "When", sort: l => l.at, cell: l => when(l.at) }, { label: "Entry", sort: l => l.kind, cell: l => badge(ENTRY[l.kind] || l.kind, l.kind === "commit" ? "pass" : "") }, { label: "Agent", cell: l => agentName(l.agent_address) }, { label: "Credits", num: true, sort: l => l.amount, cell: l => l.amount }, { label: "For", cell: l => l.owner || "unknown" }, { label: "Job", cell: l => el("a", { class: "link", href: "#/broker/job/" + encodeURIComponent(l.execution_id) }, "Open") }] })];
}
function auditLog(rerender) {
  const audit = need("/api/audit");
  if (audit?.error) return [errorState(audit.error, rerender)];
  if (!audit) return [skeleton()];
  const events = audit.value.events, out = el("div");
  if (!events.length) return [emptyState("No audit events yet", "Sign-in failures, refused requests and accepted requests are recorded here.")];
  const refused = e => e.outcome !== "ok", search = el("input", { type: "search", value: ui.auditQ, placeholder: "Actor, action, target or outcome" });
  const shown = () => events.filter(e => (ui.auditOnly !== "refused" || refused(e)) && (!ui.auditQ || `${e.actor} ${e.action} ${e.target} ${e.outcome}`.toLowerCase().includes(ui.auditQ.trim().toLowerCase())));
  const draw = () => out.replaceChildren(table({ label: "Audit log", pageSize: 15, sortBy: "When", empty: "No audit event matches.", rows: shown(), columns: [
    { label: "When", sort: e => e.at, cell: e => when(e.at) }, { label: "Actor", cell: e => el("span", "wrap", (e.actor || "").startsWith("agent1") ? shortAddr(e.actor) : e.actor || "unknown") },
    { label: "Action", sort: e => e.action, cell: e => el("code", "whole", e.action) }, { label: "Target", cell: e => el("span", "wrap", e.target || "") },
    { label: "Outcome", cell: e => (e.outcome === "ok" ? badge("ok", "pass") : badge(e.outcome || "unknown", /denied|unauth|reject|fail/.test(e.action + e.outcome) ? "fail" : "warn")) }] }));
  search.addEventListener("input", () => { ui.auditQ = search.value; draw(); }); draw();
  return [el("div", "toolbar", field("Search the audit log", search, { cls: "search" }), field("Show", el("select", { id: "audit-show", onchange: e => { ui.auditOnly = e.target.value; draw(); } }, [["", "Everything"], ["refused", "Refused or failed"]].map(([v, n]) => el("option", { value: v, selected: ui.auditOnly === v }, n)))),
    el("button", { class: "btn", type: "button", onclick: () => download("north-star-audit.csv", csv([["at", "actor", "action", "target", "outcome"], ...shown().map(e => [e.at, e.actor, e.action, e.target, e.outcome])]), "text/csv") }, "Export (CSV)")),
    el("p", "muted small", `The newest ${plural(events.length, "event")}. The server returns at most 200, and never the words of a request.`), out];
}
function access() {
  const d = store.data, perms = [...new Set(Object.values(d.roles || {}).flat())].sort(), word = { "agent:ask": "Run agents and answer plans", "audit:read": "Open Administration", "data:read": "See agents, scores and their own runs", "data:read_all": "See everyone's runs and receipts", "job:cancel": "Cancel a run", "metrics:read": "See usage and model cost" };
  return [card("Sign-in", el("dl", "kv", el("dt", {}, "You are"), el("dd", {}, `${d.user.id || "local user"}, ${d.user.role}`), el("dt", {}, "Access keys"), el("dd", {}, d.user.auth ? "Required for every request" : "Not required. Anyone who can reach this server is an administrator.")), d.user.auth ? null : el("p", "note-warn", "Set access keys before anyone else can reach this server.")),
    block("Roles and permissions", "Fixed by the server, so they cannot be edited here.", table({ label: "What each role may do", pageSize: 0, rows: perms, columns: [{ label: "Permission", cell: p => el("div", "stack tight", el("span", {}, word[p] || p), el("code", "muted small", p)) }, ...Object.keys(d.roles || {}).map(role => ({ label: role[0].toUpperCase() + role.slice(1), cell: p => (d.roles[role].includes(p) ? badge("Yes", "pass") : el("span", "muted", "No")) }))] })),
    card("Add or remove a key", el("p", {}, "Keys are managed on the server by someone with shell access. There is no API for it, so there is no button."),
      el("ol", "steps", el("li", {}, "Generate a long random key and keep it secret."), el("li", "wrap", "Add user:role:sha256-of-the-key to the NORTHSTAR_API_KEYS setting, as docs/DEPLOYMENT.md shows. Only the hash is stored."), el("li", {}, "Restart the web app. To revoke a key, remove its entry and restart."))) ];
}
function settings(rerender) {
  const info = need("/api/admin");
  if (info?.error) return [errorState(info.error, rerender)];
  if (!info) return [skeleton()];
  const s = info.value.settings, rows = [
    ["Mode", store.data.mode === "live" ? "Live agents" : "Demo data", "How the server was started"], ["Storage", s.storage === "files" ? "JSON files" : "Database", "NORTHSTAR_DATABASE_URL"], ["Grader", s.grader === "offline stand-in" ? "Offline stand-in, no model is called" : s.grader, "NORTHSTAR_MODEL"], ["Grader effort", s.effort, "NORTHSTAR_EFFORT"],
    ["Wait for an agent's reply", secs(s.reply_timeout_s), "NORTHSTAR_PROBE_TIMEOUT_S"], ["Wait for the model", `${secs(s.model_timeout_s)}, up to ${plural(s.model_attempts, "attempt")}`, "NORTHSTAR_LLM_TIMEOUT_S"], ["Requests allowed", `${num(s.requests_per_minute)} a minute for each person`, "NORTHSTAR_RATE_PER_MINUTE"],
    ["Largest budget", `${num(s.max_budget)} credits`, "NORTHSTAR_MAX_BUDGET"], ["Broker retries", `${num(s.broker_retries)} for an agent that does not answer`, "NORTHSTAR_BROKER_RETRIES"], ["Broker asks before hiring", s.broker_approval === "off" ? "Only when the request says so" : s.broker_approval, "NORTHSTAR_BROKER_APPROVAL"], ["A plan lapses after", secs(s.approval_lapses_s), "Fixed"]];
  return [block("Settings in use", (store.data.mode === "live" ? "As this web server reads them. Agents that run as separate processes read their own environment. " : "") + "Change one in the environment and restart. Secrets are never sent to this page.", table({ label: "Settings in use", pageSize: 0, rows, columns: [{ label: "Setting", cell: r => el("b", {}, r[0]) }, { label: "Value", cell: r => el("span", "wrap", String(r[1])) }, { label: "Set by", cell: r => (r[2].startsWith("NORTH") ? el("code", {}, r[2]) : r[2]) }] }))];
}
const ADMIN = [["", "Health", health], ["ledger", "Credit ledger", ledger], ["audit", "Audit log", auditLog], ["access", "Access", access], ["settings", "Settings", settings]];
export function admin({ parts, rerender }) {
  if (!can("audit:read")) return { title: "Administration", crumbs: [], body: emptyState("Administrators only", "Your role does not include the audit log or access settings.") };
  const tab = ADMIN.find(t => t[0] === (parts[1] || "")) || ADMIN[0];
  return { title: "Administration", lede: "Is it healthy, what has it spent, who can do what, and what has been done.", crumbs: [], body: el("div", "stack", tabs("admin", ADMIN.map(([key, label]) => [key, label]), tab[0]), ...tab[2](rerender)) };
}
