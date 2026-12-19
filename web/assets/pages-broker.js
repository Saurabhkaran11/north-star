// The Broker workspace. A job has its own address, so it can be reloaded, shared or reopened.
// Everything shown about a job comes from its recorded steps; nothing is estimated.
import {
  el, store, need, load, watch, refetch, act, runTool, confirmDialog, LIVE, agents, agentName, can, secs, plural, when,
  badge, stateBadge, stateName, scoreLine, table, emptyState, errorState, skeleton, card, linkButton, field, validate,
  copyButton, renderReply, receipt, progress, modal, download,
} from "./core.js";
import { partsOf, timeline, last, jobFlow, stages, stageName, agentTimes } from "./job.js";
import { toolName, about, took } from "./pages-agents.js";
import { drafts, tabs, bind, noAsk, samples, submitButton, failed } from "./pages-tools.js";

const ui = { exState: "all", exTool: "all", linked: "", from: 0, to: 0 };
const credits = n => plural(n, "credit");
const jobLink = id => "#/broker/job/" + encodeURIComponent(id);

const agentCell = h => (h.address ? el("a", { class: "title", href: "#/agents/" + h.address }, h.name) : el("b", {}, h.name));
const scoreText = s => (s == null ? "not tested" : `${Math.round(s)}`);

const sum = (ledger, kind) => ledger.filter(l => l.kind === kind).reduce((total, l) => total + l.amount, 0);
/** The credits of a job. Segments and figures come from its ledger, entry by entry. */
function credit({ job, ledger, events }) {
  const budget = job?.budget ?? last(events, "planned")?.budget;
  if (budget == null) return null;
  const paid = sum(ledger, "commit"), back = sum(ledger, "release"), held = Math.max(0, sum(ledger, "reserve") - paid - back), left = Math.max(0, budget - paid - held);
  const seg = (cls, n) => { const i = el("i", cls); i.style.flexGrow = n; return n ? i : null; }, cell = (n, label) => el("div", {}, el("dt", {}, label), el("dd", {}, String(n)));
  return el("section", "stack", el("h2", {}, "Credits"),
    el("div", { class: "spend", role: "img", "aria-label": `Of ${credits(budget)}: ${paid} paid, ${held} set aside, ${left} free` }, [seg("paid", paid), seg("held", held), seg("free", left)].filter(Boolean)),
    el("dl", "tally", cell(paid, "paid"), cell(held, "set aside"), cell(left, `free of ${budget}`)),
    el("p", "muted small", back ? `${credits(back)} ${back === 1 ? "was" : "were"} set aside and given back, because the work did not pass its check.` : "Credits are set aside when an agent is hired and paid only when its work passes the check."),
    ledger.length ? el("details", {}, el("summary", {}, `Credit ledger, ${ledger.length === 1 ? "1 entry" : ledger.length + " entries"}`), table({ label: "Credit ledger for this job", pageSize: 0, columns: [{ label: "Entry", cell: l => ({ reserve: "Set aside", commit: "Paid", release: "Given back" }[l.kind] || l.kind) }, { label: "Agent", cell: l => agentName(l.agent_address) }, { label: "Credits", num: true, cell: l => l.amount }, { label: "When", cell: l => new Date(l.at).toLocaleTimeString() }], rows: ledger })) : null);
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
    ...(live ? [] : [{ label: "Status", cell: h => badge(h.state, { ok: "pass", bad: "fail", live: "live" }[h.tone] || "") }])], rows: parts });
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
  const waiting = x.state === "awaiting_approval" && view.approval, times = agentTimes(view, parts), money = credit(view);
  body.append(el("section", { class: "run night", "aria-label": "The run" },
    el("div", "spread", el("div", "row", live ? badge(stageName(view), "live") : stateBadge(x.state), job ? outcome(job) : null), el("span", "muted small", `Started ${when(x.created_at)}${live || waiting ? "" : `, ended after ${secs(took(x))}`}`)),
    stages(view), jobFlow(view, parts), times ? el("div", "stack tight", el("h2", {}, "When each agent worked"), times) : null));
  if (live) body.append(progress(plan ? "Sending each agent its part and checking what comes back." : "Choosing agents that fit the request and the budget.", new Date(x.created_at).getTime()), store.data.background ? el("p", "muted small", "You can leave or reload this page. The job carries on and stays at this address.") : "");

  const main = el("div", "stack"), side = el("div", "stack");
  if (waiting) main.append(approvalCard(view, parts));
  else if (live) { /* the run above says everything there is to say so far */ }
  else if (job?.answer) main.append(card("Result", renderReply(job.answer), el("p", "muted small", "This is the combined answer. Each agent's separate reply is checked and merged, but not stored."), el("div", "row no-print", copyButton("Copy result", job.answer))));
  else if (job) main.append(el("section", "state-error", el("h2", {}, "No agent delivered usable work"), el("p", {}, "There is no result, and nothing was charged. The steps say what went wrong with each agent.")));
  else main.append(card({ failed: "This job failed", cancelled: "This job was cancelled", interrupted: "This job was interrupted", rejected: "Nothing was hired" }[x.state] || "Reply", renderReply(x.error || x.result || "No reason was recorded.")));
  if (parts.length && !waiting) main.append(el("section", "card flush", el("div", "card-head", el("h2", {}, "Why these agents")), choices(parts, false), ...leftOut(job?.dropped || plan?.not_used, job?.unmet || plan?.unmet).map(n => el("div", "pad", n))));
  if (job) main.append(card("Receipt", el("div", "jobs", receipt(job, "h3")), el("div", "row no-print", el("button", { class: "btn sm", type: "button", onclick: () => download(`north-star-receipt-${job.created_at.slice(0, 19).replace(/[:T]/g, "-")}.json`, JSON.stringify(job, null, 2), "application/json") }, "Export receipt (JSON)"), el("button", { class: "btn sm", type: "button", onclick: () => print() }, "Print"))));
  if (money) { money.classList.add("card"); side.append(money); }
  side.append(card("Steps", timeline(events)));
  body.append(el("div", "grid job", main, side));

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
  load("/api/executions/" + encodeURIComponent(id), 0).then(({ value, error }) => {
    if (error) return box.replaceChildren(errorState(error));
    const x = value.execution;
    box.replaceChildren(el("dl", "kv", el("dt", {}, "Tool"), el("dd", {}, toolName(x.agent)), el("dt", {}, "Status"), el("dd", {}, stateBadge(x.state)), el("dt", {}, "Started"), el("dd", {}, when(x.created_at)),
      el("dt", {}, "Took"), el("dd", {}, secs(took(x))), el("dt", {}, "Reference"), el("dd", {}, el("code", {}, x.correlation_id || x.id)), ...(x.error ? [el("dt", {}, "Error"), el("dd", {}, x.error)] : [])),
      el("h3", {}, "Steps"), timeline(value.events), ...(x.input ? [el("details", {}, el("summary", {}, "Request"), el("p", "prose", x.input))] : []), ...(x.result ? [el("details", {}, el("summary", {}, "Reply"), renderReply(x.result))] : []));
  });
  return box;
}
function executionTable(rows) {
  return table({ label: "Executions", pageSize: 15, sortBy: "Started", empty: "No execution matches these filters.", columns: [
    { label: "Tool", sort: x => toolName(x.agent), cell: x => toolName(x.agent) }, { label: "Status", cell: x => stateBadge(x.state) },
    { label: "Request", cell: x => el("span", "wrap", about(x).slice(0, 90)) },
    { label: "Took", num: true, sort: took, cell: x => (LIVE.includes(x.state) ? "…" : secs(took(x))) },
    { label: "Started", sort: x => x.created_at, cell: x => when(x.created_at) },
    { label: "Detail", cell: x => (/broker/.test(x.agent) ? el("a", { class: "link", href: jobLink(x.id) }, "Open job") : el("button", { class: "link", type: "button", onclick: () => modal(`${toolName(x.agent)} execution`, executionDetail(x.id)) }, "Open")) }], rows });
}

// ---------------------------------------------------------------- the workspace
export function broker({ parts, query, rerender }) {
  if (parts[1] === "job" && parts[2]) return jobPage(parts[2], rerender);
  const tab = parts[1] || "", d = drafts.broker, data = store.data, body = el("div", "stack");
  body.append(...[tabs("broker", [["", "New job"], ["receipts", `Receipts${data.jobs.length ? " (" + data.jobs.length + ")" : ""}`], ["executions", "Executions"]], tab)].filter(Boolean));
  const base = { title: "Broker", lede: "Give it a need and a budget. It hires the best-scoring agents, checks their work, and returns one result with a receipt.", crumbs: [], body };
  const ex = tab === "receipts" ? null : need("/api/executions"), executions = ex?.value?.executions || [];

  if (tab === "receipts") {
    body.append(data.jobs.length ? el("div", "jobs", [...data.jobs].reverse().map(j => receipt(j, "h2")))
      : emptyState("The Broker has not run a job yet", "One receipt is kept per job: who was hired, who made them, and whether their work passed the check. Work that fails is not charged.", linkButton("Give it a job", "#/broker", "primary")));
    return base;
  }
  if (tab === "executions") {
    if (location.hash !== ui.linked) { ui.linked = location.hash; if ([...query.keys()].some(k => k !== "open")) Object.assign(ui, { exState: query.get("state") || "all", exTool: query.get("tool") || "all" }); Object.assign(ui, { from: Number(query.get("from")) || 0, to: Number(query.get("to")) || 0 });
      const open = query.get("open"); if (open) queueMicrotask(() => modal("Execution", executionDetail(open))); }
    const active = s => LIVE.includes(s) || s === "awaiting_approval";
    const states = [...new Set(["all", "active", "succeeded", "failed", ui.exState, ...executions.map(x => x.state)])], tools = ["all", ...new Set([...(ui.exTool === "all" ? [] : [ui.exTool]), ...executions.map(x => x.agent)])], out = el("div");
    const draw = () => out.replaceChildren(executionTable(executions.filter(x => (!ui.to || (new Date(x.created_at) >= ui.from && new Date(x.created_at) < ui.to)) && (ui.exState === "all" || (ui.exState === "active" ? active(x.state) : x.state === ui.exState)) && (ui.exTool === "all" || x.agent === ui.exTool))));
    const pick = (key, options, label, name = v => v) => { const s = el("select", { onchange: e => { ui[key] = e.target.value; draw(); } }, options.map(o => el("option", { value: o, selected: ui[key] === o }, o === "all" ? "All" : name(o)))); return field(label, s); };
    if (ex?.error) body.append(errorState(ex.error, rerender));
    else if (!ex) body.append(skeleton());
    else if (!executions.length) body.append(emptyState("No executions yet", "Every request to the Inspector, Listing Doctor or Broker is recorded here with its steps.", linkButton("Give the Broker a job", "#/broker", "primary")));
    else { draw(); body.append(el("div", "toolbar", pick("exState", states, "Status", s => (s === "active" ? "Active" : stateName(s))), pick("exTool", tools, "Tool", toolName)), ui.to ? el("p", "row", `Only runs started from ${when(new Date(ui.from))} to ${when(new Date(ui.to))}.`, el("a", { class: "link", href: "#/broker/executions" }, "Show all times")) : "", out); }
    return base;
  }

  // New job
  const needBox = bind(d, "need", el("textarea", { name: "need", required: true, rows: 4, maxLength: 3000, placeholder: "Launch my winter pop-up shop: a name, flyer text and an opening-week plan." }));
  needBox.value = d.need;
  const budget = bind(d, "budget", el("input", { name: "budget", type: "number", required: true, min: 1, max: 10000, value: d.budget }));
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
  // Redrawn on its own as the budget is typed: redrawing the form would swallow the click on its button.
  const pool = el("section", "card flush"), drawPool = () => pool.replaceChildren(
    el("div", "card-head", el("h2", {}, "Agents the Broker can choose from"), el("p", "muted small", `${listed.filter(a => a.price <= Number(d.budget)).length} of ${listed.length} fit a budget of ${credits(Number(d.budget) || 0)} on their own. It picks by test score, price and fit, and hires at most three. You can turn its plan down, but not choose the agents yourself.`)),
    listed.length ? table({ label: "Agents available to hire", pageSize: 6, sortBy: "Score", columns: [
      { label: "Agent", cell: a => el("a", { class: "title", href: "#/agents/" + a.address }, a.name) }, { label: "Score", sort: a => a.card?.total ?? -1, cell: a => scoreLine(a.card) },
      { label: "Price", num: true, sort: a => a.price, cell: a => a.price }, { label: "Fits budget", cell: a => (a.price <= Number(d.budget) ? badge("Yes", "pass") : badge("Over budget", "fail")) }], rows: listed })
      : el("div", "pad", emptyState("No agents to hire yet", "The Broker can only hire agents in its registry (data/registry.json). Add the agents you bought, then test them with the Inspector.")));
  budget.addEventListener("input", drawPool); drawPool(); side.append(pool);
  body.append(el("div", "grid split", form, side));
  const recent = executions.filter(x => /broker/.test(x.agent)).slice(0, 5);
  if (recent.length) body.append(el("section", "card flush", el("div", "card-head spread", el("h2", {}, "Recent jobs"), el("a", { class: "link", href: "#/broker/executions" }, "All executions")), executionTable(recent)));
  return base;
}
