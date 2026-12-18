// The Inspector and Listing Doctor workspaces, and what the Broker page shares with them.
import {
  el, store, need, runTool, act, confirmDialog, session, api, agents, agentName, can, BANDS, when,
  badge, evidence, table, emptyState, errorState, skeleton, card, linkButton, field, validate,
  copyButton, renderReply, progress, modal, toast, download, csv,
} from "./core.js";
import { demoBanner, exportButtons, historyTable } from "./pages-agents.js";

export const drafts = {
  inspector: { address: "", claim: "", prompt: "", runs: 2, cases: 2, auto: false },
  doctor: { listing: "" },
  broker: { need: "", budget: 40, review: true },
};
// What has been typed survives a reload of this tab.
for (const [tool, saved] of Object.entries(session.kept("northstar-drafts") || {})) if (drafts[tool]) Object.assign(drafts[tool], saved);
addEventListener("pagehide", () => session.keep("northstar-drafts", drafts));
const doctorRuns = [];   // this browser session only
const ui = { histQ: "", prefilled: "" };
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
  body.append(demoBanner(), tabs("inspector", [["", "New evaluation"], ["history", "History"], ["suites", "Saved suites"], ["method", "Scoring method"]], tab));
  const base = { title: "Inspector", lede: "Send an agent a test message and score what comes back. Every point is traceable to a measurement.", crumbs: [], body };

  if (tab === "method") { body.append(method()); return base; }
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
  const form = el("form", { class: "card stack", novalidate: true, "aria-label": "New evaluation" },
    el("h2", {}, "Start an evaluation"),
    samples((store.data.samples?.inspector || []).map(s => [`${s.label} (${s.hint})`, () => { Object.assign(d, { address: s.address, claim: s.claim, prompt: s.prompt, auto: false }); rerender(); }])),
    field("Agent address", address), field("What the listing claims", claim),
    field("Test message", prompt, { hint: "Sent exactly as written, once per run." }),
    el("label", "check", auto, el("span", {}, "Let the Inspector write the test messages from the claim")),
    el("div", "inline-fields", field("Runs of each message", runs, { hint: "2 or more measures consistency." }), field("Messages to write", cases, { hint: "Only when the Inspector writes them." })),
    can("agent:ask") ? null : noAsk(),
    el("div", "row", submitButton("inspector", "Run evaluation", "Evaluating"),
      el("button", { class: "btn", type: "button", onclick: async () => { const name = await askName(); if (!name) return; localStorage.setItem(SUITES, JSON.stringify([...suites().filter(s => s.name !== name), { name, claim: d.claim, prompt: d.prompt, runs: d.runs, cases: d.cases, auto: d.auto }])); toast(`Saved "${name}"`); } }, "Save as suite")));
  form.addEventListener("submit", e => { e.preventDefault(); if (store.runs.inspector?.busy || !validate(form)) return; runTool("inspector", inspectorMessage(d), { ...d, address: d.address.trim() }); });

  const run = store.runs.inspector, result = el("section", { class: "card stack", "aria-label": "Evaluation result" });
  result.append(el("h2", {}, "Result"));
  if (!run) result.append(el("p", "muted", "The scorecard appears here with the evidence behind every point. A test takes a few seconds for a fast agent and up to two minutes for one that never answers."));
  else if (run.busy) result.append(progress(`Sending the test ${run.input.runs > 1 ? run.input.runs + " times" : "once"} and timing each reply.`, run.started), stopButton(run) || "", el("p", "muted small", "You can leave or reload this page. The test carries on."));
  else if (!run.answer.ok) result.append(failed(run.answer));
  else {
    const c = run.view?.scorecard;
    if (c) result.append(el("div", "stack fresh", evidence(c)), exportButtons({ name: agentName(c.address) }, c), el("a", { class: "link", href: "#/agents/" + c.address }, "Open this agent's profile and history"));
    else result.append(renderReply(run.answer.reply));
    result.append(el("p", "muted small", `Finished in ${run.answer.seconds.toFixed(1)}s.`));
  }
  body.append(el("div", "grid split", form, result));
  return base;
}
function method() {
  return el("div", "stack",
    card("How the 100 points are split", el("p", "muted", "Three parts are measured by code. Quality is four yes-or-no questions answered by a language model, and it only counts when the reply does the task."),
      el("div", "rubric", el("span", "bar"), el("span", "bar"), el("span", "bar"), el("span", "bar"),
        el("div", {}, el("strong", {}, "30"), el("h3", {}, "Answers at all"), el("p", {}, "15 points for each of the two test messages it replies to within a minute.")),
        el("div", {}, el("strong", {}, "15"), el("h3", {}, "Speed"), el("p", {}, "Full marks at 5 seconds or less, sliding to none at 60.")),
        el("div", {}, el("strong", {}, "40"), el("h3", {}, "Quality"), el("p", {}, "Does the task asked (16). Delivers what the listing claims (12). Has real content, not filler (6). No error message (6).")),
        el("div", {}, el("strong", {}, "15"), el("h3", {}, "Consistency"), el("p", {}, "Both replies come back in the same format and at a similar length.")))),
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
function doctorResult(listing, reply) {
  const p = parseDoctor(reply);
  if (!p) return el("div", "stack", renderReply(reply), copyButton("Copy reply", reply));
  const tested = /Inspector (scored|tested)|Inspector's test/i.test((p.confidence?.why || "") + p.source);
  const after = ["Title", "One-line job", "Test prompt", "Keywords"].filter(k => p.fields[k]);
  const rewritten = after.map(k => `${k}: ${p.fields[k]}`).join("\n");
  const list = name => { const key = Object.keys(p.lists).find(k => k.toLowerCase().startsWith(name.toLowerCase())); return key ? p.lists[key] : []; };
  const bullets = items => el("ul", {}, items.map(i => el("li", "wrap", i)));
  const out = el("div", "stack");
  out.append(el("div", "diff",
    el("div", "source stack tight", el("div", "row", el("h3", {}, "Before"), badge("Your draft", "plain")), el("pre", {}, listing)),
    el("div", "source suggested stack tight", el("div", "row", el("h3", {}, "After"), badge("AI suggestion", "warn")), el("dl", "kv", after.flatMap(k => [el("dt", {}, k), el("dd", {}, p.fields[k])])), copyButton("Copy rewritten listing", rewritten))));
  if (p.confidence) out.append(el("div", "source stack tight " + (tested ? "verified" : ""), el("div", "row", el("h3", {}, "Is the listing accurate?"), badge(`Confidence: ${p.confidence.level}`, { high: "pass", medium: "warn", low: "fail" }[p.confidence.level] ?? ""), tested ? badge("Based on an Inspector test", "pass") : badge("No test on record", "")),
    el("p", {}, p.confidence.why), tested ? null : el("p", "muted small", "Nothing below has been checked against the agent itself. Test the agent, then run the Listing Doctor again with its address in the listing.")));
  const each = list("Each claim"), fix = list("Claims to fix");
  if (each.length) out.append(el("div", "stack tight", el("h3", {}, "Claim by claim"), table({ label: "Each claim and whether it is supported", pageSize: 0, columns: [{ label: "Claim", cell: t => el("span", "wrap", t.split(": ")[0]) }, { label: "Finding", cell: t => el("span", "wrap", t.split(": ").slice(1).join(": ") || "") }, { label: "Status", cell: claimBadge }], rows: each })));
  if (fix.length) out.append(el("div", "source stack tight", el("h3", {}, "Claims to fix or prove"), bullets(fix)));
  const seo = list("To rank higher");
  if (seo.length) out.append(el("div", "source suggested stack tight", el("div", "row", el("h3", {}, "To rank higher on the marketplace"), badge("AI suggestion", "warn")), bullets(seo)));
  for (const [name, title] of [["What I changed", "What changed"], ["Check before", "Check before publishing"]]) { const items = list(name); if (items.length) out.append(el("div", "stack tight", el("h3", {}, title), bullets(items))); }
  out.append(el("details", {}, el("summary", {}, "The Listing Doctor's full reply"), renderReply(reply)), el("div", "row", copyButton("Copy full reply", reply)));
  return out;
}
export function doctor({ parts, rerender }) {
  const tab = parts[1] || "", d = drafts.doctor;
  const body = el("div", "stack");
  body.append(demoBanner(), tabs("doctor", [["", "Optimize a listing"], ["history", "History"]], tab));
  const base = { title: "Listing Doctor", lede: "Rewrite a listing so buyers understand it, and see which claims a test supports.", crumbs: [], body };
  if (tab === "history") {
    body.append(el("p", "muted", "Rewrites from this browser session. The Listing Doctor also keeps numbered versions per listing on the server."));
    body.append(doctorRuns.length ? table({ label: "Rewrites in this session", pageSize: 10, columns: [
      { label: "When", cell: r => when(r.at) }, { label: "Draft", cell: r => el("span", "wrap", r.listing.slice(0, 120)) },
      { label: "Result", cell: r => el("button", { class: "link", type: "button", onclick: () => modal("Rewrite, " + when(r.at), doctorResult(r.listing, r.reply)) }, "Open") }], rows: [...doctorRuns].reverse() })
      : emptyState("No rewrites in this session", "Optimize a listing and it is kept here until you close the tab.", linkButton("Optimize a listing", "#/doctor", "primary")));
    const addr = el("input", { placeholder: "agent1q… (optional)", autocomplete: "off", spellcheck: false });
    const out = el("div");
    body.append(card("Versions saved on the server", el("p", "muted small", "Asks the Listing Doctor for the earlier rewrites it has stored for you. Add the agent's address if the listing included one."),
      el("div", "toolbar", field("Agent address", addr, { cls: "search" }), el("button", { class: "btn", type: "button", disabled: !can("agent:ask"), onclick: async e => { e.target.disabled = true; out.replaceChildren(skeleton()); const a = await api.ask("doctor", ("versions " + addr.value.trim()).trim()); e.target.disabled = false; out.replaceChildren(a.ok ? renderReply(a.reply) : failed(a)); } }, "Load saved versions")), out));
    return base;
  }
  const listing = bind(d, "listing", el("textarea", { name: "listing", required: true, rows: 9, maxLength: 5000, placeholder: "Paste the title, description, price and test prompt you plan to publish." }));
  listing.value = d.listing;
  const form = el("form", { class: "card stack", novalidate: true, "aria-label": "Optimize a listing" }, el("h2", {}, "Your draft listing"),
    samples(store.data.samples?.doctor ? [["An over-sold listing", () => { d.listing = store.data.samples.doctor; rerender(); }]] : []),
    field("Listing text", listing, { hint: "Include your agent's address and its latest test result is used to judge your claims." }),
    can("agent:ask") ? null : noAsk(), el("div", "row", submitButton("doctor", "Rewrite my listing", "Rewriting")));
  form.addEventListener("submit", async e => { e.preventDefault(); if (store.runs.doctor?.busy || !validate(form)) return; const text = d.listing.trim(); const a = await runTool("doctor", text, { listing: text }); if (a.ok) doctorRuns.push({ at: new Date().toISOString(), listing: text, reply: a.reply }); });
  const run = store.runs.doctor, result = el("section", { class: "card stack", "aria-label": "Rewritten listing" }, el("h2", {}, "Result"));
  if (!run) result.append(el("p", "muted", "The rewritten listing appears here beside your draft, with each claim marked as supported by a test, unsupported, or not testable."));
  else if (run.busy) result.append(progress("Reading your listing and checking its claims.", run.started), stopButton(run) || "");
  else if (!run.answer.ok) result.append(failed(run.answer));
  else result.append(doctorResult(run.input.listing, run.answer.reply), el("p", "muted small", `Finished in ${run.answer.seconds.toFixed(1)}s.`));
  body.append(el("div", "grid split", form, result));
  return base;
}
