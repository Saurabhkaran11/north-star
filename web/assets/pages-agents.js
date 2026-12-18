// Overview, Marketplace, Agents, an agent's profile, and comparison.
import {
  el, store, need, agents, band, BANDS, RANGES, inRange, mean, num, plural, when, ago, day, shortAddr, LIVE,
  badge, statusBadge, stateBadge, stateName, agentName, scoreLine, evidence, agentCard, table, emptyState, errorState, skeleton, card, linkButton, icon,
  segmented, chips, field, metrics, pager, copyButton, download, WEIGHTS, PART_LABELS, toast, modal,
} from "./core.js";
import { lineChart, stackChart, runChart, sparkline, buckets } from "./charts.js";

const ui = { range: "all", q: "", verdict: new Set(), words: new Set(), answering: false, maxPrice: "", sort: "score", view: "cards", page: 0, rail: null, listBand: "all", listQ: "", picked: new Set() };
const TOOL_NAMES = { "northstar-inspector": "Inspector", "northstar-listing-doctor": "Listing Doctor", "northstar-doctor": "Listing Doctor", "northstar-broker": "Broker", web: "Web app" };
export const toolName = agent => TOOL_NAMES[agent] || agent || "Unknown";
export const took = x => (new Date(x.updated_at) - new Date(x.created_at)) / 1000;
/** The middle value, so one very slow run does not hide what is normal. */
export const median = xs => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; };
export const runHref = x => (/broker/.test(x.agent) ? "#/broker/job/" + encodeURIComponent(x.id) : "#/broker/executions?open=" + encodeURIComponent(x.id));
/** What a run was about. An evaluation is recorded under an address, which says little to a reader. */
export const about = x => { const address = (x.summary || "").match(/^agent1[a-z0-9]+/)?.[0]; return address ? `Test of ${agentName(address)}` : x.summary || "No summary was recorded."; };
export const toneOf = x => (x.state === "succeeded" ? "ok" : x.state === "failed" ? "bad" : "other");
const seconds = s => (s == null ? "n/a" : s < .1 ? "under 0.1s" : `${num(s, 1)}s`);
/** The server returns the newest 100 executions, so counts stop there. Say so when they do. */
export const capped = runs => runs.length >= 100;
/** Past tests of one agent, newest first. */
const historyOf = address => need("/api/history")?.value?.history?.[address] || [];
/** How a score moved since the test before it. Ungraded tests are out of 60, so they do not compare. */
export function change(now, before) {
  if (!now || !before) return el("span", "muted", "First test");
  if ((now.graded === false) !== (before.graded === false)) return el("span", "muted", "Not comparable");
  const by = Math.round(now.total) - Math.round(before.total);
  if (!by) return el("span", "muted", "No change");
  const fell = band(now.total).min < band(before.total).min;
  return badge(by > 0 ? `Up ${by}` : `Down ${-by}${fell ? ", worse verdict" : ""}`, by > 0 ? "pass" : by <= -10 || fell ? "fail" : "warn");
}

// ---------------------------------------------------------------- Overview
export function overview({ rerender }) {
  const all = agents(), ex = need("/api/executions"), hist = need("/api/history");
  const body = el("div", "stack"), everything = ex?.value?.executions || [];
  const runs = everything.filter(x => inRange(x.created_at, ui.range)), jobs = store.data.jobs.filter(j => inRange(j.created_at, ui.range));
  const cards = Object.values(hist?.value?.history || {}).flat().filter(c => inRange(c.created_at, ui.range));
  const tested = all.filter(a => a.card), graded = tested.filter(a => a.card.graded !== false), answering = tested.filter(a => a.card.replies > 0);
  const of = state => runs.filter(x => x.state === state).length, finished = runs.filter(x => ["succeeded", "failed"].includes(x.state));
  const active = runs.filter(x => LIVE.includes(x.state) || x.state === "awaiting_approval").length, wait = "…";
  const base = { title: "Overview", lede: "What is running, which agents can be relied on, and what it cost.", crumbs: [], actions: [segmented("Period", RANGES, ui.range, v => { ui.range = v; rerender(); })], body };
  if (ex?.error) body.append(errorState(ex.error, rerender));
  const typical = median(finished.map(took));
  body.append(metrics([
    { title: "Agents now", items: [
      { label: "Known", value: num(all.length), href: "#/agents", help: "Every agent that has been tested or is listed for hire." },
      { label: "Answering", value: num(answering.length), unit: ` of ${tested.length} tested`, href: "#/agents", help: "Agents that replied to at least one message in their latest test. Agents are not pinged between tests." },
      { label: "Mean score", value: graded.length ? num(mean(graded.map(a => a.card.total))) : "n/a", unit: graded.length ? " /100" : "", href: "#/inspector/method", help: "The mean of each agent's latest fully graded score." }] },
    { title: "Executions in this period", items: [
      { label: "Active", value: ex ? num(active) : wait, href: "#/broker/executions?state=active", help: "Running now, or a plan waiting for your approval." },
      { label: "Completed", value: ex ? num(of("succeeded")) : wait, href: "#/broker/executions?state=succeeded", help: "The tool finished and gave an answer. The answer itself may still report a bad agent." },
      { label: "Failed", value: ex ? num(of("failed")) : wait, tone: of("failed") ? "bad" : "", href: "#/broker/executions?state=failed", help: "The tool could not give an answer." },
      { label: "Typical time", value: typical == null ? "n/a" : typical < .1 ? "<0.1" : num(typical, 1), unit: typical == null ? "" : "s", href: "#/analytics", help: "Median time from request to answer, over executions that finished." }] },
    { title: "Credits in this period", span: 2, items: [
      { label: "Spent", value: num(jobs.reduce((s, j) => s + j.spent, 0)), unit: ` of ${num(jobs.reduce((s, j) => s + j.budget, 0))} budgeted`, href: "#/broker/receipts", help: "Credits paid to agents whose work passed its check. Work that failed costs nothing." }] },
  ]));
  if (!all.length && !runs.length && !jobs.length) {
    body.append(emptyState("Nothing has run yet", "Test an agent to give it a score, or give the Broker a job. Activity, trends and spending appear here as soon as there is some.",
      el("div", "row", linkButton("Test an agent", "#/inspector", "primary"), linkButton("Hire for a job", "#/broker"))));
    return base;
  }
  const latest = runs.slice(0, 60).reverse().map(x => ({ title: `${toolName(x.agent)}, ${when(x.created_at)}`, seconds: took(x), tone: toneOf(x), outcome: stateName(x.state).toLowerCase(), href: runHref(x) }));
  const latestCard = card("Latest runs", el("p", "muted small", `One bar for each of the last ${plural(latest.length, "run")}. Its height is how long the run took. Choose a bar to open it.`), ex ? runChart(latest, { label: "Latest runs and how long each took" }) : skeleton(true));

  const health = [...all].sort((a, b) => (a.card ? a.card.total : 1000) - (b.card ? b.card.total : 1000));
  body.append(el("div", "grid wide-left", el("div", "stack", latestCard,
    el("section", "card flush", el("div", "card-head spread", el("div", {}, el("h2", {}, "Agent health"), el("p", {}, "Lowest scores first, from each agent's latest test.")), el("a", { class: "link", href: "#/agents" }, "All agents")),
      table({ label: "Agent health", pageSize: 6, empty: "No agent is known yet.", rows: health, columns: [
        { label: "Agent", cell: a => el("a", { class: "title", href: "#/agents/" + a.address }, a.name) }, { label: "Status", cell: statusBadge }, { label: "Score", cell: a => scoreLine(a.card) },
        { label: "Since last test", cell: a => (a.card ? change(a.card, historyOf(a.address)[1]) : "") }, { label: "Reply", num: true, cell: a => (a.card ? (a.card.median_latency_s == null ? "none" : seconds(a.card.median_latency_s)) : "") }] }))),
    el("section", "card flush", el("div", "card-head spread", el("h2", {}, "Recent activity"), el("a", { class: "link", href: "#/broker/executions" }, "All executions")),
      !ex ? el("div", "pad", skeleton()) : runs.length ? el("ul", "activity", runs.slice(0, 6).map(x => el("li", {}, el("div", "spread", el("a", { class: "title", href: runHref(x) }, toolName(x.agent)), el("time", { class: "muted small", dateTime: x.created_at, title: when(x.created_at) }, ago(x.created_at))),
        el("p", "muted small clip", about(x)), stateBadge(x.state)))) : el("p", "pad muted", "No executions in this period."))));

  const tally = buckets(runs).map(g => ({ x: g.x, title: g.title, ok: g.items.filter(x => x.state === "succeeded").length, bad: g.items.filter(x => x.state === "failed").length, other: g.items.filter(x => toneOf(x) === "other").length }));
  const trend = buckets(cards.filter(c => c.graded !== false)).map(g => ({ x: g.x, title: g.title, y: mean(g.items.map(c => c.total)), note: `average of ${plural(g.items.length, "test")}` }));
  body.append(el("div", "grid two",
    card("Executions over time", ex ? stackChart(tally, { label: "Executions over time, by how they ended" }) : skeleton(true)),
    card("Test scores over time", hist ? lineChart(trend, { label: "Average test score over time", max: 100, what: "average score", empty: "No graded tests in this period." }) : skeleton(true))));
  if (capped(everything)) body.append(el("p", "muted small", "Counts cover the newest 100 executions, which is the most the server returns."));
  return base;
}

// ---------------------------------------------------------------- choosing agents to compare
function pick(a, on, input) {
  if (on && ui.picked.size >= 3) { if (input) input.checked = false; toast("Compare up to three agents at a time.", "error"); return; }
  if (on) ui.picked.add(a.address); else ui.picked.delete(a.address);
  drawTray();
}
const pickBox = (a, label) => { const box = el("input", { type: "checkbox", id: "pick-" + a.address, "aria-label": `Compare ${a.name}`, checked: ui.picked.has(a.address), onchange: e => pick(a, e.target.checked, e.target) }); return el("label", label ? "check small" : "cellcheck", box, label ? el("span", {}, label) : null); };
let trayNode = null;
/** Stays at the bottom of the window while agents are being picked. */
function tray() { trayNode = el("section", { class: "tray", "aria-label": "Agents to compare" }); drawTray(); return trayNode; }
function drawTray() {
  if (!trayNode) return;
  const chosen = agents().filter(a => ui.picked.has(a.address));
  for (const address of ui.picked) if (!chosen.some(a => a.address === address)) ui.picked.delete(address);
  trayNode.hidden = !chosen.length;
  trayNode.replaceChildren(el("div", "row", chosen.map(a => el("button", { class: "btn sm", type: "button", "aria-label": `Remove ${a.name} from the comparison`, onclick: () => { ui.picked.delete(a.address); const box = document.getElementById("pick-" + a.address); if (box) box.checked = false; drawTray(); (trayNode.querySelector("button") || box)?.focus(); } }, a.name, icon("M6 6l12 12M18 6L6 18")))),
    chosen.length > 1 ? linkButton(`Compare ${chosen.length} agents`, "#/compare/" + chosen.map(a => a.address).join(","), "primary sm") : el("span", "small", "Pick one or two more to compare"));
}
function agentTable(list, { price }) {
  return table({ label: price ? "Agents listed for hire" : "All known agents", rows: list, pageSize: price ? 0 : 10, sortBy: price ? null : "Score", empty: "No agent matches these filters.", columns: [
    { label: "Compare", cell: a => pickBox(a) },
    { label: "Agent", sort: price ? null : a => a.name.toLowerCase(), cell: a => el("div", "stack tight", el("a", { class: "title", href: "#/agents/" + a.address }, a.name), el("span", "muted small", a.creator ? `by ${a.creator}` : shortAddr(a.address))) },
    { label: "What it says it does", cell: a => el("span", "wrap", a.capability || a.card?.claim || "Not stated") },
    { label: "Status", cell: statusBadge },
    { label: "Score", sort: price ? null : a => a.card?.total ?? -1, cell: a => scoreLine(a.card) },
    { label: "Past scores", cell: a => sparkline([...historyOf(a.address)].reverse().map(c => c.total)) },
    ...(price ? [{ label: "Price", num: true, cell: a => (a.price === 0 ? "Free" : plural(a.price, "credit")) }] : [{ label: "For hire", cell: a => (a.listed ? "Yes" : el("span", "muted", "No")) }]),
    { label: "Last tested", sort: price ? null : a => a.card?.created_at || "", cell: a => (a.card ? el("time", { dateTime: a.card.created_at, title: when(a.card.created_at) }, ago(a.card.created_at)) : el("span", "muted", "Never")) },
  ] });
}

// ---------------------------------------------------------------- Marketplace
const VERDICTS = [["verified", "Verified", a => a.verified], ["ungraded", "Quality not graded", a => a.card?.graded === false], ["mixed", "Answered, with problems", a => a.card && a.card.graded !== false && a.band.key === "mixed"], ["naughty", "Did not deliver", a => a.card && a.card.graded !== false && a.band.key === "naughty"], ["untested", "Not tested", a => !a.card]];
const SORTS = { score: ["Highest score", (a, b) => (b.card?.total ?? -1) - (a.card?.total ?? -1)], price: ["Lowest price", (a, b) => a.price - b.price], fast: ["Fastest reply", (a, b) => (a.card?.median_latency_s ?? Infinity) - (b.card?.median_latency_s ?? Infinity) || 0], recent: ["Tested most recently", (a, b) => (b.card?.created_at || "").localeCompare(a.card?.created_at || "")], name: ["Name", (a, b) => a.name.localeCompare(b.name)] };
const matchText = (a, q) => !q || q.toLowerCase().split(/\s+/).every(w => [a.name, a.creator, a.capability, a.card?.claim, a.address].some(v => (v || "").toLowerCase().includes(w)));
export function marketplace() {
  const listed = agents().filter(a => a.listed), body = el("div", "stack");
  const base = { title: "Marketplace", lede: "Agents the Broker can hire: what each says it does, what it costs, and what happened when it was tested.", crumbs: [], body };
  if (!listed.length) {
    body.append(emptyState("No agents are listed for hire", "The marketplace shows the agents in the Broker's registry. Add the agents you bought to data/registry.json (name, address, creator, capability, price) and they appear here with their test scores.", linkButton("See every tested agent", "#/agents")));
    return base;
  }
  base.actions = [linkButton("Hire for a job", "#/broker", "primary")];
  need("/api/history");
  const counts = new Map(); for (const a of listed) for (const w of a.tags) counts.set(w, (counts.get(w) || 0) + 1);
  const words = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 10);
  const dearest = Math.max(...listed.map(a => a.price || 0)), size = 12, out = el("div", "stack"), summary = el("p", { class: "muted small", role: "status" });
  const clear = el("button", { class: "btn sm", type: "button", onclick: () => { Object.assign(ui, { q: "", verdict: new Set(), words: new Set(), answering: false, maxPrice: "", page: 0 }); search.value = ""; price.value = ""; for (const c of rail.querySelectorAll("input[type=checkbox]")) c.checked = false; draw(); search.focus(); } }, "Clear filters");
  const box = (id, label, n, on, set) => el("label", "check", el("input", { type: "checkbox", id: "flt-" + id, checked: on, onchange: e => { set(e.target.checked); ui.page = 0; draw(); } }), el("span", {}, label), n == null ? null : el("span", "n", String(n)));
  const toggle = (set, key) => on => { if (on) set().add(key); else set().delete(key); };
  const search = el("input", { type: "search", id: "flt-q", value: ui.q, placeholder: "Name, creator or capability", oninput: e => { ui.q = e.target.value.trim(); ui.page = 0; draw(); } });
  const price = el("input", { type: "number", id: "flt-price", min: 0, inputMode: "numeric", value: ui.maxPrice, placeholder: `Up to ${dearest}`, oninput: e => { ui.maxPrice = e.target.value; ui.page = 0; draw(); } });
  const sort = el("select", { id: "flt-sort", onchange: e => { ui.sort = e.target.value; ui.page = 0; draw(); } }, Object.entries(SORTS).map(([k, [l]]) => el("option", { value: k, selected: ui.sort === k }, l)));
  const group = (name, ...kids) => el("fieldset", {}, el("legend", {}, name), kids);
  const wide = matchMedia("(min-width: 64rem)").matches;
  const rail = el("details", { class: "rail", open: ui.rail ?? wide, ontoggle: e => { if (e.target.isConnected) ui.rail = e.target.open; } }, el("summary", {}, "Filters"), el("div", "rail-body",
    group("Test result", VERDICTS.map(([k, l, fit]) => [k, l, listed.filter(fit).length]).filter(([k, , n]) => n || ui.verdict.has(k)).map(([k, l, n]) => box("v-" + k, l, n, ui.verdict.has(k), toggle(() => ui.verdict, k))), box("answering", "Replied in its latest test", listed.filter(a => a.card?.replies > 0).length, ui.answering, on => { ui.answering = on; })),
    words.length ? group("Words in the listing", words.map(([w, n]) => box("w-" + w, w, n, ui.words.has(w), toggle(() => ui.words, w))), el("p", "muted small", "Listings have no categories, so these come from the creators' own wording.")) : null,
    field("Highest price, in credits", price)));
  const view = segmented("Show as", [{ key: "cards", label: "Cards" }, { key: "table", label: "Table" }], ui.view, v => { ui.view = v; draw(); });
  function draw() {
    const limit = ui.maxPrice === "" ? Infinity : Number(ui.maxPrice), chosen = VERDICTS.filter(([k]) => ui.verdict.has(k));
    const rows = listed.filter(a => matchText(a, ui.q) && (!chosen.length || chosen.some(([, , fit]) => fit(a))) && [...ui.words].every(w => a.tags.includes(w)) && (!ui.answering || a.card?.replies > 0) && (a.price ?? 0) <= limit).sort(SORTS[ui.sort][1]);
    ui.page = Math.min(ui.page, Math.max(0, Math.ceil(rows.length / size) - 1));
    const shown = rows.slice(ui.page * size, (ui.page + 1) * size), filtered = ui.q || ui.verdict.size || ui.words.size || ui.answering || ui.maxPrice !== "";
    summary.textContent = rows.length === listed.length ? plural(rows.length, "agent") : `${rows.length} of ${plural(listed.length, "agent")}`;
    clear.hidden = !filtered;
    out.replaceChildren(...[!rows.length ? emptyState("No agent matches", "Loosen a filter or search for something else.")
      : ui.view === "table" ? agentTable(shown, { price: true }) : el("div", "agent-grid", shown.map(a => agentCard(a, { level: "h2", href: "#/agents/" + a.address, extra: pickBox(a, "Compare") }))),
    pager({ page: ui.page, size, total: rows.length, bare: true, go: to => { ui.page = to; draw(); out.querySelector("a")?.focus(); } })].filter(Boolean));
  }
  draw();
  body.append(el("div", "market", rail, el("div", "stack", el("div", "toolbar", field("Search", search, { cls: "search" }), field("Sort by", sort), view), el("div", "row", summary, clear), out)), tray());
  return base;
}

// ---------------------------------------------------------------- Agents
export function agentList() {
  const all = agents(), body = el("div", "stack");
  const base = { title: "Agents", lede: "Every agent North Star knows about, for hire or not. Open one to see the evidence behind its score.", crumbs: [], body };
  if (!all.length) {
    body.append(emptyState("No agent is known yet", "Agents appear here once the Inspector has tested them or they are added to the Broker's registry.", linkButton("Test the first one", "#/inspector", "primary")));
    return base;
  }
  const fits = (a, key) => key === "all" || (key === "untested" ? !a.card : a.card && a.band.key === key);
  const options = [{ key: "all", label: "All" }, ...BANDS, { key: "untested", label: "Not tested" }].map(o => ({ key: o.key, label: o.label, n: all.filter(a => fits(a, o.key)).length }));
  const search = el("input", { type: "search", id: "agents-q", value: ui.listQ, placeholder: "Name, claim or address", oninput: e => { ui.listQ = e.target.value.trim(); draw(); } }), out = el("div", "stack");
  const draw = () => out.replaceChildren(agentTable(all.filter(a => matchText(a, ui.listQ) && fits(a, ui.listBand)), { price: false }));
  draw();
  body.append(el("div", "toolbar", field("Search", search, { cls: "search" }), chips("Verdict", options, ui.listBand, v => { ui.listBand = v; draw(); })), out, tray());
  base.actions = [linkButton("Test an agent", "#/inspector", "primary")];
  return base;
}

// ---------------------------------------------------------------- profile
export function reportMarkdown(a, c) {
  return [`# North Star evaluation: ${a.name}`, "", `Agent: ${c.address}`, `Tested: ${c.created_at}`, `Score: ${Math.round(c.total)}/${c.graded === false ? 60 : 100} (${c.graded === false ? "quality not graded" : band(c.total).label})`, "",
    ...Object.keys(WEIGHTS).map(k => `- ${PART_LABELS[k]}: ${num(c.parts[k], 1)} of ${WEIGHTS[k]}`), "", `Why: ${c.reason}`, `Listing claims: ${c.claim}`, `Test message: ${c.test_prompt || "(written from the claim)"}`,
    `Replies: ${c.replies} of ${c.runs}; median reply ${c.median_latency_s == null ? "n/a" : c.median_latency_s.toFixed(1) + "s"}`,
    ...(c.cases || []).map(k => `- Case: ${k.prompt} | answered ${k.replies}/${k.runs} | quality ${k.quality ?? "not graded"}`),
    ...(c.notes || []).map(n => `Note: ${n}`), ...(c.flags || []).map(f => `Warning: ${f}`), "", "Quality is an automated opinion from a language model, not a guarantee."].join("\n");
}
export function exportButtons(a, c) {
  const stem = `north-star-${(a.name || "agent").toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${c.created_at.slice(0, 10)}`;
  return el("div", "row no-print",
    el("button", { class: "btn sm", type: "button", onclick: () => download(stem + ".md", reportMarkdown(a, c), "text/markdown") }, "Export report (Markdown)"),
    el("button", { class: "btn sm", type: "button", onclick: () => download(stem + ".json", JSON.stringify(c, null, 2), "application/json") }, "Export data (JSON)"),
    el("button", { class: "btn sm", type: "button", onclick: () => print() }, "Print"));
}
export function historyTable(cards, nameOf) {
  return table({
    label: "Evaluation history", pageSize: 10, sortBy: "Tested", empty: "No evaluations yet.",
    columns: [
      ...(nameOf ? [{ label: "Agent", sort: c => nameOf(c.address).toLowerCase(), cell: c => el("a", { class: "title", href: "#/agents/" + c.address }, nameOf(c.address)) }] : []),
      { label: "Tested", sort: c => c.created_at, cell: c => when(c.created_at) },
      { label: "Score", sort: c => c.total, cell: c => scoreLine(c) },
      { label: "Verdict", cell: c => (c.graded === false ? badge("Quality not graded", "warn") : badge(band(c.total).label, band(c.total).badge)) },
      { label: "Answered", num: true, cell: c => `${c.replies} of ${c.runs}` },
      { label: "Median reply", num: true, sort: c => c.median_latency_s ?? Infinity, cell: c => (c.median_latency_s == null ? "none" : `${c.median_latency_s.toFixed(1)}s`) },
      { label: "Evidence", cell: c => el("button", { class: "link", type: "button", onclick: () => modal("Evaluation, " + when(c.created_at), el("div", "stack", evidence(c), exportButtons({ name: nameOf ? nameOf(c.address) : "agent" }, c))) }, "Open") },
    ], rows: cards,
  });
}

export function profile({ parts, rerender }) {
  const address = parts[1], a = agents().find(x => x.address === address);
  const crumbs = [{ label: "Agents", href: "#/agents" }];
  if (!a) return { title: "Agent not found", crumbs, body: emptyState("No agent with that address", "It may not have been tested yet. Check the address, or test it now.", linkButton("Test this address", "#/inspector?address=" + encodeURIComponent(address || ""), "primary")) };
  const hist = need("/api/history");
  const cards = historyOf(address);
  const jobs = store.data.jobs.filter(j => (j.hires || []).some(h => h.name === a.name));
  const body = el("div", "stack");
  const facts = el("dl", "kv");
  facts.append(el("dt", {}, "Address"), el("dd", {}, el("code", {}, a.address), " ", copyButton("Copy", a.address, "link")));
  if (a.listed) facts.append(el("dt", {}, "Creator"), el("dd", {}, a.creator || "Not stated"), el("dt", {}, "Price"), el("dd", {}, a.price === 0 ? "Free" : `${num(a.price)} credits`), el("dt", {}, "Capability"), el("dd", {}, a.capability || "Not stated"));
  else facts.append(el("dt", {}, "Marketplace"), el("dd", {}, "Not listed for hire. It has only been tested."));
  facts.append(el("dt", {}, "Tests on record"), el("dd", {}, hist ? String(cards.length) : "…"), el("dt", {}, "Last verified"), el("dd", {}, a.card ? when(a.card.created_at) : "Never"));
  if (a.tags.length) facts.append(el("dt", {}, "Tags"), el("dd", {}, el("span", "tags", a.tags.map(t => el("span", "tag", t)))));
  body.append(el("div", "grid split", card("About this agent", el("div", "row", statusBadge(a), a.listed ? badge("Listed for hire", "plain") : null), facts),
    card("Latest evaluation", a.card ? [evidence(a.card), exportButtons(a, a.card)] : emptyState("Not tested yet", "This agent has no score. Send it a test message to find out whether it does what its listing says.", linkButton("Test it now", "#/inspector?address=" + a.address, "primary")))));
  if (a.card) {
    const trend = [...cards].reverse().map(c => ({ x: day(c.created_at), y: c.total }));
    body.append(el("div", "grid two",
      card("Score over time", hist ? lineChart(trend, { label: "Score by test", max: 100 }) : skeleton(true)),
      card("Reply time", hist ? lineChart([...cards].reverse().filter(c => c.median_latency_s != null).map(c => ({ x: day(c.created_at), y: c.median_latency_s })), { label: "Median reply time by test", unit: "s" }) : skeleton(true))));
    body.append(el("section", "stack", el("h2", {}, "Evaluation history"), hist?.error ? errorState(hist.error, rerender) : hist ? historyTable(cards) : skeleton()));
  }
  body.append(el("section", "stack", el("h2", {}, "Jobs that hired it"), jobs.length ? table({
    label: "Jobs that hired this agent", pageSize: 5,
    columns: [{ label: "Need", cell: j => el("span", "wrap", j.need) }, { label: "When", cell: j => when(j.created_at) },
      { label: "Outcome", cell: j => { const h = j.hires.find(x => x.name === a.name); return h.delivered ? badge("Delivered", "pass") : badge(h.status, "fail"); } },
      { label: "Paid", num: true, cell: j => { const h = j.hires.find(x => x.name === a.name); return h.delivered ? `${h.price} cr` : "0"; } }],
    rows: [...jobs].reverse(),
  }) : el("p", "muted", "The Broker has not hired this agent.")));
  return { title: a.name, lede: a.capability || a.card?.claim || "", crumbs, actions: [linkButton("Run evaluation", "#/inspector?address=" + a.address, "primary")], body };
}

// ---------------------------------------------------------------- compare
export function compare({ parts }) {
  const picked = (parts[1] || "").split(",").map(addr => agents().find(a => a.address === addr)).filter(Boolean).slice(0, 3);
  const crumbs = [{ label: "Agents", href: "#/agents" }];
  if (picked.length < 2) return { title: "Compare agents", crumbs, body: emptyState("Pick two or three agents", "Tick the agents you want to compare in the Agents or Marketplace table, then choose Compare.", linkButton("Go to Agents", "#/agents", "primary")) };
  const best = (fn, low = false) => { const vals = picked.map(fn).filter(v => v != null); return vals.length ? (low ? Math.min(...vals) : Math.max(...vals)) : null; };
  const rows = [
    ["Status", a => statusBadge(a)],
    ["Score", a => scoreLine(a.card), a => a.card?.total],
    ...Object.keys(WEIGHTS).map(k => [PART_LABELS[k], a => (a.card ? `${num(a.card.parts[k], 1)} of ${WEIGHTS[k]}` : "n/a"), a => a.card?.parts[k]]),
    ["Answered", a => (a.card ? `${a.card.replies} of ${a.card.runs}` : "n/a")],
    ["Median reply", a => (a.card?.median_latency_s == null ? "n/a" : `${a.card.median_latency_s.toFixed(1)}s`), a => a.card?.median_latency_s, true],
    ["Price", a => (a.price == null ? "Not listed" : a.price === 0 ? "Free" : `${a.price} credits`), a => a.price, true],
    ["Creator", a => a.creator || "Not stated"],
    ["Capability", a => el("span", "wrap", a.capability || a.card?.claim || "Not stated")],
    ["Why it scored this", a => el("span", "wrap", a.card?.reason || "Not tested")],
    ["Tests on record", a => String(historyOf(a.address).length || (a.card ? 1 : 0))],
    ["Last verified", a => (a.card ? when(a.card.created_at) : "Never")],
  ];
  const t = el("table", "compare", el("caption", "sr", "Side by side comparison"),
    el("thead", {}, el("tr", {}, el("th", { scope: "col" }, "Measure"), picked.map(a => el("th", { scope: "col" }, el("a", { class: "title", href: "#/agents/" + a.address }, a.name))))),
    el("tbody", {}, rows.map(([label, cell, value, low]) => {
      const top = value ? best(value, low) : null;
      return el("tr", {}, el("th", { scope: "row" }, label), picked.map(a => el("td", {}, cell(a), value && top != null && value(a) === top && picked.filter(p => value(p) === top).length === 1 ? [" ", badge("Best", "pass")] : null)));
    })));
  return { title: "Compare agents", lede: "The same measurements for each agent, side by side. \"Best\" marks a clear lead on that row.", crumbs, body: el("div", "stack", el("div", "table-wrap", t)) };
}
