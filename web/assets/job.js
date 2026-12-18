// How a job is drawn. The Broker's job page and the public page both use this, so the
// preview a visitor sees is the product itself, fed a recorded run.
import { el, svg, badge, agents, plural, LIVE } from "./core.js";

// ---------------------------------------------------------------- what each recorded step means
export const EVENT_TEXT = {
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
/** `latest` keeps only the newest steps; times still count from the first one. */
export function timeline(events, latest = events.length) {
  if (!events.length) return el("p", "muted small", "No steps recorded yet.");
  return el("ol", "timeline", events.slice(-latest).map(e => el("li", tone(e), el("span", "wrap", (EVENT_TEXT[e.kind] || (() => e.kind.replace(/_/g, " ")))(e.data || {})), el("time", { dateTime: e.at, title: new Date(e.at).toLocaleTimeString() }, `+${((new Date(e.at) - new Date(events[0].at)) / 1000).toFixed(1)}s`))));
}
export const last = (events, kind) => events.filter(e => e.kind === kind).at(-1)?.data;

/** The parts of the job and where each stands, worked out from the recorded steps. */
export function partsOf({ execution: x, events, job }) {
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

// ---------------------------------------------------------------- the graph
/** Columns of nodes with curved edges. The edges are measured from where the nodes land, and
    again whenever the size changes. On a phone the columns stack and the text says the order. */
export function flow({ label, columns, edges }) {
  const lines = svg("svg", { "aria-hidden": "true" }), at = new Map();
  const root = el("div", { class: "flow", role: "group", "aria-label": label }, columns.map(col => el("div", "flow-col", col.map(n => {
    const node = el("div", "flow-node " + (n.tone || ""), n.body); at.set(n.id, node); return node;
  }))));
  root.prepend(lines);
  const draw = () => {
    const o = root.getBoundingClientRect();
    lines.replaceChildren(...edges.flatMap(([from, to, tone = ""]) => {
      const a = at.get(from)?.getBoundingClientRect(), b = at.get(to)?.getBoundingClientRect();
      if (!a || !b) return [];
      const x1 = a.right - o.left, y1 = a.top + a.height / 2 - o.top, x2 = b.left - o.left, y2 = b.top + b.height / 2 - o.top, bend = (x2 - x1) / 2;
      return [svg("path", { class: "edge " + tone, d: `M${x1} ${y1}C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}` }), svg("circle", { class: tone, cx: x2, cy: y2, r: 3.5 })];
    }));
  };
  new ResizeObserver(draw).observe(root);
  return el("div", { class: "flow-frame" }, root);
}
/** A job as a graph: the request, each hired agent after the ones it depends on, the result. */
export function jobFlow(view, parts, { link = true } = {}) {
  const { execution: x, job, events } = view, key = name => name.toLowerCase();
  const needs = p => [...(p.depends_on || []), ...(p.replaces ? [p.replaces] : [])].map(key).filter(n => n !== key(p.name) && parts.some(q => key(q.name) === n));
  const depth = (p, seen = []) => Math.max(0, ...needs(p).filter(n => !seen.includes(n)).map(n => 1 + depth(parts.find(q => key(q.name) === n), [...seen, n])));
  const layers = [];
  for (const p of parts) (layers[depth(p)] ||= []).push(p);
  const done = parts.filter(p => p.tone === "ok"), pending = LIVE.includes(x.state) || x.state === "awaiting_approval";
  const result = job?.answer || (x.state === "succeeded" && done.length) ? "ok" : pending ? "idle" : "bad";
  const need = job?.need || last(events, "planned")?.need || x.input || x.summary || "";
  const tone = p => p.tone || "idle";
  const node = p => ({ id: key(p.name), tone: tone(p), body: [
    el("header", {}, link && p.address ? el("a", { class: "title", href: "#/agents/" + p.address }, p.name) : el("span", {}, p.name), badge(p.state, { ok: "pass", bad: "fail", live: "live" }[p.tone] || "")),
    el("span", "muted", [p.creator ? `by ${p.creator}` : "", p.price == null ? "" : plural(p.price, "credit"), p.attempts > 1 ? `${p.attempts} attempts` : ""].filter(Boolean).join(", ")),
    p.replaces ? el("span", {}, `Stands in for ${p.replaces}`) : null,
    p.depends_on?.length ? el("span", {}, `Uses the result of ${p.depends_on.map(n => parts.find(q => key(q.name) === n)?.name || n).join(" and ")}`) : null,
    p.why_not ? el("span", {}, p.why_not) : null].filter(Boolean) });
  const feeds = new Set(parts.flatMap(needs));
  const edges = parts.flatMap(p => {
    const from = needs(p), state = tone(p);
    return [...(from.length ? from : ["request"]).map(n => [n, key(p.name), state === "bad" ? "bad" : state]), ...(feeds.has(key(p.name)) && p.tone !== "ok" ? [] : [[key(p.name), "result", p.tone === "ok" ? "ok" : p.tone === "bad" ? "bad" : "idle"]])];
  });
  return flow({ label: "How the job is split and combined", edges, columns: [
    [{ id: "request", tone: "", body: [el("header", {}, el("span", {}, "Request")), el("span", "muted", need.length > 120 ? need.slice(0, 117).trimEnd() + "…" : need)] }],
    ...(layers.length ? layers.map(list => list.map(node)) : [[{ id: "plan", tone: pending ? "live" : "idle", body: [el("header", {}, el("span", {}, pending ? "Choosing agents" : "No agent was hired"))] }]]),
    [{ id: "result", tone: result, body: [el("header", {}, el("span", {}, { ok: "One combined result", idle: "Result to come", bad: "No result" }[result])), parts.length ? el("span", "muted", `${done.length} of ${parts.length} parts delivered`) : null].filter(Boolean) }],
  ] });
}
