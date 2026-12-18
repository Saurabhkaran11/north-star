// Analytics and Administration. Each shows only what the server really provides.
import {
  el, store, need, agents, can, RANGES, inRange, mean, num, secs, plural, when, shortAddr, metrics as keyFigures, scoreLine,
  badge, table, emptyState, errorState, skeleton, stat, card, linkButton, segmented, field,
  download, csv, BANDS,
} from "./core.js";
import { lineChart, stackChart, hbars, sparkline, buckets } from "./charts.js";
import { toolName, took, median } from "./pages-agents.js";

const ui = { range: "all", tool: "", agent: "", auditQ: "" };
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
    { title: "Hiring", items: [{ label: "Hires", value: num(hires.length) }, { label: "Passed the check", value: pct(delivered.length, hires.length) }, { label: "Credits paid", value: num(delivered.reduce((s, h) => s + h.price, 0)) }] }]));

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
export function admin({ rerender }) {
  const d = store.data;
  const body = el("div", "stack");
  if (!can("audit:read")) return { title: "Administration", crumbs: [], body: emptyState("Administrators only", "Your role does not include the audit log or access settings.") };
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
