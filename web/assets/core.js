// Shared pieces: DOM helpers, the API client, the data store and every reusable component.
// Everything agents send back is other people's text. It is only ever inserted as text
// nodes, never parsed as HTML (a test checks that no script here does).

export const WEIGHTS = { answers: 30, speed: 15, quality: 40, consistency: 15 };
export const PART_LABELS = { answers: "Answers at all", speed: "Speed", quality: "Quality", consistency: "Consistency" };
export const PART_HELP = {
  answers: "The share of test messages answered within the time limit.",
  speed: "Full marks at a median reply of 5 seconds or less, none at 60.",
  quality: "A language model answers four yes-or-no questions about each reply.",
  consistency: "Repeat replies come back in the same format, at a similar length, meaning the same.",
};
export const BANDS = [
  { key: "nice", label: "Worked as claimed", min: 70, badge: "pass" },
  { key: "mixed", label: "Answered, with problems", min: 40, badge: "warn" },
  { key: "naughty", label: "Did not deliver", min: 0, badge: "fail" },
];
export const UNTESTED = { key: "untested", label: "Not tested", badge: "" };
const SVG = "http://www.w3.org/2000/svg";
const TICK = "M5 12.5l4.5 4.5L19 7.5", CROSS = "M6 6l12 12M18 6L6 18";

// ---- DOM ----
export const $ = id => document.getElementById(id);
export function el(tag, attrs, ...children) {
  const node = document.createElement(tag);
  if (typeof attrs === "string") node.className = attrs;
  else if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (k in node && k !== "list" && k !== "form") node[k] = v;
    else node.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) node.append(c);
  return node;
}
export function svg(tag, attrs = {}, ...children) {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) node.setAttribute(k, v);
  for (const c of children.flat()) if (c != null) node.append(c);
  return node;
}
export const icon = d => svg("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" }, svg("path", { d }));

// ---- formatting ----
export const band = total => BANDS.find(b => total >= b.min);
export const bandOf = card => (card ? band(card.total) : UNTESTED);
export const shortAddr = a => (a && a.length > 20 ? a.slice(0, 10) + "…" + a.slice(-6) : a || "");
export const when = iso => (iso ? new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");
export const day = iso => new Date(iso).toLocaleDateString([], { month: "short", day: "numeric" });
export const num = (n, digits = 0) => (n == null || Number.isNaN(n) ? "n/a" : Number(n).toLocaleString([], { maximumFractionDigits: digits, minimumFractionDigits: digits }));
export const plural = (n, word) => `${num(n)} ${word}${n === 1 ? "" : "s"}`;
export function ago(iso) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}
export const mean = xs => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
export const RANGES = [{ key: "24h", label: "24 hours", ms: 864e5 }, { key: "7d", label: "7 days", ms: 6048e5 }, { key: "30d", label: "30 days", ms: 2592e6 }, { key: "all", label: "All time", ms: Infinity }];
export const inRange = (iso, key) => Date.now() - new Date(iso).getTime() <= RANGES.find(r => r.key === key).ms;

// ---- API client ----
const KEY = "northstar-key";
export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const authHeaders = () => { const k = sessionStorage.getItem(KEY); return k ? { Authorization: "Bearer " + k } : {}; };
export const api = {
  hasKey: () => !!sessionStorage.getItem(KEY),
  setKey: k => (k ? sessionStorage.setItem(KEY, k) : sessionStorage.removeItem(KEY)),
  async get(path) {
    let res;
    try { res = await fetch(path, { cache: "no-store", headers: authHeaders() }); }
    catch { throw new ApiError(0, "The server did not respond. Check that North Star is running, then try again."); }
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new ApiError(res.status, body.reply || { 401: "Sign in with an access key.", 403: "Your role does not allow this.", 404: "This server does not provide that." }[res.status] || `The server answered ${res.status}.`);
    }
    return res.json();
  },
  async post(path, body = {}) {
    let res;
    try { res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json", ...authHeaders() }, body: JSON.stringify(body) }); }
    catch { throw new ApiError(0, "The server did not respond. Check that North Star is running, then try again."); }
    const answer = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(res.status, answer.reply || `The server answered ${res.status}.`);
    return answer;
  },
  async ask(tool, text) {
    let res;
    try { res = await fetch("/api/ask", { method: "POST", headers: { "Content-Type": "application/json", ...authHeaders() }, body: JSON.stringify({ tool, text }) }); }
    catch { return { ok: false, reply: "The server stopped responding before it answered. Nothing was saved; send it again.", seconds: 0 }; }
    try { return await res.json(); }
    catch { return { ok: false, reply: `The server answered ${res.status} with nothing readable. Send it again.`, seconds: 0 }; }
  },
};

// ---- store: one copy of server data, refreshed on a timer only while the tab is visible ----
export const store = {
  data: null, error: null, raw: "",
  cache: {},           // other endpoints, by path: { value, error, at }
  runs: {},            // tool -> { id, busy, started, input, view, answer }: the latest run from each form
  views: {},           // execution id -> { value, error }: everything recorded about one execution
  listeners: new Set(),
  seen: Date.now(),    // notifications newer than this are unread
};
export const subscribe = fn => { store.listeners.add(fn); return () => store.listeners.delete(fn); };
const emit = () => store.listeners.forEach(fn => fn());
export async function refresh() {
  try {
    const res = await fetch("/api/data", { cache: "no-store", headers: authHeaders() });
    if (res.status === 401 || res.status === 403) { store.error = new ApiError(res.status, res.status === 401 ? "Sign in with an access key." : "Your key cannot view this."); store.data = null; emit(); return; }
    if (!res.ok) throw new ApiError(res.status, `The server answered ${res.status}.`);
    const text = await res.text();
    const changed = text !== store.raw || store.error;
    store.error = null;
    if (changed) { store.raw = text; store.data = JSON.parse(text); for (const c of Object.values(store.cache)) c.at = 0; emit(); }
  } catch (e) {
    const was = store.error;
    store.error = e instanceof ApiError ? e : new ApiError(0, "Not connected. The server did not respond.");
    if (!was) emit();
  }
}
/** Fetch another endpoint through the cache. `maxAge` in ms; returns { value, error }. */
export async function load(path, maxAge = 5000) {
  const hit = store.cache[path];
  if (hit && Date.now() - hit.at < maxAge) return hit;
  try { store.cache[path] = { value: await api.get(path), error: null, at: Date.now() }; }
  catch (error) { store.cache[path] = { value: hit?.value ?? null, error, at: Date.now() }; }
  return store.cache[path];
}
const pending = {};
/** For render functions: the cached answer for `path` if there is one, and a fetch in the
    background (followed by a re-render) when it is missing or older than `maxAge`. */
export function need(path, maxAge = 8000) {
  const hit = store.cache[path];
  if (hit && Date.now() - hit.at < maxAge) return hit;
  if (!pending[path]) pending[path] = load(path, 0).then(() => { delete pending[path]; emit(); });
  return hit || null;
}
export const can = permission => (store.data?.permissions ? store.data.permissions.includes(permission) : permission === "data:read" || permission === "agent:ask");

// ---- executions: work the server carries on with, whether or not this page stays open ----
export const LIVE = ["received", "running"];
const RUNS = "northstar-runs", randomKey = () => [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, "0")).join("");
const keep = (key, value) => { try { sessionStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked: only a reload is affected */ } };
const kept = key => { try { return JSON.parse(sessionStorage.getItem(key)); } catch { return null; } };
export const session = { keep, kept };
const following = {};

function setView(id, value, error = null) {
  const before = store.views[id], run = Object.entries(store.runs).find(([, r]) => r.id === id);
  if (before && !error && JSON.stringify(before.value) === JSON.stringify(value) && !before.error) return;
  store.views[id] = { value: value ?? before?.value ?? null, error };
  // A serverless copy forgets finished work, so this tab keeps what it was given.
  if (value && store.data && !store.data.background) keep("northstar-view-" + id, value);
  if (run) settleRun(run[1], store.views[id]);
  emit();
}
function settleRun(run, { value, error }) {
  if (!value) { run.busy = false; run.answer = { ok: false, reply: error?.status === 404 ? "The server no longer has this run. Start it again." : error?.message, seconds: 0 }; return; }
  const x = value.execution;
  run.view = value; run.busy = LIVE.includes(x.state);
  run.answer = run.busy ? null : { ok: ["succeeded", "awaiting_approval", "rejected"].includes(x.state), reply: x.result || x.error, seconds: (new Date(x.updated_at) - new Date(x.created_at)) / 1000, correlation_id: x.correlation_id };
}
/** Follow an execution until it ends or needs an answer. Calling it again is free.
 *  `leaving` is the state an answer was just given in: the agent needs a moment to act on it,
 *  so that state does not count as an ending for the first few seconds. */
export function watch(id, leaving = "") {
  if (following[id]) return following[id];
  const asked = Date.now();
  const settled = v => v && !LIVE.includes(v.execution.state) && !(v.execution.state === leaving && Date.now() - asked < 10000);
  if (settled(store.views[id]?.value) || store.views[id]?.error) return Promise.resolve(store.views[id].value);
  return following[id] = (async () => {
    const began = Date.now(); let misses = 0, sawWork = false;
    for (;;) {
      if (!document.hidden || !store.views[id]) {
        try {
          const value = await api.get("/api/executions/" + encodeURIComponent(id));
          misses = 0; sawWork ||= !settled(value);
          if (settled(value)) { for (const c of Object.values(store.cache)) c.at = 0; await refresh(); delete following[id]; setView(id, value); if (sawWork) announce(value); return value; }
          setView(id, value);
        } catch (error) {
          const saved = kept("northstar-view-" + id);
          if (saved) { delete following[id]; setView(id, saved); return saved; }
          if (error.status || ++misses >= 5) { delete following[id]; setView(id, null, error); return null; }
        }
      }
      await new Promise(r => setTimeout(r, Date.now() - began < 30000 ? 900 : 2500));
    }
  })();
}
export const refetch = id => { delete store.views[id]; return watch(id); };
function announce({ execution: x }) {
  const name = { "northstar-inspector": "Evaluation", "northstar-listing-doctor": "Listing" }[x.agent] || "Job";
  const [text, tone] = { succeeded: [name + " finished", ""], awaiting_approval: ["The plan is ready for your answer", ""], rejected: ["Nothing was hired", ""], cancelled: [name + " cancelled", ""] }[x.state] || [name + " did not complete", "error"];
  toast(text, tone);
}
const remember = () => keep(RUNS, Object.fromEntries(Object.entries(store.runs).filter(([, r]) => r.id).map(([tool, { id, started, input }]) => [tool, { id, started, input }])));
/** Pick up the runs this tab had started before it was reloaded. */
export function restoreRuns() {
  for (const [tool, run] of Object.entries(kept(RUNS) || {})) { store.runs[tool] = { ...run, busy: true }; watch(run.id); }
}
/** Start work. `onstart(id)` fires as soon as the server has recorded it. Resolves when it ends. */
export async function runTool(tool, text, input = {}, onstart = null) {
  const run = store.runs[tool] = { busy: true, started: Date.now(), input }, key = randomKey();
  emit();
  const begin = () => api.post("/api/executions", { tool, text, key });
  let view;
  // If the answer was lost on the way, asking again with the same key cannot start it twice.
  try { view = await begin().catch(error => { if (error.status) throw error; return begin(); }); }
  catch (error) { run.busy = false; run.answer = { ok: false, reply: error.message, seconds: 0 }; emit(); toast("That request did not start", "error"); return run.answer; }
  run.id = view.execution.id;
  remember();
  const live = LIVE.includes(view.execution.state);
  if (!live) { for (const c of Object.values(store.cache)) c.at = 0; await refresh(); }
  setView(run.id, view);
  onstart?.(run.id);
  if (live) await watch(run.id); else announce(view);
  return run.answer;
}
/** Approve, reject or cancel. Shows what the server says, never a guess. */
export async function act(id, action) {
  try {
    const before = store.views[id]?.value?.execution.state;
    const value = await api.post(`/api/executions/${encodeURIComponent(id)}/${action}`), now = value.execution.state;
    setView(id, value);
    if (LIVE.includes(now) || now === before) await watch(id, now === "awaiting_approval" ? now : ""); else { for (const c of Object.values(store.cache)) c.at = 0; await refresh(); announce(value); }
  } catch (error) { toast(error.message, "error"); if (error.status === 409) refetch(id); }
}
export function confirmDialog({ title, text, action, tone = "primary" }) {
  return new Promise(resolve => {
    let yes = false;
    const d = modal(title, el("div", "stack", el("p", {}, text), el("div", "row", el("button", { class: "btn " + tone, type: "button", onclick: () => { yes = true; d.close(); } }, action), el("button", { class: "btn", type: "button", onclick: () => d.close() }, "Go back"))));
    d.addEventListener("close", () => resolve(yes));
  });
}

// ---- agents: registry and scorecards joined ----
const STOP = new Set("a an and the for of to in on with any from that this your my it its is are be by or as at into text agent agents".split(" "));
export function tagsFor(text) {
  const words = (text || "").toLowerCase().match(/[a-z][a-z-]{2,}/g) || [];
  return [...new Set(words.filter(w => !STOP.has(w)))].slice(0, 4);
}
export function agents() {
  const d = store.data;
  if (!d) return [];
  const byAddr = new Map();
  for (const r of d.registry || []) byAddr.set(r.address, { ...r, listed: true });
  for (const [address, card] of Object.entries(d.scorecards || {})) byAddr.set(address, { ...(byAddr.get(address) || { address, listed: false }), card });
  return [...byAddr.values()].map(a => ({
    ...a,
    name: a.name || d.names?.[a.address] || shortAddr(a.address),
    card: a.card || null,
    band: bandOf(a.card),
    // "Verified" has one meaning everywhere: a fully graded test that scored 70 or more.
    verified: !!(a.card && a.card.graded !== false && a.card.total >= 70),
    tags: tagsFor(a.capability || a.card?.claim),
  }));
}
export const agentName = address => agents().find(a => a.address === address)?.name || shortAddr(address);

// ---- components ----
export function badge(label, tone = "", title) { return el("span", { class: "badge " + tone, title }, label); }
export const statusBadge = a => (a.verified ? badge("Verified", "pass", "A fully graded test scored 70 or more") : a.card ? badge(a.band.label, a.band.badge) : badge("Not tested"));
const STATE_TONE = { succeeded: "pass", failed: "fail", cancelled: "warn", rejected: "warn", running: "", received: "", awaiting_approval: "warn", interrupted: "warn" };
const STATE_LABEL = { received: "starting", awaiting_approval: "waiting for approval", rejected: "plan rejected" };
export const stateBadge = state => badge(STATE_LABEL[state] || (state || "unknown").replace(/_/g, " "), STATE_TONE[state] ?? "");

export function ticks(card) {
  const box = el("span", { class: "ticks", role: "img", "aria-label": `Answered ${card.replies} of ${card.runs} test messages` });
  for (let i = 0; i < card.runs; i++) box.append(svg("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" }, svg("path", { d: i < card.replies ? TICK : CROSS })));
  return box;
}
export function scoreLine(card) {
  if (!card) return el("span", "muted", "Not tested");
  const parts = el("span", { class: "parts", role: "img", "aria-label": Object.keys(WEIGHTS).map(k => `${PART_LABELS[k]} ${Math.round(card.parts[k])} of ${WEIGHTS[k]}`).join(", ") });
  for (const [key, weight] of Object.entries(WEIGHTS)) {
    const fill = el("i"); fill.style.width = (100 * card.parts[key] / weight) + "%";
    const seg = el("span", "part" + (key === "quality" ? " judged" : ""), fill); seg.style.flex = weight;
    parts.append(seg);
  }
  return el("span", "scoreline " + band(card.total).key, el("b", {}, String(Math.round(card.total))), parts);
}
/** The four measured parts with their numbers and what each one means. */
export function breakdown(card) {
  const box = el("div", "breakdown");
  for (const [key, weight] of Object.entries(WEIGHTS)) {
    const fill = el("i"); fill.style.width = (100 * card.parts[key] / weight) + "%";
    const graded = key !== "quality" || card.graded !== false;
    box.append(el("div", "line",
      el("b", {}, PART_LABELS[key]), el("span", { class: "bar" + (key === "quality" ? " judged" : ""), "aria-hidden": "true" }, fill),
      el("span", {}, graded ? `${num(card.parts[key], card.parts[key] % 1 ? 1 : 0)} of ${weight}` : "not graded"),
      el("p", "why", PART_HELP[key])));
  }
  return box;
}
/** Everything a score rests on: the reason, what was claimed, what was sent, each test case. */
export function evidence(card) {
  const b = band(card.total);
  const box = el("div", "stack evidence");
  box.append(el("div", "row", el("span", "bigscore " + b.key, String(Math.round(card.total)), el("small", {}, card.graded === false ? " /60" : " /100")),
    el("div", "stack tight " + b.key, el("div", "row", ticks(card), card.graded === false ? badge("Quality not graded", "warn") : badge(b.label, b.badge)),
      el("span", "muted small", `Tested ${when(card.created_at)}. ${card.median_latency_s == null ? "No reply" : `Median reply ${card.median_latency_s.toFixed(1)}s`}.`))));
  box.append(el("p", {}, el("b", {}, "Why this score: "), card.reason || "No reason was recorded."));
  box.append(breakdown(card));
  const facts = el("dl", "kv");
  facts.append(el("dt", {}, "Listing claims"), el("dd", {}, el("q", {}, card.claim || "nothing stated")));
  facts.append(el("dt", {}, "Test message"), el("dd", {}, el("q", {}, card.test_prompt || "written by the Inspector from the claim")));
  facts.append(el("dt", {}, "Replies"), el("dd", {}, `${card.replies} of ${card.runs} runs${card.graded_replies ? `, ${card.graded_replies} graded` : ""}`));
  facts.append(el("dt", {}, "Consistency checked by"), el("dd", {}, card.semantic_checked ? "format, length and meaning" : "format and length only"));
  box.append(facts);
  if ((card.cases || []).length) {
    box.append(el("h3", {}, "Test cases"), table({
      label: "Test cases in this evaluation",
      columns: [
        { label: "Test message", cell: c => el("span", "wrap", c.prompt) },
        { label: "Answered", cell: c => `${c.replies} of ${c.runs}`, num: true },
        { label: "Quality", cell: c => (c.quality == null ? "not graded" : `${num(c.quality, 1)} of 40`), num: true },
        { label: "Outcome", cell: c => (c.replies === 0 ? badge("No reply", "fail") : c.quality == null ? badge("Not graded", "warn") : c.quality >= 28 ? badge("Passed", "pass") : badge("Weak answer", "warn")) },
      ], rows: card.cases, pageSize: 0,
    }));
  }
  for (const f of card.flags || []) box.append(el("p", "banner", "Warning: " + f));
  for (const n of card.notes || []) box.append(el("p", "muted small", n));
  box.append(el("p", "muted small", "Quality is an automated opinion from a language model, not a guarantee. Replies themselves are not stored, so they cannot be shown side by side."));
  return box;
}

/** One agent: what its listing says, then what its latest test found. */
export function agentCard(a, { href, extra } = {}) {
  const c = a.card;
  return el("article", "agent-card", el("header", {}, el("div", {}, el("h3", {}, el("a", { href }, a.name)), el("span", "muted small", a.creator ? `by ${a.creator}` : shortAddr(a.address))), a.price == null ? null : el("span", "price", a.price === 0 ? "Free" : plural(a.price, "credit"))),
    el("p", "wrap", a.capability || c?.claim || "The listing does not say what it does."),
    el("div", "stack", scoreLine(c), el("div", "spread", statusBadge(a), extra || null),
      el("div", "facts", c ? [el("span", {}, `Answered ${c.replies} of ${c.runs}`), el("span", {}, c.median_latency_s == null ? "No reply time" : `Replies in ${c.median_latency_s < .1 ? "under 0.1" : c.median_latency_s.toFixed(1)}s`)] : el("span", {}, "No evidence yet"))));
}

/** A sortable, paged table. columns: { label, cell(row), sort?(row), num? } */
export function table({ label, columns, rows, pageSize = 10, sortBy = null, sortDir = "desc", empty = "Nothing to show." }) {
  const state = { page: 0, sortBy, sortDir };
  const wrap = el("div", { class: "table-wrap", tabIndex: 0, role: "region", "aria-label": label }); // focusable, so it can be scrolled from the keyboard
  const refocus = i => { const b = wrap.querySelectorAll(".pager button"); (b[i] && !b[i].disabled ? b[i] : b[1 - i])?.focus(); };
  function draw() {
    let data = [...rows];
    const col = columns.find(c => c.label === state.sortBy && c.sort);
    if (col) data.sort((a, b) => { const x = col.sort(a), y = col.sort(b); return (x < y ? -1 : x > y ? 1 : 0) * (state.sortDir === "asc" ? 1 : -1); });
    const pages = pageSize ? Math.max(1, Math.ceil(data.length / pageSize)) : 1;
    state.page = Math.min(state.page, pages - 1);
    const shown = pageSize ? data.slice(state.page * pageSize, (state.page + 1) * pageSize) : data;
    const head = el("tr", {}, columns.map(c => {
      const th = el("th", { scope: "col", class: c.num ? "num" : "" });
      if (c.sort) {
        const active = state.sortBy === c.label;
        if (active) th.setAttribute("aria-sort", state.sortDir === "asc" ? "ascending" : "descending");
        th.append(el("button", { type: "button", "data-col": c.label, onclick: () => { state.sortDir = active && state.sortDir === "desc" ? "asc" : "desc"; state.sortBy = c.label; draw(); [...wrap.querySelectorAll("th button")].find(b => b.dataset.col === c.label)?.focus(); } }, c.label, el("span", { "aria-hidden": "true" }, active ? (state.sortDir === "asc" ? "↑" : "↓") : "↕")));
      } else th.textContent = c.label;
      return th;
    }));
    const body = el("tbody", {}, shown.length ? shown.map(r => el("tr", {}, columns.map(c => { const v = c.cell(r); return el("td", c.num ? "num" : "", v == null ? "" : v); })))
      : el("tr", {}, el("td", { colSpan: columns.length, class: "muted" }, empty)));
    const kids = [el("table", {}, el("caption", "sr", label), el("thead", {}, head), body)];
    if (pageSize && data.length > pageSize) {
      kids.push(el("div", "pager", el("span", { role: "status" }, `${state.page * pageSize + 1} to ${Math.min(data.length, (state.page + 1) * pageSize)} of ${data.length}`),
        el("div", "row", el("button", { class: "btn sm", type: "button", disabled: state.page === 0, onclick: () => { state.page--; draw(); refocus(0); } }, "Previous"),
          el("button", { class: "btn sm", type: "button", disabled: state.page >= pages - 1, onclick: () => { state.page++; draw(); refocus(1); } }, "Next"))));
    }
    wrap.replaceChildren(...kids);
  }
  draw();
  return wrap;
}

export function emptyState(title, text, action) { return el("div", "empty", el("h2", {}, title), el("p", {}, text), action || null); }
export function errorState(error, retry) {
  return el("div", { class: "state-error", role: "alert" }, el("h2", {}, "This could not be loaded"), el("p", {}, error.message || String(error)),
    retry ? el("button", { class: "btn sm", type: "button", onclick: retry }, "Try again") : null);
}
export const skeleton = (tall = false) => el("div", { class: "skeleton", "aria-busy": "true", "aria-label": "Loading" }, el("i", tall ? "tall" : ""), el("i"), el("i"));
export function stat(label, value, hint) { return el("div", "stat", el("dt", {}, label), el("dd", {}, value), hint ? el("dd", "hint", hint) : null); }
export function card(title, ...children) { return el("section", "card stack", title ? el("h2", {}, title) : null, ...children); }
export function linkButton(label, href, cls = "") { return el("a", { class: "btn " + cls, href }, label); }

export function segmented(name, options, value, onchange) {
  const box = el("fieldset", "seg", el("legend", "sr", name));
  for (const o of options) box.append(el("label", {}, el("input", { type: "radio", name, value: o.key, checked: o.key === value, onchange: () => onchange(o.key) }), el("span", {}, o.label)));
  return box;
}
export function chips(name, options, value, onchange) {
  const box = el("fieldset", "chips", el("legend", "sr", name));
  for (const o of options) box.append(el("label", {}, el("input", { type: "radio", name, value: o.key, checked: o.key === value, onchange: () => onchange(o.key) }), el("span", {}, o.label, o.n == null ? null : el("b", {}, String(o.n)))));
  return box;
}
export function field(label, control, { hint, id, cls = "" } = {}) {
  control.id = control.id || id || "f-" + Math.random().toString(36).slice(2, 8);
  const kids = [el("label", { htmlFor: control.id }, label), control];
  if (hint) { const h = el("span", { class: "hint", id: control.id + "-hint" }, hint); control.setAttribute("aria-describedby", h.id); kids.push(h); }
  kids.push(el("span", { class: "err", id: control.id + "-err", role: "alert" }));
  return el("div", "field " + cls, kids);
}
/** Show each invalid control's own message beside it and focus the first. True when valid. */
export function validate(form) {
  let first = null;
  for (const c of form.elements) {
    if (!c.willValidate) continue;
    const err = $(c.id + "-err");
    const bad = !c.checkValidity();
    c.setAttribute("aria-invalid", bad);
    if (err) err.textContent = bad ? (c.dataset.error && !c.validity.valueMissing ? c.dataset.error : c.validationMessage) : "";
    if (bad && !first) first = c;
  }
  first?.focus();
  return !first;
}

export function copyButton(label, text, cls = "btn sm") {
  const b = el("button", { class: cls, type: "button" }, label);
  b.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(text); toast("Copied"); }
    catch { toast("Copy failed. Select the text instead.", "error"); }
  });
  return b;
}
export function download(filename, text, type = "text/plain") {
  const a = el("a", { href: URL.createObjectURL(new Blob([text], { type })), download: filename });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast(`Saved ${filename}`);
}
export const csv = rows => rows.map(r => r.map(v => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");

export function toast(message, tone = "") {
  const t = el("div", { class: "toast " + tone, role: tone === "error" ? "alert" : "status" }, el("span", {}, message), el("button", { type: "button", onclick: () => t.remove() }, "Dismiss"));
  $("toasts").append(t);
  setTimeout(() => t.remove(), tone === "error" ? 9000 : 4000);
}
export function modal(title, body) {
  const d = el("dialog", { "aria-label": title });
  const close = el("button", { class: "btn sm quiet", type: "button", onclick: () => d.close() }, "Close");
  d.append(el("div", "dlg-head", el("h2", {}, title), close), el("div", "dlg-body", body));
  d.addEventListener("close", () => d.remove());
  d.addEventListener("click", e => { if (e.target === d) d.close(); });
  document.body.append(d);
  d.showModal();
  return d;
}
export function progress(text, started) {
  const clock = el("span", "muted small");
  const tick = () => { clock.textContent = `${Math.round((Date.now() - started) / 1000)}s so far`; };
  tick();
  const timer = setInterval(() => (clock.isConnected ? tick() : clearInterval(timer)), 1000);
  return el("div", { class: "progress", role: "status" }, el("p", {}, text), el("div", { class: "pings", "aria-hidden": "true" }, el("i", "from"), el("span"), el("span"), el("i", "to")), clock);
}

// Agents reply in light Markdown. Build DOM for the handful of forms they use.
function inline(parent, text) {
  text.split(/(\*\*[^*]+\*\*|`[^`]+`)/).forEach(piece => {
    if (piece.startsWith("**") && piece.endsWith("**") && piece.length > 4) parent.append(el("strong", {}, piece.slice(2, -2)));
    else if (piece.startsWith("`") && piece.endsWith("`") && piece.length > 2) parent.append(el("code", {}, piece.slice(1, -1)));
    else if (piece) parent.append(document.createTextNode(piece));
  });
}
export function renderReply(text) {
  const box = el("div", "reply");
  const lines = (text || "").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    if (/^-{3,}$/.test(line.trim())) { box.append(el("hr")); continue; }
    if (line.trim().startsWith("|")) {
      const head = el("thead"), body = el("tbody"); let first = true;
      for (; i < lines.length && lines[i].trim().startsWith("|"); i++) {
        const cells = lines[i].trim().replace(/^\||\|$/g, "").split("|").map(c => c.trim());
        if (cells.every(c => /^:?-+:?$/.test(c))) continue;
        const tr = el("tr");
        cells.forEach(c => { const cell = el(first ? "th" : "td", first ? { scope: "col" } : {}); inline(cell, c); tr.append(cell); });
        (first ? head : body).append(tr); first = false;
      }
      i--; box.append(el("div", { class: "scroll", tabIndex: 0, role: "region", "aria-label": "Table in the reply" }, el("table", {}, head, body))); continue;
    }
    if (/^\s*[-*]\s+/.test(line)) {
      const ul = el("ul");
      for (; i < lines.length && /^\s*[-*]\s+/.test(lines[i]); i++) { const li = el("li"); inline(li, lines[i].replace(/^\s*[-*]\s+/, "")); ul.append(li); }
      i--; box.append(ul); continue;
    }
    const p = el("p"); inline(p, line); box.append(p);
  }
  return box;
}
export function receipt(j, heading = "h3") {
  const lines = el("ul", "lines");
  for (const h of j.hires || []) {
    const score = h.score == null ? "not tested" : `scored ${Math.round(h.score)}`;
    lines.append(el("li", h.delivered ? "" : "failed", el("span", "item", el("span", {}, h.name)), el("span", "price", String(h.price)),
      el("span", "note", `Made by ${h.creator}, ${score}. ${h.status[0].toUpperCase()}${h.status.slice(1)}`)));
  }
  const box = el("article", "receipt", el(heading, "need", j.need), el("time", {}, when(j.created_at)), lines,
    el("div", "total", el("span", {}, "Credits for work delivered"), el("span", {}, `${j.spent} of ${j.budget}`)));
  for (const d of j.dropped || []) box.append(el("p", "muted small", "Not used: " + d));
  if (j.unmet) box.append(el("p", "muted small", "Not covered by any agent: " + j.unmet));
  if (j.execution_id && heading === "h2") box.append(el("a", { class: "link no-print", href: "#/broker/job/" + j.execution_id }, "Open this job"));
  return box;
}

// ---- charts: small SVGs with a text alternative ----
export function lineChart(points, { label, max = null, unit = "" } = {}) {
  if (points.length < 2) return el("p", "muted small", points.length ? `One data point so far: ${num(points[0].y, 1)}${unit} on ${points[0].x}. A trend needs two.` : "No data in this period.");
  const W = 560, H = 170, L = 34, B = 24, T = 10, R = 10;
  const top = max ?? (Math.max(...points.map(p => p.y)) * 1.1 || 1);
  const X = i => L + (W - L - R) * i / (points.length - 1), Y = v => T + (H - T - B) * (1 - v / top);
  const g = svg("svg", { class: "chart", viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `${label}: ${points.map(p => `${p.x} ${num(p.y, 1)}${unit}`).join(", ")}` });
  for (const f of [0, .5, 1]) g.append(svg("line", { class: f ? "grid-line" : "axis", x1: L, x2: W - R, y1: Y(top * f), y2: Y(top * f) }), Object.assign(svg("text", { x: L - 6, y: Y(top * f) + 4, "text-anchor": "end" }), { textContent: num(top * f) }));
  g.append(svg("path", { class: "series", d: points.map((p, i) => `${i ? "L" : "M"}${X(i).toFixed(1)} ${Y(p.y).toFixed(1)}`).join(" ") }));
  points.forEach((p, i) => {
    g.append(svg("circle", { class: "pt", cx: X(i), cy: Y(p.y), r: 3.5 }));
    if (points.length <= 8 || i === 0 || i === points.length - 1) g.append(Object.assign(svg("text", { x: X(i), y: H - 6, "text-anchor": i === 0 ? "start" : i === points.length - 1 ? "end" : "middle" }), { textContent: p.x }));
  });
  return g;
}
/** Stacked bars: rows of { x, ok, bad, other }. */
export function stackChart(rows, { label, names = ["Succeeded", "Failed", "Other"] } = {}) {
  if (!rows.length) return el("p", "muted small", "No data in this period.");
  const W = 560, H = 170, L = 34, B = 24, T = 10, R = 10;
  const top = Math.max(1, ...rows.map(r => r.ok + r.bad + r.other));
  const slot = (W - L - R) / rows.length, bw = Math.min(42, slot * .6), Y = v => (H - T - B) * v / top;
  const g = svg("svg", { class: "chart", viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `${label}: ${rows.map(r => `${r.x} ${r.ok} ${names[0].toLowerCase()}, ${r.bad} ${names[1].toLowerCase()}, ${r.other} ${names[2].toLowerCase()}`).join("; ")}` });
  g.append(svg("line", { class: "axis", x1: L, x2: W - R, y1: H - B, y2: H - B }), Object.assign(svg("text", { x: L - 6, y: T + 4, "text-anchor": "end" }), { textContent: String(top) }), Object.assign(svg("text", { x: L - 6, y: H - B + 4, "text-anchor": "end" }), { textContent: "0" }));
  rows.forEach((r, i) => {
    let y = H - B; const x = L + slot * i + (slot - bw) / 2;
    for (const [k, cls] of [["ok", "bar-ok"], ["bad", "bar-bad"], ["other", "bar-other"]]) { const h = Y(r[k]); if (h > 0) { y -= h; g.append(svg("rect", { class: cls, x, y, width: bw, height: Math.max(0, h - 1), rx: 2 })); } }
    if (rows.length <= 10 || i % Math.ceil(rows.length / 8) === 0) g.append(Object.assign(svg("text", { x: x + bw / 2, y: H - 6, "text-anchor": "middle" }), { textContent: r.x }));
  });
  const legend = el("ul", "legend");
  [["var(--pass)", names[0]], ["var(--fail)", names[1]], ["var(--edge)", names[2]]].forEach(([c, n]) => { const sw = el("i"); sw.style.background = c; legend.append(el("li", {}, sw, n)); });
  return el("div", {}, g, legend);
}
export function sparkline(values) {
  if (values.length < 2) return el("span", "muted small", values.length ? "1 test" : "");
  const W = 88, H = 24, max = 100;
  const d = values.map((v, i) => `${i ? "L" : "M"}${(2 + (W - 4) * i / (values.length - 1)).toFixed(1)} ${(2 + (H - 4) * (1 - v / max)).toFixed(1)}`).join(" ");
  return svg("svg", { class: "spark", viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `Scores over ${values.length} tests: ${values.map(v => Math.round(v)).join(", ")}` }, svg("path", { d }));
}
export function hbars(rows, { max, unit = "" } = {}) {
  const top = max ?? Math.max(1, ...rows.map(r => r.value));
  return el("div", "stack tight", rows.map(r => { const f = el("i"); f.style.width = (100 * r.value / top) + "%"; return el("div", "hbar", el("span", "wrap", r.label), el("span", { class: "bar", "aria-hidden": "true" }, f), el("span", {}, `${num(r.value, r.digits ?? 0)}${unit}`)); }));
}
/** Group rows by local calendar day, oldest first. */
export function byDay(rows, key = "created_at") {
  const groups = new Map();
  for (const r of [...rows].sort((a, b) => (a[key] < b[key] ? -1 : 1))) { const d = day(r[key]); if (!groups.has(d)) groups.set(d, []); groups.get(d).push(r); }
  return [...groups.entries()].map(([x, items]) => ({ x, items }));
}
