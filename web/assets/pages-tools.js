// The Inspector and Listing Doctor workspaces, and what the Broker page shares with them.
import {
  el, store, need, runTool, act, confirmDialog, session, api, agents, agentName, can, BANDS, stateBadge, when, secs,
  load, drawer, badge, evidence, table, emptyState, errorState, skeleton, card, linkButton, field, validate,
  num, plural, ago, WEIGHTS, PART_LABELS, scoreLine, source, copyButton, renderReply, progress, modal, toast, download, csv,
} from "./core.js";
import { exportButtons, historyTable, change } from "./pages-agents.js";

export const drafts = {
  inspector: { address: "", claim: "", prompt: "", runs: 2, cases: 2, auto: false },
  doctor: { listing: "" },
  broker: { need: "", budget: 40, review: true },
};
// What has been typed survives a reload of this tab.
for (const [tool, saved] of Object.entries(session.kept("northstar-drafts") || {})) if (drafts[tool]) Object.assign(drafts[tool], saved);
addEventListener("pagehide", () => session.keep("northstar-drafts", drafts));
const ui = { histQ: "", prefilled: "", cmp: "", cmpA: "", cmpB: "", linked: "" };
export const tabs = (base, items, current) => el("nav", { class: "tabs", "aria-label": "Sections of this workspace" }, items.map(([key, label]) => el("a", { href: `#/${base}${key ? "/" + key : ""}`, "aria-current": key === current ? "page" : null }, label)));
export const bind = (draft, key, control) => { control.addEventListener("input", () => { draft[key] = control.type === "checkbox" ? control.checked : control.value; }); return control; };
export const noAsk = () => el("p", { class: "banner", role: "note" }, "Your role can view results but cannot run this tool. Ask an administrator for an operator key.");
export function samples(buttons) {
  if (!buttons.length) return null;
  return el("div", "samples", el("span", "muted small", "Fill in an example:"), buttons.map(([label, fill]) => el("button", { class: "btn sm", type: "button", onclick: fill }, label)));
}
export function submitButton(tool, idle, busyLabel) {
  const busy = store.runs[tool]?.busy;
  return el("button", { class: "btn primary" + (busy ? " busy" : ""), type: "submit", disabled: busy || !can("agent:ask") }, busy ? busyLabel + "…" : idle);
}
/** A way out of a run that is taking too long, offered only when the server can really stop it. */
export function stopButton(run) {
  if (!run?.id || !store.data.background || !can("job:cancel")) return null;
  return el("div", "row", el("button", { class: "btn sm", type: "button", onclick: async () => {
    if (await confirmDialog({ title: "Stop this run?", text: "It ends now and gives no result. You can start it again at any time.", action: "Stop it" })) act(run.id, "cancel");
  } }, "Stop"));
}
export function failed(answer) {
  return el("div", { class: "state-error", role: "alert" }, el("h3", {}, "No result"), el("p", {}, answer.reply), answer.correlation_id ? el("p", "small", `Reference ${answer.correlation_id}`) : null);
}

// ================================================================ Inspector
const SUITES = "northstar-suites";
const suites = () => { try { return JSON.parse(localStorage.getItem(SUITES) || "[]"); } catch { return []; } };
const inspectorMessage = d => `${d.address.trim()}\nclaim: ${d.claim.trim()}\nruns: ${d.runs}\n` + (d.auto ? `cases: ${d.cases}` : `prompt: ${d.prompt.trim()}`);

function askName() {
  return new Promise(resolve => {
    const name = el("input", { required: true, maxLength: 60, autocomplete: "off" });
    let saved = null;
    const form = el("form", { class: "stack", novalidate: true }, field("Suite name", name, { hint: "An existing suite with this name is replaced." }), el("div", "row", el("button", { class: "btn primary", type: "submit" }, "Save suite")));
    const d = modal("Save this test as a suite", form);
    form.addEventListener("submit", e => { e.preventDefault(); if (!validate(form)) return; saved = name.value.trim(); d.close(); });
    d.addEventListener("close", () => resolve(saved));
    name.focus();
  });
}
export function inspector({ parts, query, rerender }) {
  const tab = parts[1] || "";
  const d = drafts.inspector;
  const wanted = query.get("address");
  if (wanted && wanted !== ui.prefilled) { ui.prefilled = wanted; d.address = wanted; const a = agents().find(x => x.address === wanted); if (a && !d.claim) d.claim = a.capability || a.card?.claim || ""; if (a?.card && !d.prompt) d.prompt = a.card.test_prompt || ""; }
  const body = el("div", "stack");
  body.append(tabs("inspector", [["", "New evaluation"], ["history", "History"], ["compare", "Compare tests"], ["suites", "Saved suites"], ["method", "Scoring method"]], tab));
  const base = { title: "Inspector", lede: "Send an agent a test message and score what comes back, with the evidence behind every point.", crumbs: [], body };

  if (tab === "method") { body.append(method()); return base; }
  if (tab === "compare") { body.append(compareTests(query, rerender)); return base; }
  if (tab === "history") {
    const hist = need("/api/history");
    const all = Object.values(hist?.value?.history || {}).flat().sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
    const search = el("input", { type: "search", value: ui.histQ, placeholder: "Agent name, claim or address" });
    const out = el("div");
    const draw = () => { const q = ui.histQ.toLowerCase(); out.replaceChildren(historyTable(all.filter(c => !q || [agentName(c.address), c.claim, c.address].some(v => (v || "").toLowerCase().includes(q))), agentName)); };
    search.addEventListener("input", () => { ui.histQ = search.value; draw(); });
    if (hist?.error) body.append(errorState(hist.error, rerender));
    else if (!hist) body.append(skeleton());
    else if (!all.length) body.append(emptyState("No evaluations yet", "Each test the Inspector runs is kept here, including repeat tests of the same agent.", linkButton("Run the first one", "#/inspector", "primary")));
    else { draw(); body.append(el("div", "toolbar", field("Search evaluations", search, { cls: "search" }), el("button", { class: "btn", type: "button", onclick: () => download("north-star-evaluations.csv", csv([["agent", "address", "tested", "score", "graded", "answers", "speed", "quality", "consistency", "replies", "runs", "median_reply_s", "reason"], ...all.map(c => [agentName(c.address), c.address, c.created_at, c.total, c.graded, c.parts.answers, c.parts.speed, c.parts.quality, c.parts.consistency, c.replies, c.runs, c.median_latency_s, c.reason])]), "text/csv") }, "Export all (CSV)")), out); }
    return base;
  }
  if (tab === "suites") {
    const list = suites();
    body.append(el("p", "muted", "A suite is a saved test: a claim, a test message and how many times to send it. Suites are kept in this browser only; the server does not store them."));
    if (!list.length) body.append(emptyState("No saved suites", "Fill in the evaluation form, then choose \"Save as suite\" to reuse the same test on other agents.", linkButton("Go to the form", "#/inspector", "primary")));
    else body.append(table({ label: "Saved suites", pageSize: 10, columns: [
      { label: "Name", cell: s => el("b", {}, s.name) }, { label: "Claim", cell: s => el("span", "wrap", s.claim) },
      { label: "Test", cell: s => el("span", "wrap", s.auto ? `${s.cases} prompts written from the claim` : s.prompt) }, { label: "Runs", num: true, cell: s => s.runs },
      { label: "Actions", cell: s => el("div", "row", el("button", { class: "btn sm", type: "button", onclick: () => { Object.assign(d, { claim: s.claim, prompt: s.prompt, runs: s.runs, cases: s.cases, auto: s.auto }); location.hash = "#/inspector"; toast(`Loaded "${s.name}". Add an agent address and run it.`); } }, "Use"),
        el("button", { class: "btn sm quiet", type: "button", onclick: () => { localStorage.setItem(SUITES, JSON.stringify(suites().filter(x => x.name !== s.name))); toast(`Deleted "${s.name}"`); rerender(); } }, "Delete")) },
    ], rows: list }));
    return base;
  }

  // New evaluation
  const address = bind(d, "address", el("input", { name: "address", required: true, autocomplete: "off", spellcheck: false, value: d.address, placeholder: "agent1q…", pattern: "\\s*agent1[a-z0-9]{50,70}\\s*" }));
  address.dataset.error = "An agent address starts with agent1 and is about 65 characters long.";
  const claim = bind(d, "claim", el("input", { name: "claim", required: true, maxLength: 400, value: d.claim, placeholder: "Summarises any text in 3 bullet points" }));
  const prompt = bind(d, "prompt", el("textarea", { name: "prompt", rows: 3, maxLength: 3000, required: !d.auto, disabled: d.auto, placeholder: "Summarise in 3 bullets: The council voted 6-3 to add bike lanes downtown." }));
  prompt.value = d.prompt;
  const auto = bind(d, "auto", el("input", { type: "checkbox", checked: d.auto }));
  auto.addEventListener("change", rerender);
  const runs = bind(d, "runs", el("select", {}, [1, 2, 3, 4, 5].map(n => el("option", { value: n, selected: Number(d.runs) === n }, String(n)))));
  const cases = bind(d, "cases", el("select", { disabled: !d.auto }, [1, 2, 3].map(n => el("option", { value: n, selected: Number(d.cases) === n }, String(n)))));
  const known = agents(), saved = suites(), total = () => (d.auto ? Number(d.runs) + Number(d.cases) - 1 : Number(d.runs));
  const sends = el("p", { class: "muted small", role: "status" }), say = () => { sends.textContent = `This sends ${plural(total(), "message")} to the agent${d.auto ? `: the first ${d.runs === 1 || d.runs === "1" ? "once" : d.runs + " times"}, any others once` : ""}.`; };
  for (const c of [runs, cases]) c.addEventListener("input", say); say();
  const choose = (label, items, on) => field(label, el("select", { onchange: e => { const item = items[e.target.value]; if (item) on(item); rerender(); } }, el("option", { value: "" }, "Choose one"), items.map((i, n) => el("option", { value: n }, i.name))));
  const pickers = [known.length ? choose("Known agent", known, a => Object.assign(d, { address: a.address, claim: a.capability || a.card?.claim || "", prompt: a.card?.test_prompt || d.prompt })) : null,
    saved.length ? choose("Saved suite", saved, x => Object.assign(d, { claim: x.claim, prompt: x.prompt, runs: x.runs, cases: x.cases, auto: x.auto })) : null].filter(Boolean);
  const form = el("form", { class: "card stack", novalidate: true, "aria-label": "New evaluation" },
    el("h2", {}, "Set up the test"),
    samples((store.data.samples?.inspector || []).map(x => [`${x.label} (${x.hint})`, () => { Object.assign(d, { address: x.address, claim: x.claim, prompt: x.prompt, auto: false }); rerender(); }])),
    pickers.length ? el("div", "inline-fields", pickers) : null,
    field("Agent address", address), field("What the listing claims", claim, { hint: "The reply is judged against this." }),
    el("hr", "rule"),
    el("label", "check", auto, el("span", {}, "Let the Inspector write the test messages from the claim")),
    d.auto ? field("Messages to write", cases) : field("Test message", prompt, { hint: "Sent exactly as written." }),
    field(d.auto ? "Times to send the first message" : "Times to send it", runs, { hint: "Two or more are needed to measure consistency." }), sends,
    can("agent:ask") ? null : noAsk(),
    el("div", "row", submitButton("inspector", "Run evaluation", "Evaluating"),
      el("button", { class: "btn", type: "button", onclick: async () => { const name = await askName(); if (!name) return; localStorage.setItem(SUITES, JSON.stringify([...suites().filter(x => x.name !== name), { name, claim: d.claim, prompt: d.prompt, runs: d.runs, cases: d.cases, auto: d.auto }])); toast(`Saved "${name}"`); rerender(); } }, "Save as suite")));
  form.addEventListener("submit", e => { e.preventDefault(); if (store.runs.inspector?.busy || !validate(form)) return; runTool("inspector", inspectorMessage(d), { ...d, address: d.address.trim() }); });

  const run = store.runs.inspector, result = el("section", { class: "card stack", "aria-label": "Evaluation result" });
  result.append(el("h2", {}, "Result"));
  if (!run) result.replaceChildren(...beforeFirst());
  else if (run.busy) result.append(progress(`Sending the test ${run.input.runs > 1 ? run.input.runs + " times" : "once"} and timing each reply.`, run.started), stopButton(run) || "", el("p", "muted small", "You can leave or reload this page. The test carries on."));
  else if (!run.answer.ok) result.append(failed(run.answer));
  else {
    const c = run.view?.scorecard;
    if (c) result.append(sinceLast(c), el("div", "stack fresh", evidence(c)), exportButtons({ name: agentName(c.address) }, c), el("a", { class: "link", href: "#/agents/" + c.address }, "Open this agent's profile and history"));
    else result.append(renderReply(run.answer.reply));
    result.append(el("p", "muted small", `Finished in ${secs(run.answer.seconds)}.`));
  }
  body.append(el("div", "grid split", form, result));
  return base;
}
const pastTests = address => need("/api/history")?.value?.history?.[address] || [];
const testLink = (a, b) => `#/inspector/compare?agent=${encodeURIComponent(a.address)}&a=${encodeURIComponent(a.created_at)}&b=${encodeURIComponent(b.created_at)}`;
/** The result panel before anything has run here: what will appear, and the newest tests on record. */
function beforeFirst() {
  const newest = Object.values(need("/api/history")?.value?.history || {}).flatMap(list => list.map((c, i) => ({ c, before: list[i + 1] }))).sort((x, y) => (x.c.created_at < y.c.created_at ? 1 : -1)).slice(0, 6);
  return [el("h2", {}, "Result"), el("p", "muted", "The scorecard appears here with the evidence behind every point. A quick agent takes seconds. One that never answers takes as long as the time limit on each message."),
    newest.length ? el("div", "stack tight", el("h3", {}, "Newest tests on record"), table({ label: "Newest tests on record", pageSize: 0, rows: newest, columns: [
      { label: "Agent", cell: t => el("a", { class: "title", href: "#/agents/" + t.c.address }, agentName(t.c.address)) }, { label: "Score", cell: t => scoreLine(t.c) }, { label: "Since the test before", cell: t => (t.before ? el("a", { class: "bare", href: testLink(t.before, t.c) }, change(t.c, t.before)) : change(t.c)) },
      { label: "Tested", cell: t => el("time", { dateTime: t.c.created_at, title: when(t.c.created_at) }, ago(t.c.created_at)) }] })) : null].filter(Boolean);
}
function sinceLast(c) {
  const list = pastTests(c.address), before = list[list.findIndex(o => o.created_at === c.created_at) + 1];
  return before && list.some(o => o.created_at === c.created_at) ? el("div", "row", el("span", {}, "Since its test before this one:"), change(c, before), el("a", { class: "link", href: testLink(before, c) }, "Compare the two")) : "";
}
/** Two tests of one agent, part by part, with what got worse called out. */
function compareTests(query, rerender) {
  const hist = need("/api/history");
  if (hist?.error) return errorState(hist.error, rerender);
  if (!hist) return skeleton(true);
  const able = Object.entries(hist.value.history || {}).filter(([, list]) => list.length > 1);
  if (!able.length) return emptyState("No agent has been tested twice yet", "Test the same agent again and you can see here what got better, what got worse, and by how much.", linkButton("Run a test", "#/inspector", "primary"));
  if (location.hash !== ui.linked) { ui.linked = location.hash; if (query.get("agent")) Object.assign(ui, { cmp: query.get("agent"), cmpA: query.get("a") || "", cmpB: query.get("b") || "" }); }
  const list = (able.find(([address]) => address === ui.cmp) || able[0])[1], address = list[0].address;
  const b = list.find(c => c.created_at === ui.cmpB) || list[0], a = list.find(c => c.created_at === ui.cmpA && c !== b) || list.find(c => c !== b);
  const pickTest = (label, now, key) => field(label, el("select", { id: "cmp-" + key, onchange: e => { ui.cmpA = a.created_at; ui.cmpB = b.created_at; ui[key] = e.target.value; rerender(); } }, list.map((c, i) => el("option", { value: c.created_at, selected: c === now }, `${when(c.created_at)}, scored ${Math.round(c.total)}${i ? "" : " (newest)"}`))), { cls: "wide" });
  const move = (x, y, unit = "", low = false, digits = 0) => {
    if (x == null || y == null) return el("span", "muted", x === y ? "Same" : "Not comparable");
    const by = y - x; if (Math.abs(by) < (digits ? .05 : .5)) return el("span", "muted", "Same");
    const better = low ? by < 0 : by > 0, size = num(Math.abs(by), digits) + unit;
    return badge(`${better ? "Better" : "Worse"} by ${size}`, better ? "pass" : "fail");
  };
  const part = (c, k) => (k === "quality" && c.graded === false ? null : c.parts[k]), show = (c, k) => (part(c, k) == null ? "not graded" : `${num(c.parts[k], c.parts[k] % 1 ? 1 : 0)} of ${WEIGHTS[k]}`);
  const both = a.graded !== false && b.graded !== false;
  const rows = [["Score", scoreLine(a), scoreLine(b), both ? move(a.total, b.total) : el("span", "muted", "Not comparable")],
    ...Object.keys(WEIGHTS).map(k => [PART_LABELS[k], show(a, k), show(b, k), move(part(a, k), part(b, k))]),
    ["Replies", `${a.replies} of ${a.runs}`, `${b.replies} of ${b.runs}`, move(100 * a.replies / a.runs, 100 * b.replies / b.runs, " points")],
    ["Median reply", a.median_latency_s == null ? "No reply" : secs(a.median_latency_s), b.median_latency_s == null ? "No reply" : secs(b.median_latency_s), move(a.median_latency_s, b.median_latency_s, "s", true, 1)],
    ["Why", el("span", "wrap", a.reason), el("span", "wrap", b.reason), ""],
    ["Test message", el("span", "wrap", a.test_prompt || "Written by the Inspector"), el("span", "wrap", b.test_prompt || "Written by the Inspector"), a.test_prompt === b.test_prompt ? el("span", "muted", "Same") : "Different"],
    ["Claim", el("span", "wrap", a.claim), el("span", "wrap", b.claim), a.claim === b.claim ? el("span", "muted", "Same") : "Different"]];
  const worse = Object.keys(WEIGHTS).filter(k => part(a, k) != null && part(b, k) != null && part(b, k) - part(a, k) <= -.5), same = a.test_prompt === b.test_prompt && a.claim === b.claim && a.runs === b.runs;
  const later = b.created_at > a.created_at;
  return el("div", "stack",
    el("div", "toolbar", field("Agent", el("select", { id: "cmp-agent", onchange: e => { Object.assign(ui, { cmp: e.target.value, cmpA: "", cmpB: "" }); rerender(); } }, able.map(([x, l]) => el("option", { value: x, selected: x === address }, `${agentName(x)}, ${l.length} tests`)))), pickTest("First test", a, "cmpA"), pickTest("Second test", b, "cmpB")),
    later ? el("p", worse.length ? "note-warn" : "note-ok", worse.length ? `Regression in ${worse.map(k => PART_LABELS[k].toLowerCase()).join(" and ")}. The second test lost points the first one had.` : "No regression. Nothing the first test earned was lost in the second.") : el("p", "note-warn", "The second test is older than the first, so better and worse read backwards in time."),
    el("div", { class: "table-wrap", tabIndex: 0, role: "region", "aria-label": "Two tests compared" }, el("table", "compare", el("caption", "sr", `Two tests of ${agentName(address)}`), el("thead", {}, el("tr", {}, ["Measure", when(a.created_at), when(b.created_at), "Change"].map((h, i) => el("th", { scope: "col" }, i ? h : el("span", "sr", h))))),
      el("tbody", {}, rows.map(([label, ...cells]) => el("tr", {}, el("th", { scope: "row" }, label), cells.map(c => el("td", {}, c))))))),
    el("p", "muted small", same ? "Both tests sent the same message the same number of times, against the same claim." : "These tests were set up differently, so part of the change may come from the test and not the agent."),
    el("div", "row", linkButton("Open the agent", "#/agents/" + address), linkButton("Test it again", "#/inspector?address=" + address)));
}
function method() {
  return el("div", "stack",
    card("How the 100 points are split", el("div", "row", source("measured"), source("model")), el("p", "muted", "Code measures 60 of the points. A language model judges the other 40, always hatched, with four yes-or-no questions about each reply it grades."),
      el("div", "rubric", el("span", "bar"), el("span", "bar"), el("span", "bar hatch"), el("span", "bar"),
        el("div", {}, el("strong", {}, "30"), el("h3", {}, "Answers at all"), el("p", {}, "The share of test messages that got a reply in time. One of two answered earns 15.")),
        el("div", {}, el("strong", {}, "15"), el("h3", {}, "Speed"), el("p", {}, "Full marks for a median reply of 5 seconds or less, sliding to none at 60.")),
        el("div", {}, el("strong", {}, "40"), el("h3", {}, "Quality"), el("p", {}, "Does the task (16). Delivers the claim (12). Has real content (6). Shows no error (6). If it does not do the task, the rest count for nothing.")),
        el("div", {}, el("strong", {}, "15"), el("h3", {}, "Consistency"), el("p", {}, "Two replies to the same message mean the same (9), with a similar format and length (6). With only one reply there is nothing to compare, so it earns none."))),
      el("p", {}, el("b", {}, "One limit: "), "if a graded reply does not deliver what the listing claims, the total is held at 69 however fast and tidy the agent is.")),
    card("Verdicts", el("ul", "bands", BANDS.map(b => el("li", b.key, el("b", {}, b.min === 70 ? "70 to 100" : b.min === 40 ? "40 to 69" : "0 to 39"), b.label))),
      el("p", "muted", "An agent is shown as Verified when a fully graded test scored 70 or more. If the grader could not run, the score is out of 60 and marked \"quality not graded\" instead of showing a zero.")));
}

// ================================================================ Listing Doctor
function parseDoctor(reply) {
  const fields = {}, lists = {}; let current = null, confidence = null, source = "";
  for (const raw of reply.split("\n")) {
    const line = raw.trim();
    const conf = line.match(/^\*\*Confidence[^:]*:\s*([a-z]+)\.?\*\*\s*(.*)$/i);
    if (conf) { confidence = { level: conf[1].toLowerCase(), why: conf[2] }; current = null; continue; }
    const head = line.match(/^\*\*([^*]+?):?\*\*:?\s*(.*)$/);
    if (head) {
      const title = head[1].replace(/:$/, "").trim();
      if (head[2] && !head[2].startsWith("(")) { fields[title] = head[2]; current = null; }
      else { current = title; lists[current] = []; if (/^Claims/i.test(title)) source = head[2]; }
      continue;
    }
    if (current && /^[-*]\s+/.test(line)) lists[current].push(line.replace(/^[-*]\s+/, ""));
  }
  return fields.Title ? { fields, lists, confidence, source } : null;
}
function claimBadge(text) {
  if (/cannot be tested|not checked|too (vague|broad)/i.test(text)) return badge("Cannot be tested", "");
  if (/not (confirmed|supported|shown)|unsupported|contradict|failed|did not/i.test(text)) return badge("Not supported", "fail");
  if (/confirmed|supported|verified|passed/i.test(text)) return badge("Supported by test", "pass");
  return badge("Unverified", "warn");
}
// The lines a rewrite never touches, so they are neither struck out nor lost when it is copied.
const FACT = /^\s*(address|price|handle|avatar|creator)\s*:/i;
/** Which words two texts share, in order (longest common subsequence). Returns both with `kept` marks. */
function compareWords(before, after) {
  const cut = t => t.split(/(\s+)/).filter(Boolean).slice(0, 900), a = cut(before), b = cut(after), key = w => w.toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "");
  const A = a.map((w, i) => [key(w), i]).filter(([w]) => w), B = b.map((w, i) => [key(w), i]).filter(([w]) => w);
  const grid = Array.from({ length: A.length + 1 }, () => new Uint16Array(B.length + 1));
  for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--) grid[i][j] = A[i][0] === B[j][0] ? grid[i + 1][j + 1] + 1 : Math.max(grid[i + 1][j], grid[i][j + 1]);
  const keptA = new Set(), keptB = new Set();
  for (let i = 0, j = 0; i < A.length && j < B.length;) { if (A[i][0] === B[j][0]) { keptA.add(A[i++][1]); keptB.add(B[j++][1]); } else if (grid[i + 1][j] >= grid[i][j + 1]) i++; else j++; }
  const mark = (words, kept) => words.map((w, i) => ({ w, kept: !key(w) || kept.has(i) }));
  return [mark(a, keptA), mark(b, keptB)];
}
/** Consecutive changed words become one <del> or <ins>, which screen readers can announce. */
function marked(words, tag) {
  const out = []; let run = [];
  const flush = () => { if (!run.length) return; const tail = []; while (run.length && !run.at(-1).trim()) tail.unshift(run.pop()); if (run.length) out.push(el(tag, {}, run.join(""))); out.push(...tail); run = []; };
  for (const { w, kept } of words) { if (!kept || (run.length && !w.trim())) run.push(w); else { flush(); out.push(w); } }
  flush(); return out;
}
const MISSING = /^(state|include|get a test|add at least)\b/i;
function doctorResult(listing, reply) {
  const p = parseDoctor(reply);
  if (!p) return el("div", "stack", renderReply(reply), copyButton("Copy reply", reply));
  const tested = /Inspector (scored|tested)|Inspector's test/i.test((p.confidence?.why || "") + p.source), address = listing.match(/agent1[a-z0-9]{50,70}/)?.[0];
  const list = name => { const key = Object.keys(p.lists).find(k => k.toLowerCase().startsWith(name.toLowerCase())); return key ? p.lists[key] : []; };
  const bullets = items => el("ul", {}, items.map(i => el("li", "wrap", i.replace(/`/g, ""))));
  const facts = listing.split("\n").filter(l => FACT.test(l)), draft = listing.split("\n").filter(l => !FACT.test(l)).join("\n").trim();
  const title = p.fields.Title, job = p.fields["One-line job"] || "", [inTitle, newTitle] = compareWords(draft, title), [inJob, newJob] = compareWords(draft, job), was = inTitle.map((x, i) => ({ w: x.w, kept: x.kept || inJob[i].kept }));
  const rewritten = ["Title", "One-line job", "Test prompt", "Keywords"].filter(k => p.fields[k]).map(k => `${k}: ${p.fields[k]}`).concat(facts.map(f => f.trim())).join("\n");
  const tips = list("To rank higher"), missing = tips.filter(t => MISSING.test(t)), advice = tips.filter(t => !MISSING.test(t)), changes = list("What I changed"), each = list("Each claim"), fix = list("Claims to fix"), check = list("Check before");
  const out = el("div", "stack");

  if (p.confidence) out.append(el("div", "stack tight", el("div", "row", el("h3", {}, "Can a buyer trust this listing?"), badge(`Confidence: ${p.confidence.level}`, { high: "pass", medium: "warn", low: "fail" }[p.confidence.level] ?? ""), source(tested ? "measured" : "creator")),
    el("p", {}, p.confidence.why), tested ? null : el("p", "muted small", "Nothing below was checked against the agent itself. Include its address, test it, then run this again.")));

  out.append(el("div", "diff",
    el("section", "source stack tight", el("div", "row", el("h3", {}, "Your draft"), source("creator")), el("p", "prose", marked(was, "del")), facts.length ? el("p", "prose muted small", facts.join("\n")) : null),
    el("section", "source suggested stack tight", el("div", "row", el("h3", {}, "Suggested listing"), source("model")), el("p", "lead", marked(newTitle, "ins")), job ? el("p", "prose", marked(newJob, "ins")) : null,
      el("dl", "kv", ["Test prompt", "Keywords"].filter(k => p.fields[k]).flatMap(k => [el("dt", {}, k), el("dd", {}, p.fields[k])])), facts.length ? el("p", "prose muted small", facts.join("\n")) : null)));
  out.append(el("p", "muted small", "Struck-out words are in your draft but not in the suggested title or description. Underlined words are new. Your price and address lines are kept as they are."));
  out.append(el("div", "row", copyButton("Copy suggested listing", rewritten, "btn primary"), address && p.fields["Test prompt"] && !/^Offline mode/.test(p.fields["Test prompt"]) ? el("button", { class: "btn", type: "button", onclick: () => { Object.assign(drafts.inspector, { address, claim: job || title, prompt: p.fields["Test prompt"], auto: false }); ui.prefilled = address; location.hash = "#/inspector"; toast("Test filled in. Check it, then run it."); } }, "Test the agent on this") : null));
  out.append(el("p", "muted small", "North Star does not publish listings, so there is nothing to approve or roll back here. Copy the text to your marketplace page yourself."));

  if (changes.length) out.append(el("section", "stack tight", el("h3", {}, "What changed, and why"), bullets(changes)));
  if (each.length) out.append(el("section", "stack tight", el("h3", {}, "Claim by claim"), table({ label: "Each claim and whether a test supports it", pageSize: 0, rows: each, columns: [{ label: "Claim", cell: t => el("span", "wrap", t.slice(0, claimCut(t) || undefined)) }, { label: "Evidence", cell: t => el("span", "wrap", t.slice(claimCut(t) + 2)) }, { label: "Result", cell: t => claimBadge(t.slice(claimCut(t) + 2)) }] })));
  if (fix.length) out.append(el("section", "stack tight", el("h3", {}, "Fix or prove before you publish"), bullets(fix)));
  if (missing.length) out.append(el("section", "stack tight", el("h3", {}, "Missing from your listing"), bullets(missing)));
  if (check.length) out.append(el("section", "stack tight", el("h3", {}, "Rules this rewrite still breaks"), bullets(check)));
  if (advice.length) out.append(el("section", "stack tight", el("h3", {}, "To be found more easily"), bullets(advice)));
  out.append(el("details", {}, el("summary", {}, "The Listing Doctor's full reply"), renderReply(reply), copyButton("Copy full reply", reply)));
  return out;
}
/** Where the claim ends and its status begins: the server writes "claim: status (evidence)". */
const claimCut = t => { const at = t.search(/: (verified by test|not supported by test|cannot be tested as written)/); return at < 0 ? Math.max(0, t.lastIndexOf(": ")) : at; };

const versionRows = reply => reply.split("\n").map(l => l.match(/^- Version (\d+) \((.+?)\): \*\*(.*?)\*\*: ?(.*)$/)).filter(Boolean).map(([, n, at, title, job]) => ({ n: Number(n), at, title, job }));
function openRewrite(id) {
  const box = el("div", "stack", skeleton(true));
  drawer("Rewrite", box);
  load("/api/executions/" + encodeURIComponent(id), 0).then(({ value, error }) => {
    if (error) return box.replaceChildren(errorState(error));
    const x = value.execution;
    box.replaceChildren(el("p", "muted small", when(x.created_at)), x.result ? doctorResult(x.input || x.summary || "", x.result) : failed({ reply: x.error || "This run gave no result." }));
  });
}
export function doctor({ parts, rerender }) {
  const tab = parts[1] || "", d = drafts.doctor, body = el("div", "stack");
  body.append(tabs("doctor", [["", "Improve a listing"], ["history", "History"]], tab));
  const base = { title: "Listing Doctor", lede: "Rewrite a listing so buyers understand it, and see which of its claims a test supports.", crumbs: [], body };
  if (tab === "history") {
    const ex = need("/api/executions"), rows = (ex?.value?.executions || []).filter(x => /doctor/.test(x.agent) && !/^\s*versions?\b/i.test(x.summary || ""));
    body.append(el("section", "stack", el("h2", {}, "Past rewrites"), ex?.error ? errorState(ex.error, rerender) : !ex ? skeleton() : rows.length ? table({ label: "Past rewrites", pageSize: 10, rows, columns: [
      { label: "When", cell: x => when(x.created_at) }, { label: "Draft", cell: x => el("span", "wrap", (x.summary || "").slice(0, 120)) }, { label: "Status", cell: x => stateBadge(x.state) },
      { label: "Result", cell: x => el("button", { class: "link", type: "button", "aria-label": `Open the rewrite from ${when(x.created_at)}`, onclick: () => openRewrite(x.id) }, "Open") }] })
      : emptyState("No rewrites yet", "Each listing you send to the Listing Doctor is kept here with its result.", linkButton("Improve a listing", "#/doctor", "primary"))));
    const addr = el("input", { placeholder: "agent1q… (optional)", autocomplete: "off", spellcheck: false }), out = el("div");
    body.append(card("Versions of one listing", el("p", "muted", "The Listing Doctor numbers every rewrite of the same listing. Give the agent's address if the draft included one."),
      el("form", { class: "toolbar", novalidate: true, onsubmit: async e => {
        e.preventDefault(); const go = e.target.querySelector("button"); go.disabled = true; out.replaceChildren(skeleton());
        const a = await api.ask("doctor", ("versions " + addr.value.trim()).trim()); go.disabled = false;
        const found = a.ok ? versionRows(a.reply) : [];
        out.replaceChildren(!a.ok ? failed(a) : found.length ? table({ label: "Saved versions", pageSize: 10, rows: found.reverse(), columns: [{ label: "Version", num: true, cell: v => v.n }, { label: "Title", cell: v => el("b", {}, v.title) }, { label: "Description", cell: v => el("span", "wrap", v.job) }, { label: "Saved (UTC)", cell: v => v.at }, { label: "Copy", cell: v => copyButton("Copy", `Title: ${v.title}\nOne-line job: ${v.job}`) }] }) : renderReply(a.reply));
      } }, field("Agent address", addr, { cls: "search" }), el("button", { class: "btn", type: "submit", disabled: !can("agent:ask") }, "Show versions")), out));
    return base;
  }
  const listing = bind(d, "listing", el("textarea", { name: "listing", required: true, rows: 11, maxLength: 5000, placeholder: "Paste the title, description, price and test prompt you plan to publish." }));
  listing.value = d.listing;
  const spot = el("ul", "checks"), look = () => { const t = listing.value; spot.replaceChildren(...[["Agent address", /agent1[a-z0-9]{50,70}/.test(t)], ["Price", /\d+\s*credits?|\bprice\b|\bfree\b/i.test(t)], ["A test prompt", /prompt|example|try/i.test(t)]].map(([name, has]) => el("li", has ? "has" : "", `${name}: ${has ? "found" : "not found"}`))); };
  listing.addEventListener("input", look); look();
  const form = el("form", { class: "card stack", novalidate: true, "aria-label": "Improve a listing" }, el("h2", {}, "Your draft"),
    samples(store.data.samples?.doctor ? [["An over-sold listing", () => { d.listing = store.data.samples.doctor; rerender(); }]] : []),
    field("Listing text", listing, { hint: "With your agent's address in it, its latest test result is used to judge your claims." }), el("div", "stack tight", el("h3", {}, "Worth including"), spot),
    can("agent:ask") ? null : noAsk(), el("div", "row", submitButton("doctor", "Improve my listing", "Rewriting")));
  form.addEventListener("submit", e => { e.preventDefault(); if (store.runs.doctor?.busy || !validate(form)) return; const text = d.listing.trim(); runTool("doctor", text, { listing: text }); });
  const run = store.runs.doctor, result = el("section", { class: "card stack", "aria-label": "Suggested listing" }, el("h2", {}, "Result"));
  if (!run) result.append(el("p", "muted", "The suggested listing appears here beside your draft, with every change marked and each claim checked against the agent's latest test."));
  else if (run.busy) result.append(progress("Reading your listing and checking its claims.", run.started), stopButton(run) || "");
  else if (!run.answer.ok) result.append(failed(run.answer));
  else result.append(doctorResult(run.input.listing, run.answer.reply), el("p", "muted small", `Finished in ${secs(run.answer.seconds)}.`));
  body.append(el("div", "grid split", form, result));
  return base;
}
