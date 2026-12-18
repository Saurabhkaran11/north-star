// The Broker workspace. A job has its own address, so it can be reloaded, shared or reopened.
// Everything shown about a job comes from its recorded steps; nothing is estimated.
import {
  el, store, need, load, watch, refetch, act, runTool, confirmDialog, LIVE, agents, agentName, can, num, plural, when,
  badge, stateBadge, scoreLine, table, emptyState, errorState, skeleton, card, linkButton, field, validate,
  copyButton, renderReply, receipt, progress, modal, download,
} from "./core.js";
import { demoBanner, toolName } from "./pages-agents.js";
import { drafts, tabs, bind, noAsk, samples, submitButton, failed } from "./pages-tools.js";

const ui = { exState: "all", exTool: "all" };
const credits = n => plural(n, "credit");
const jobLink = id => "#/broker/job/" + encodeURIComponent(id);

// ---------------------------------------------------------------- recorded steps
const EVENT_TEXT = {
  received: () => "Request received", running: d => (d.resumed ? "The Broker received your answer" : "The agent started on it"),
  planned: d => `Plan made: ${(d.hires || []).join(", ") || "no agent chosen"}${d.dropped ? `; ${d.dropped} not used` : ""}`,
  awaiting_approval: () => "Waiting for your approval. Nothing hired yet", plan_approved: () => "Plan approved", plan_rejected: () => "Plan rejected", plan_unusable: d => d.reason,
  agent_started: d => `${d.agent} was sent its part`,
  agent_called: d => `${d.agent} ${d.replied ? "replied" : "did not reply"}${d.attempts > 1 ? ` after ${d.attempts} attempts` : ""}`,
  agent_checked: d => (d.delivered ? `${d.agent} passed the check` : `${d.agent} was not paid: ${d.status}`),
  agent_skipped: d => `${d.agent} was not called: ${d.reason}`,
  alternative_selected: d => `${d.failed} failed, so ${d.alternative} was hired instead`,
  merging: d => `Combining ${plural(d.parts, "result")} into one answer`,
  scored: d => `Scored ${Math.round(d.total)} (${d.replies} of ${d.runs} replies)`,
  succeeded: () => "Finished", rejected: () => "Closed without hiring", failed: d => `Failed${d.error ? ": " + d.error : ""}`, cancelled: d => `Cancelled${d.error ? ": " + d.error : ""}`, interrupted: () => "Interrupted before it finished",
};
const tone = ({ kind, data = {} }) => (["succeeded", "plan_approved"].includes(kind) || (kind === "agent_checked" && data.delivered) ? "ok"
  : ["failed", "cancelled", "interrupted", "plan_rejected", "plan_unusable", "agent_skipped"].includes(kind) || (kind === "agent_checked" && !data.delivered) || (kind === "agent_called" && !data.replied) ? "bad" : "");
function timeline(events) {
  if (!events.length) return el("p", "muted small", "No steps recorded yet.");
  return el("ol", "timeline", events.map(e => el("li", tone(e), el("span", "wrap", (EVENT_TEXT[e.kind] || (() => e.kind.replace(/_/g, " ")))(e.data || {})), el("time", { dateTime: e.at }, new Date(e.at).toLocaleTimeString()))));
}
const last = (events, kind) => events.filter(e => e.kind === kind).at(-1)?.data;

/** The parts of the job and where each stands, worked out from the recorded steps. */
function partsOf({ execution: x, events, job }) {
  const planned = last(events, "planned")?.plan || (job?.hires || []).filter(h => !h.replaces);
  const parts = planned.map(h => ({ ...h, state: x.state === "awaiting_approval" ? "Not hired yet" : "Waiting", tone: "" }));
  const find = name => parts.find(p => p.name === name) || {};
  for (const { kind, data: d = {} } of events) {
    if (kind === "agent_started") Object.assign(find(d.agent), { state: "Working", tone: "live" });
    else if (kind === "agent_called") Object.assign(find(d.agent), { state: d.replied ? "Checking its reply" : "No reply", attempts: d.attempts });
    else if (kind === "agent_checked") Object.assign(find(d.agent), { state: d.delivered ? "Delivered" : "Not delivered", tone: d.delivered ? "ok" : "bad", why_not: d.delivered ? "" : d.status });
    else if (kind === "agent_skipped") Object.assign(find(d.agent), { state: "Not called", tone: "bad", why_not: d.reason });
    else if (kind === "alternative_selected") { const agent = agents().find(a => a.name === d.alternative); parts.push({ name: d.alternative, address: agent?.address, creator: agent?.creator, price: agent?.price, score: agent?.card?.total, depends_on: [], replaces: d.failed, state: "Waiting", tone: "" }); }
  }
  for (const h of job?.hires || []) Object.assign(find(h.name), { state: h.delivered ? "Delivered" : "Not delivered", tone: h.delivered ? "ok" : "bad", why_not: h.delivered ? "" : h.status, attempts: h.attempts });
  if (["cancelled", "interrupted", "failed", "rejected"].includes(x.state)) for (const p of parts) if (!["ok", "bad"].includes(p.tone)) Object.assign(p, { state: ["Working", "Checking its reply"].includes(p.state) ? "Stopped" : "Not hired", tone: "" });
  return parts;
}
const agentCell = h => (h.address ? el("a", { class: "title", href: "#/agents/" + h.address }, h.name) : el("b", {}, h.name));
const scoreText = s => (s == null ? "not tested" : `${Math.round(s)}`);

function jobGraph(view, parts) {
  const { execution: x, job } = view, done = parts.filter(p => p.tone === "ok").length;
  const nodes = parts.map(p => el("div", "node " + p.tone, agentCell(p), p.creator ? el("span", "small muted", `by ${p.creator}${p.price == null ? "" : ", " + credits(p.price)}`) : null,
    el("div", "row", badge(p.state, { ok: "pass", bad: "fail", live: "warn" }[p.tone] || ""), p.attempts > 1 ? badge(`${p.attempts} attempts`, "warn") : null, p.replaces ? badge(`Replaces ${p.replaces}`, "plain") : null),
    p.depends_on?.length ? el("span", "small muted", `Uses the result of ${p.depends_on.map(n => parts.find(q => q.name.toLowerCase() === n)?.name || n).join(" and ")}`) : null,
    p.why_not ? el("span", "small wrap", p.why_not) : null));
  const end = job?.answer ? "One combined result" : LIVE.includes(x.state) || x.state === "awaiting_approval" ? "Result to come" : "No result";
  return el("div", { class: "graph", role: "group", "aria-label": "How the job is split and combined" },
    el("div", "node", el("b", {}, "Your request"), el("span", "small muted wrap", (job?.need || last(view.events, "planned")?.need || x.input || x.summary).slice(0, 110))),
    el("div", "lane", nodes.length ? nodes : el("p", "muted small", "The plan is not ready yet.")),
    el("div", "node " + (job?.answer ? "ok" : end === "No result" ? "bad" : ""), el("b", {}, end), parts.length ? el("span", "small muted", `${done} of ${parts.length} delivered`) : null));
}
const sum = (ledger, kind) => ledger.filter(l => l.kind === kind).reduce((total, l) => total + l.amount, 0);
function budgetCard({ job, ledger, events }) {
  const budget = job?.budget ?? last(events, "planned")?.budget;
  if (budget == null) return null;
  const spent = sum(ledger, "commit"), held = Math.max(0, sum(ledger, "reserve") - spent - sum(ledger, "release"));
  const used = el("i"), holding = el("i", "held"); used.style.width = Math.min(100, 100 * spent / budget) + "%"; holding.style.width = Math.min(100, 100 * held / budget) + "%";
  return card("Budget", el("div", { class: "meter", role: "img", "aria-label": `${spent} spent and ${held} set aside, of ${credits(budget)}` }, used, holding),
    el("dl", "kv", el("dt", {}, "Budget"), el("dd", {}, credits(budget)), el("dt", {}, "Spent"), el("dd", {}, `${credits(spent)}, for work that passed its check`), el("dt", {}, "Set aside now"), el("dd", {}, credits(held)), el("dt", {}, "Left"), el("dd", {}, credits(budget - spent - held))),
    ledger.length ? el("details", {}, el("summary", {}, "Credit ledger"), table({ label: "Credit ledger for this job", pageSize: 0, columns: [{ label: "Entry", cell: l => ({ reserve: "Set aside", commit: "Paid", release: "Given back" }[l.kind] || l.kind) }, { label: "Agent", cell: l => agentName(l.agent_address) }, { label: "Credits", num: true, cell: l => l.amount }, { label: "When", cell: l => new Date(l.at).toLocaleTimeString() }], rows: ledger })) : null);
}
function leftOut(notUsed, unmet) {
  return [notUsed?.length ? el("div", "stack tight", el("h3", {}, "Considered but not used"), el("ul", {}, notUsed.map(t => el("li", "wrap", t)))) : null,
    unmet ? el("p", "banner", "Not covered by any agent: " + unmet) : null].filter(Boolean);
}
function choices(parts, live) {
  return table({ label: "Agents chosen and why", pageSize: 0, empty: "No agent was chosen.", columns: [
    { label: "Agent", cell: h => el("div", "stack tight", agentCell(h), h.creator ? el("span", "muted small", `by ${h.creator}`) : null) },
    { label: "Why it was chosen", cell: h => el("span", "wrap", h.replaces ? `Stands in for ${h.replaces}` : h.why || "Not recorded for this job") },
    { label: "Test score", num: true, cell: h => scoreText(h.score) }, { label: "Price", num: true, cell: h => (h.price == null ? "" : h.price) },
    ...(live ? [] : [{ label: "Status", cell: h => badge(h.state, { ok: "pass", bad: "fail", live: "warn" }[h.tone] || "") }])], rows: parts });
}

// ---------------------------------------------------------------- one job
let acting = null;
async function decide(id, action) { if (acting === id) return; acting = id; try { await act(id, action); } finally { acting = null; } }
function approvalCard(view, parts) {
  const id = view.execution.id, plan = last(view.events, "planned") || {}, cost = parts.reduce((n, p) => n + (p.price || 0), 0);
  const until = new Date(new Date(view.approval.asked_at).getTime() + view.approval.expires_in_s * 1000);
  const allowed = can("agent:ask") && acting !== id;
  return el("section", { class: "card stack attention", "aria-label": "Plan waiting for approval" }, el("h2", {}, "Approve this plan?"),
    el("p", {}, `Nothing has been hired. If every agent delivers, this costs ${credits(cost)} of your ${credits(plan.budget)}. You pay only for work that passes its check.`),
    choices(parts, true), ...leftOut(plan.not_used, plan.unmet),
    el("div", "row", el("button", { class: "btn primary", type: "button", disabled: !allowed, onclick: e => { e.currentTarget.disabled = true; decide(id, "approve"); } }, `Approve, up to ${credits(cost)}`),
      el("button", { class: "btn", type: "button", disabled: !allowed, onclick: e => { e.currentTarget.disabled = true; decide(id, "reject"); } }, "Reject plan")),
    el("p", "muted small", `This plan is held until ${until.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.`));
}
function outcome(job) {
  if (!job.answer) return badge("Nothing delivered", "fail");
  return job.status === "partial" || job.unmet ? badge("Partly delivered", "warn") : badge("Delivered in full", "pass");
}
function jobPage(id, rerender) {
  const crumbs = [{ label: "Broker", href: "#/broker" }], body = el("div", "stack"), known = store.views[id];
  body.append(...[demoBanner()].filter(Boolean));
  watch(id);
  if (!known?.value) {
    if (known?.error) body.append(known.error.status === 404
      ? emptyState("This job is not here", store.data.background ? "The address may be wrong, or the job belongs to someone else." : "This public demo keeps jobs only for a short time, and this one is gone. Run it again to see it.", linkButton("Start a new job", "#/broker", "primary"))
      : errorState(known.error, () => { refetch(id); rerender(); }));
    else body.append(skeleton(true), skeleton());
    return { title: "Job", crumbs, body };
  }
  const view = known.value, { execution: x, events, job } = view, parts = partsOf(view), live = LIVE.includes(x.state), plan = last(events, "planned");
  const request = (job?.need || plan?.need || x.input || x.summary || "Job").trim();
  if (known.error) body.append(el("p", { class: "banner error", role: "alert" }, "The server stopped answering, so this may be out of date. ", el("button", { class: "link", type: "button", onclick: () => refetch(id) }, "Check again")));
  const facts = el("div", "row", stateBadge(x.state), job ? outcome(job) : null, el("span", "muted small", `Started ${when(x.created_at)}${live || x.state === "awaiting_approval" ? "" : `, took ${num((new Date(x.updated_at) - new Date(x.created_at)) / 1000, 1)}s`}`));
  body.append(facts);

  if (x.state === "awaiting_approval" && view.approval) body.append(approvalCard(view, parts));
  else if (live) body.append(card("In progress", progress(plan ? "Sending each agent its part and checking what comes back." : "Choosing agents that fit the request and the budget.", new Date(x.created_at).getTime()), el("p", "muted small", store.data.background ? "You can leave or reload this page. The job carries on and stays at this address." : "")));
  else if (job?.answer) body.append(card("Result", renderReply(job.answer), el("div", "row no-print", copyButton("Copy result", job.answer))));
  else if (job) body.append(el("section", "state-error", el("h2", {}, "No agent delivered usable work"), el("p", {}, "There is no result, and nothing was charged. The steps below say what went wrong with each agent.")));
  else body.append(card({ failed: "This job failed", cancelled: "This job was cancelled", interrupted: "This job was interrupted", rejected: "Nothing was hired" }[x.state] || "Reply", renderReply(x.result || x.error || "No reason was recorded.")));

  if (parts.length || live) body.append(card("How the job is split", jobGraph(view, parts)));
  if (parts.length && x.state !== "awaiting_approval") body.append(el("section", "card flush", el("div", "card-head", el("h2", {}, "Why these agents")), choices(parts, false), ...leftOut(job?.dropped || plan?.not_used, job?.unmet || plan?.unmet).map(n => el("div", "pad", n))));
  body.append(el("div", "grid two", card("Steps", timeline(events)), budgetCard(view)));
  if (job) body.append(card("Receipt", el("div", "jobs", receipt(job, "h3")), el("div", "row no-print", el("button", { class: "btn sm", type: "button", onclick: () => download(`north-star-receipt-${job.created_at.slice(0, 19).replace(/[:T]/g, "-")}.json`, JSON.stringify(job, null, 2), "application/json") }, "Export receipt (JSON)"), el("button", { class: "btn sm", type: "button", onclick: () => print() }, "Print"))));

  const actions = [];
  if ((live || x.state === "awaiting_approval") && store.data.background && can("job:cancel")) actions.push(el("button", { class: "btn", type: "button", onclick: async () => {
    if (await confirmDialog({ title: "Cancel this job?", text: "Work in progress stops and credits that were set aside are given back. Agents that already delivered are still paid.", action: "Cancel the job" })) act(id, "cancel");
  } }, "Cancel job"));
  if (!live && x.state !== "awaiting_approval" && can("agent:ask")) actions.push(el("button", { class: "btn", type: "button", onclick: () => { Object.assign(drafts.broker, { need: request, budget: job?.budget ?? plan?.budget ?? drafts.broker.budget }); location.hash = "#/broker"; } }, "Use as a new job"));
  return { title: request.length > 80 ? request.slice(0, 77).trimEnd() + "…" : request, lede: `Reference ${x.correlation_id}`, crumbs, actions, body };
}

// ---------------------------------------------------------------- any other execution, in a dialog
function executionDetail(id) {
  const box = el("div", "stack", skeleton());
  load("api/executions/" + encodeURIComponent(id), 0).then(({ value, error }) => {
    if (error) return box.replaceChildren(errorState(error));
    const x = value.execution;
    box.replaceChildren(el("dl", "kv", el("dt", {}, "Tool"), el("dd", {}, toolName(x.agent)), el("dt", {}, "Status"), el("dd", {}, stateBadge(x.state)), el("dt", {}, "Started"), el("dd", {}, when(x.created_at)),
      el("dt", {}, "Took"), el("dd", {}, `${num((new Date(x.updated_at) - new Date(x.created_at)) / 1000, 1)}s`), el("dt", {}, "Reference"), el("dd", {}, el("code", {}, x.correlation_id || x.id)), ...(x.error ? [el("dt", {}, "Error"), el("dd", {}, x.error)] : [])),
      el("h3", {}, "Steps"), timeline(value.events), ...(x.input ? [el("details", {}, el("summary", {}, "Request"), el("p", { class: "wrap", style: "white-space:pre-wrap" }, x.input))] : []), ...(x.result ? [el("details", {}, el("summary", {}, "Reply"), renderReply(x.result))] : []));
  });
  return box;
}
function executionTable(rows) {
  return table({ label: "Executions", pageSize: 15, sortBy: "Started", empty: "No execution matches these filters.", columns: [
    { label: "Tool", sort: x => toolName(x.agent), cell: x => toolName(x.agent) }, { label: "Status", cell: x => stateBadge(x.state) },
    { label: "Request", cell: x => el("span", "wrap", (x.summary || "").slice(0, 90)) },
    { label: "Took", num: true, sort: x => new Date(x.updated_at) - new Date(x.created_at), cell: x => (LIVE.includes(x.state) ? "…" : `${num((new Date(x.updated_at) - new Date(x.created_at)) / 1000, 1)}s`) },
    { label: "Started", sort: x => x.created_at, cell: x => when(x.created_at) },
    { label: "Detail", cell: x => (/broker/.test(x.agent) ? el("a", { class: "link", href: jobLink(x.id) }, "Open job") : el("button", { class: "link", type: "button", onclick: () => modal(`${toolName(x.agent)} execution`, executionDetail(x.id)) }, "Open")) }], rows });
}

// ---------------------------------------------------------------- the workspace
export function broker({ parts, rerender }) {
  if (parts[1] === "job" && parts[2]) return jobPage(parts[2], rerender);
  const tab = parts[1] || "", d = drafts.broker, data = store.data, body = el("div", "stack");
  body.append(...[demoBanner(), tabs("broker", [["", "New job"], ["receipts", `Receipts${data.jobs.length ? " (" + data.jobs.length + ")" : ""}`], ["executions", "Executions"]], tab)].filter(Boolean));
  const base = { title: "Broker", lede: "Give it a need and a budget. It hires the best-scoring agents, checks their work, and returns one result with a receipt.", crumbs: [], body };
  const ex = tab === "receipts" ? null : need("api/executions"), executions = ex?.value?.executions || [];

  if (tab === "receipts") {
    body.append(data.jobs.length ? el("div", "jobs", [...data.jobs].reverse().map(j => receipt(j, "h2")))
      : emptyState("The Broker has not run a job yet", "One receipt is kept per job: who was hired, who made them, and whether their work passed the check. Work that fails is not charged.", linkButton("Give it a job", "#/broker", "primary")));
    return base;
  }
  if (tab === "executions") {
    const states = ["all", ...new Set(executions.map(x => x.state))], tools = ["all", ...new Set(executions.map(x => x.agent))], out = el("div");
    const draw = () => out.replaceChildren(executionTable(executions.filter(x => (ui.exState === "all" || x.state === ui.exState) && (ui.exTool === "all" || x.agent === ui.exTool))));
    const pick = (key, options, label, name = v => v) => { const s = el("select", { onchange: e => { ui[key] = e.target.value; draw(); } }, options.map(o => el("option", { value: o, selected: ui[key] === o }, o === "all" ? "All" : name(o)))); return field(label, s); };
    if (ex?.error) body.append(errorState(ex.error, rerender));
    else if (!ex) body.append(skeleton());
    else if (!executions.length) body.append(emptyState("No executions yet", "Every request to the Inspector, Listing Doctor or Broker is recorded here with its steps.", linkButton("Give the Broker a job", "#/broker", "primary")));
    else { draw(); body.append(el("div", "toolbar", pick("exState", states, "Status", s => s.replace(/_/g, " ")), pick("exTool", tools, "Tool", toolName)), out); }
    return base;
  }

  // New job
  const needBox = bind(d, "need", el("textarea", { name: "need", required: true, rows: 4, maxLength: 3000, placeholder: "Launch my winter pop-up shop: a name, flyer text and an opening-week plan." }));
  needBox.value = d.need;
  const budget = bind(d, "budget", el("input", { name: "budget", type: "number", required: true, min: 1, max: 10000, value: d.budget }));
  budget.addEventListener("change", rerender);
  const review = bind(d, "review", el("input", { type: "checkbox", checked: d.review }));
  const listed = agents().filter(a => a.listed), run = store.runs.broker;
  const form = el("form", { class: "card stack", novalidate: true, "aria-label": "New job" }, el("h2", {}, "Describe the job"),
    samples(data.samples?.broker ? [["A pop-up shop launch", () => { Object.assign(d, data.samples.broker); rerender(); }]] : []),
    field("What you need", needBox), field("Budget in credits", budget, { hint: "The plan never costs more than this, and you are charged only for work that passes its check." }),
    el("label", "check", review, el("span", {}, "Show me the plan and its cost before hiring anyone")),
    can("agent:ask") ? null : noAsk(), el("div", "row", submitButton("broker", d.review ? "Plan this job" : "Hire agents", "Starting")));
  review.addEventListener("change", rerender);
  form.addEventListener("submit", e => {
    e.preventDefault();
    if (store.runs.broker?.busy || !validate(form)) return;
    runTool("broker", `${d.need.trim()} Budget: ${d.budget} credits.${d.review ? " Ask me first." : ""}`, { ...d }, id => { location.hash = jobLink(id); });
  });
  const side = el("div", "stack");
  if (run?.answer && !run.answer.ok && !run.id) side.append(failed(run.answer));
  if (run?.busy && run.id) side.append(card("A job is running", el("p", {}, run.input?.need || ""), el("div", "row", linkButton("Follow it", jobLink(run.id), "primary"))));
  side.append(el("section", "card flush", el("div", "card-head", el("h2", {}, "Agents the Broker can choose from"), el("p", "muted small", "It picks by test score, price and fit. You can turn its plan down, but not choose the agents yourself.")),
    listed.length ? table({ label: "Agents available to hire", pageSize: 6, sortBy: "Score", columns: [
      { label: "Agent", cell: a => el("a", { class: "title", href: "#/agents/" + a.address }, a.name) }, { label: "Score", sort: a => a.card?.total ?? -1, cell: a => scoreLine(a.card) },
      { label: "Price", num: true, sort: a => a.price, cell: a => a.price }, { label: "Fits budget", cell: a => (a.price <= Number(d.budget) ? badge("Yes", "pass") : badge("Over budget", "fail")) }], rows: listed })
      : el("div", "pad", emptyState("No agents to hire yet", "The Broker can only hire agents in its registry (data/registry.json). Add the agents you bought, then test them with the Inspector."))));
  body.append(el("div", "grid split", form, side));
  const recent = executions.filter(x => /broker/.test(x.agent)).slice(0, 5);
  if (recent.length) body.append(el("section", "card flush", el("div", "card-head spread", el("h2", {}, "Recent jobs"), el("a", { class: "link", href: "#/broker/executions" }, "All executions")), executionTable(recent)));
  return base;
}
