// Overview, Marketplace, Agents, an agent's profile, and comparison.
import {
  el, store, need, agents, band, BANDS, RANGES, inRange, mean, num, secs, plural, when, ago, day, shortAddr, LIVE,
  badge, statusBadge, stateBadge, stateName, agentName, scoreLine, evidence, agentCard, table, emptyState, errorState, skeleton, card, linkButton, icon, happened,
  segmented, chips, field, metrics, pager, source, copyButton, download, WEIGHTS, PART_LABELS, toast, modal,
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
      { label: "Answering", value: num(answering.length), unit: ` of ${tested.length}`, href: "#/agents", help: "Of the agents that have been tested, those that replied to at least one message in their latest test. Agents are not pinged between tests." },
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
  // A run nobody approved "took" as long as the wait, which would flatten every other bar.
  const latest = runs.filter(x => ["succeeded", "failed"].includes(x.state)).slice(0, 60).reverse().map(x => ({ title: `${toolName(x.agent)}, ${when(x.created_at)}`, seconds: took(x), tone: toneOf(x), outcome: stateName(x.state).toLowerCase(), href: runHref(x) }));
  const latestCard = card("Latest runs", el("p", "muted small", `One bar for each of the last ${plural(latest.length, "run")} that finished. Its height is how long the run took. Choose a bar to open it.`), ex ? runChart(latest, { label: "Latest runs and how long each took" }) : skeleton(true));

  const health = [...all].sort((a, b) => (a.card ? a.card.total : 1000) - (b.card ? b.card.total : 1000));
  body.append(el("div", "grid wide-left", el("div", "stack", latestCard,
    el("section", "card flush", el("div", "card-head spread", el("div", {}, el("h2", {}, "Agent health"), el("p", {}, "Lowest scores first, from each agent's latest test.")), el("a", { class: "link", href: "#/agents" }, "All agents")),
      table({ label: "Agent health", pageSize: 6, empty: "No agent is known yet.", rows: health, columns: [
        { label: "Agent", cell: a => el("a", { class: "title", href: "#/agents/" + a.address }, a.name) }, { label: "Status", cell: statusBadge }, { label: "Score", cell: a => scoreLine(a.card) },
        { label: "Since last test", cell: a => (a.card ? change(a.card, historyOf(a.address)[1]) : "") }, { label: "Reply", num: true, cell: a => (a.card ? (a.card.median_latency_s == null ? "none" : secs(a.card.median_latency_s)) : "") }] }))),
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
    `Replies: ${c.replies} of ${c.runs}; median reply ${c.median_latency_s == null ? "n/a" : secs(c.median_latency_s)}`,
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
      { label: "Since the test before", cell: c => { const all = historyOf(c.address); return change(c, all[all.findIndex(o => o.created_at === c.created_at) + 1]); } },
      { label: "Answered", num: true, cell: c => `${c.replies} of ${c.runs}` },
      { label: "Median reply", num: true, sort: c => c.median_latency_s ?? Infinity, cell: c => (c.median_latency_s == null ? "none" : secs(c.median_latency_s)) },
      { label: "Evidence", cell: c => el("button", { class: "link", type: "button", onclick: () => modal("Evaluation, " + when(c.created_at), el("div", "stack", evidence(c), exportButtons({ name: nameOf ? nameOf(c.address) : "agent" }, c))) }, "Open") },
    ], rows: cards,
  });
}

/** The hires of one agent across all jobs. Matched by address: two agents can share a name. */
const hiresOf = a => store.data.jobs.flatMap(j => (j.hires || []).filter(h => (h.address ? h.address === a.address : h.name === a.name)).map(h => ({ ...h, job: j }))).reverse();
const paid = hires => hires.filter(h => h.delivered).reduce((n, h) => n + h.price, 0);

export function profile({ parts, rerender }) {
  const address = parts[1], a = agents().find(x => x.address === address), crumbs = [{ label: "Agents", href: "#/agents" }];
  if (!a) return { title: "Agent not found", crumbs, body: emptyState("No agent with that address", "It may not have been tested yet. Check the address, or test it now.", linkButton("Test this address", "#/inspector?address=" + encodeURIComponent(address || ""), "primary")) };
  const hist = need("/api/history"), cards = historyOf(address), hires = hiresOf(a), delivered = hires.filter(h => h.delivered), c = a.card, body = el("div", "stack");
  const others = agents().filter(o => o.address !== address && o.card);
  body.append(el("div", "row", statusBadge(a), a.listed ? badge("For hire", "plain") : badge("Not for hire", "plain"), el("code", "small", shortAddr(a.address)), copyButton("Copy address", a.address, "link small")));

  const sent = cards.reduce((n, t) => n + t.runs, 0), got = cards.reduce((n, t) => n + t.replies, 0), replyTimes = cards.map(t => t.median_latency_s).filter(t => t != null);
  if (c || hires.length) body.append(metrics([
    { title: "Tests on record", items: [
      { label: "Tests", value: hist ? num(cards.length) : "…", help: "The server keeps up to 20 tests for each agent." },
      { label: "Messages answered", value: sent ? `${num(100 * got / sent)}%` : "n/a", unit: sent ? ` ${got} of ${sent}` : "", help: "Replies received within the time limit, over every test on record." },
      { label: "Typical reply", value: replyTimes.length ? (median(replyTimes) < .1 ? "<0.1" : num(median(replyTimes), 1)) : "n/a", unit: replyTimes.length ? "s" : "", help: "The middle of the median reply times of all tests." }] },
    { title: "Work for the Broker", items: [
      { label: "Times hired", value: num(hires.length), help: "How often the Broker picked this agent for part of a job." },
      { label: "Passed the check", value: hires.length ? `${num(100 * delivered.length / hires.length)}%` : "n/a", unit: hires.length ? ` ${delivered.length} of ${hires.length}` : "", help: "The Broker checks every reply before paying for it." },
      { label: "Credits earned", value: num(paid(hires)), help: "Paid only for work that passed its check." }] }]));

  const says = el("dl", "kv");
  says.append(el("dt", {}, "Does"), el("dd", {}, a.capability || "Not listed for hire, so there is no listing to show."));
  if (a.listed) says.append(el("dt", {}, "Price"), el("dd", {}, a.price === 0 ? "Free" : plural(a.price, "credit") + " a task"), el("dt", {}, "Creator"), el("dd", {}, a.creator || "Not stated"));
  if (c?.claim && c.claim !== a.capability) says.append(el("dt", {}, "Claim it was tested on"), el("dd", {}, c.claim));
  if (a.tags.length) says.append(el("dt", {}, "Words it uses"), el("dd", {}, el("span", "tags", a.tags.map(t => el("span", "tag", t)))));
  const tests = c?.graded === false ? "Its latest test could not grade quality, so this claim is only partly checked." : a.verified ? "Its latest test supports the claim it was tested on." : c ? "Its latest test does not support the claim it was tested on." : "Nobody has tested this yet.";
  body.append(el("div", "grid split",
    el("div", "stack", card("What the creator says", el("div", "row", source("creator")), says, el("p", a.verified ? "note-ok" : "note-warn", tests)),
      others.length ? card("Compare it", el("p", "muted", "See the same measurements side by side with another tested agent."), compareWith(a, others)) : null),
    c ? card("What its latest test found", el("div", "row", source("measured"), source("model")), evidence(c), exportButtons(a, c))
      : card("What testing found", emptyState("Not tested yet", "This agent has no score. Send it a test message to find out whether it does what its listing says.", linkButton("Test it now", "#/inspector?address=" + a.address, "primary")))));
  if (c) {
    const points = [...cards].reverse();
    body.append(el("div", "grid two",
      card("Score, test by test", hist ? lineChart(points.map(t => ({ x: day(t.created_at), title: when(t.created_at), y: t.total, note: t.graded === false ? "of 60, quality not graded" : "of 100" })), { label: "Score of each test", max: 100, what: "score" }) : skeleton(true)),
      card("Reply time, test by test", hist ? lineChart(points.filter(t => t.median_latency_s != null).map(t => ({ x: day(t.created_at), title: when(t.created_at), y: t.median_latency_s, note: "median reply" })), { label: "Median reply time of each test", unit: "s", what: "median reply", empty: "It has never replied to a test message." }) : skeleton(true))));
    body.append(el("section", "stack", el("h2", {}, "Every test"), hist?.error ? errorState(hist.error, rerender) : hist ? historyTable(cards) : skeleton()));
  }
  body.append(el("section", "stack", el("h2", {}, "Jobs that hired it"), hires.length ? table({ label: "Jobs that hired this agent", pageSize: 5, rows: hires, columns: [
    { label: "Job", cell: h => (h.job.execution_id ? el("a", { class: "link wrap", href: "#/broker/job/" + h.job.execution_id }, h.job.need) : el("span", "wrap", h.job.need)) },
    { label: "Outcome", cell: h => (h.delivered ? badge("Delivered", "pass") : badge("Not delivered", "fail")) }, { label: "What happened", cell: h => el("span", "wrap", happened(h.status)) },
    { label: "Paid", num: true, cell: h => (h.delivered ? plural(h.price, "credit") : "Nothing") }, { label: "When", cell: h => when(h.job.created_at) }] }) : el("p", "muted", "The Broker has not hired this agent.")));
  return { title: a.name, lede: a.creator ? `Made by ${a.creator}` : "", crumbs, actions: [linkButton("Test it again", "#/inspector?address=" + a.address, "primary")], body };
}
function compareWith(a, others) {
  const pickOne = el("select", {}, others.map(o => el("option", { value: o.address }, `${o.name}, scored ${Math.round(o.card.total)}`)));
  return el("div", "stack", field("Other agent", pickOne), el("button", { class: "btn", type: "button", onclick: () => { location.hash = `#/compare/${a.address},${pickOne.value}`; } }, "Compare"));
}

// ---------------------------------------------------------------- compare
export function compare({ parts }) {
  const picked = (parts[1] || "").split(",").map(addr => agents().find(a => a.address === addr)).filter(Boolean).slice(0, 3), crumbs = [{ label: "Agents", href: "#/agents" }];
  if (picked.length < 2) return { title: "Compare agents", crumbs, body: emptyState("Pick two or three agents", "Tick Compare on the agents you want, in Agents or the Marketplace, then choose Compare.", linkButton("Go to Agents", "#/agents", "primary")) };
  need("/api/history");
  const none = el("span", "muted", "Not tested"), bar = (a, key) => {
    if (!a.card) return none.cloneNode(true);
    if (key === "quality" && a.card.graded === false) return el("span", "muted", "Not graded");
    const fill = el("i"); fill.style.width = 100 * a.card.parts[key] / WEIGHTS[key] + "%";
    return el("div", "cell-bar", el("span", { class: "bar" + (key === "quality" ? " judged" : ""), "aria-hidden": "true" }, fill), el("span", {}, `${num(a.card.parts[key], a.card.parts[key] % 1 ? 1 : 0)} of ${WEIGHTS[key]}`));
  };
  const full = a => (a.card && a.card.graded !== false ? a.card.total : null);
  const groups = [
    ["creator", [["What it does", a => el("span", "wrap", a.capability || a.card?.claim || "Not stated")], ["Creator", a => a.creator || el("span", "muted", "Not stated")], ["Price", a => (a.price == null ? el("span", "muted", "Not for hire") : a.price === 0 ? "Free" : plural(a.price, "credit")), a => a.price, true]]],
    ["measured", [["Verdict", a => statusBadge(a)], ["Score", a => scoreLine(a.card), full], ["Answers at all", a => bar(a, "answers"), a => a.card?.parts.answers], ["Speed", a => bar(a, "speed"), a => a.card?.parts.speed], ["Consistency", a => bar(a, "consistency"), a => a.card?.parts.consistency],
      ["Median reply", a => (!a.card ? none.cloneNode(true) : a.card.median_latency_s == null ? "No reply" : secs(a.card.median_latency_s)), a => (a.card?.median_latency_s == null ? null : Math.round(a.card.median_latency_s * 10) / 10), true],
      ["Past scores", a => sparkline([...historyOf(a.address)].reverse().map(t => t.total))], ["Last tested", a => (a.card ? when(a.card.created_at) : "Never")]]],
    ["model", [["Quality", a => bar(a, "quality"), a => (a.card && a.card.graded !== false ? a.card.parts.quality : null)], ["Why it scored this", a => el("span", "wrap", a.card?.reason || "Not tested")]]],
    ["recorded", [["Times hired", a => num(hiresOf(a).length)], ["Passed the check", a => { const h = hiresOf(a); return h.length ? `${h.filter(x => x.delivered).length} of ${h.length}` : el("span", "muted", "Never hired"); }, a => { const h = hiresOf(a); return h.length ? h.filter(x => x.delivered).length / h.length : null; }], ["Credits earned", a => num(paid(hiresOf(a)))]]],
  ];
  const leads = (a, value, low) => { const all = picked.map(value), v = value(a); return v != null && all.filter(x => x != null).length > 1 && all.every((x, i) => picked[i] === a || x == null || (low ? v < x : v > x)); };
  const t = el("table", "compare", el("caption", "sr", "Side by side comparison"),
    el("thead", {}, el("tr", {}, el("th", { scope: "col" }, el("span", "sr", "Measure")), picked.map(a => el("th", { scope: "col" }, el("a", { class: "title", href: "#/agents/" + a.address }, a.name))))),
    groups.map(([kind, rows]) => el("tbody", {}, el("tr", "band", el("th", { scope: "rowgroup", colSpan: picked.length + 1 }, source(kind))),
      rows.map(([label, cell, value, low]) => el("tr", {}, el("th", { scope: "row" }, label), picked.map(a => el("td", {}, el("div", "row", cell(a), value && leads(a, value, low) ? badge("Best", "plain") : null))))))));
  return { title: "Compare agents", lede: "The same facts for each agent, grouped by where they come from. \"Best\" marks a clear lead on a row.", crumbs, actions: [linkButton("Hire for a job", "#/broker", "primary")],
    body: el("div", "stack", el("div", { class: "table-wrap", tabIndex: 0, role: "region", "aria-label": "Comparison" }, t), el("p", "muted small", "Agents may have been tested with different messages, so compare scores as a guide. Replies are not stored, so they cannot be shown side by side.")) };
}
