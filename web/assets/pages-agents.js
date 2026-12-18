// Overview, Marketplace, Agents, an agent's profile, and comparison.
import {
  el, store, need, agents, band, BANDS, RANGES, inRange, mean, num, plural, when, ago, day, shortAddr,
  badge, statusBadge, stateBadge, scoreLine, evidence, table, emptyState, errorState, skeleton, stat, card, linkButton,
  segmented, chips, field, copyButton, download, WEIGHTS, PART_LABELS, toast, modal,
} from "./core.js";
import { lineChart, stackChart, sparkline, buckets } from "./charts.js";

const ui = { range: "all", q: "", status: "all", sort: "score", maxPrice: "", listBand: "all", listQ: "", picked: new Set() };
const TOOL_NAMES = { "northstar-inspector": "Inspector", "northstar-listing-doctor": "Listing Doctor", "northstar-doctor": "Listing Doctor", "northstar-broker": "Broker", web: "Web app" };
export const toolName = agent => TOOL_NAMES[agent] || agent || "Unknown";
export const demoBanner = () => (store.data?.mode === "demo"
  ? el("p", { class: "banner", role: "note" }, "Demo data. These are sample agents graded by an offline stand-in, not real marketplace results.") : null);
const rangePicker = rerender => segmented("Period", RANGES, ui.range, v => { ui.range = v; rerender(); });
const duration = x => (new Date(x.updated_at) - new Date(x.created_at)) / 1000;
const historyOf = address => need("/api/history")?.value?.history?.[address] || [];

// ---------------------------------------------------------------- Overview
export function overview({ rerender }) {
  const d = store.data, all = agents();
  const ex = need("/api/executions"), hist = need("/api/history");
  const body = el("div", "stack");
  body.append(demoBanner());
  const runs = (ex?.value?.executions || []).filter(x => inRange(x.created_at, ui.range));
  const jobs = d.jobs.filter(j => inRange(j.created_at, ui.range));
  const cards = Object.values(hist?.value?.history || {}).flat().filter(c => inRange(c.created_at, ui.range));
  const graded = all.filter(a => a.card && a.card.graded !== false);
  const count = state => runs.filter(x => x.state === state).length;
  const active = runs.filter(x => ["running", "received", "awaiting_approval"].includes(x.state)).length;

  const stats = el("dl", "grid stats stats");
  stats.append(
    stat("Total agents", num(all.length), `${all.filter(a => a.listed).length} listed for hire`),
    stat("Verified agents", num(all.filter(a => a.verified).length), "graded test, 70 or more"),
    stat("Active executions", ex ? num(active) : "…", "running or awaiting approval"),
    stat("Succeeded", ex ? num(count("succeeded")) : "…", "executions in this period"),
    stat("Failed", ex ? num(count("failed")) : "…", "executions in this period"),
    stat("Average quality", graded.length ? [num(mean(graded.map(a => a.card.total))), el("small", {}, " /100")] : "n/a", graded.length ? `latest score of ${plural(graded.length, "agent")}` : "no graded test yet"),
    stat("Marketplace spending", [num(jobs.reduce((s, j) => s + j.spent, 0)), el("small", {}, " credits")], `${plural(jobs.length, "job")} in this period`),
  );
  body.append(stats);
  if (ex?.error) body.append(errorState(ex.error, rerender));

  if (!all.length && !runs.length && !jobs.length) {
    body.append(emptyState("Nothing has run yet", "Test an agent to give it a score, or give the Broker a job. Activity, trends and spending appear here as soon as there is some.",
      el("div", "row", linkButton("Test an agent", "#/inspector", "primary"), linkButton("Hire for a job", "#/broker"))));
    return page(body, rerender);
  }

  const trend = buckets(cards).map(g => ({ x: g.x, title: g.title, y: mean(g.items.map(c => c.total)) }));
  const perf = buckets(runs).map(g => ({ x: g.x, title: g.title, ok: g.items.filter(x => x.state === "succeeded").length, bad: g.items.filter(x => x.state === "failed").length, other: g.items.filter(x => !["succeeded", "failed"].includes(x.state)).length }));
  body.append(el("div", "grid two",
    card("Agent reliability", el("p", "muted small", "Average score of every test run each day."), hist ? lineChart(trend, { label: "Average test score by day", max: 100 }) : skeleton(true)),
    card("Execution performance", el("p", "muted small", "Requests handled each day, by how they ended."), ex ? stackChart(perf, { label: "Executions by day" }) : skeleton(true))));

  const recent = runs.slice(0, 8);
  const top = [...all].filter(a => a.card).sort((a, b) => b.card.total - a.card.total).slice(0, 5);
  body.append(el("div", "grid two",
    el("section", "card flush", el("div", "card-head spread", el("h2", {}, "Recent activity"), el("a", { class: "link", href: "#/broker/executions" }, "All executions")),
      !ex ? el("div", { style: "padding:1.5rem" }, skeleton()) : table({
        label: "Recent executions", pageSize: 0, empty: "No executions in this period.",
        columns: [
          { label: "Tool", cell: x => toolName(x.agent) },
          { label: "Status", cell: x => stateBadge(x.state) },
          { label: "Took", cell: x => (x.state === "running" ? "…" : `${num(duration(x), 1)}s`), num: true },
          { label: "When", cell: x => el("time", { dateTime: x.created_at, title: when(x.created_at) }, ago(x.created_at)) },
        ], rows: recent,
      })),
    el("section", "card flush", el("div", "card-head spread", el("h2", {}, "Highest scoring agents"), el("a", { class: "link", href: "#/agents" }, "All agents")),
      table({
        label: "Highest scoring agents", pageSize: 0, empty: "No agent has been tested yet.",
        columns: [
          { label: "Agent", cell: a => el("a", { class: "title", href: "#/agents/" + a.address }, a.name) },
          { label: "Score", cell: a => scoreLine(a.card) },
          { label: "Status", cell: statusBadge },
        ], rows: top,
      }))));
  return page(body, rerender);
  function page(node, rr) {
    return { title: "Overview", lede: "What is running, what has been verified, and what it cost.", crumbs: [], actions: [rangePicker(rr)], body: node };
  }
}

// ---------------------------------------------------------------- agent tables
function agentTable(list, { price }) {
  const columns = [
    { label: "Compare", cell: a => el("input", { type: "checkbox", "aria-label": `Compare ${a.name}`, checked: ui.picked.has(a.address), onchange: e => {
      if (e.target.checked && ui.picked.size >= 3) { e.target.checked = false; toast("Compare up to three agents at a time.", "error"); return; }
      e.target.checked ? ui.picked.add(a.address) : ui.picked.delete(a.address); syncCompare();
    } }) },
    { label: "Agent", sort: a => a.name.toLowerCase(), cell: a => el("div", "stack tight", el("a", { class: "title", href: "#/agents/" + a.address }, a.name), el("span", "muted small", a.creator ? `by ${a.creator}` : shortAddr(a.address))) },
    { label: "Capability", cell: a => el("div", "stack tight", el("span", "wrap", a.capability || a.card?.claim || "Not stated"), a.tags.length ? el("span", "tags", a.tags.map(t => el("span", "tag", t))) : null) },
    { label: "Status", cell: statusBadge },
    { label: "Score", sort: a => a.card?.total ?? -1, cell: a => scoreLine(a.card) },
  ];
  if (price) columns.push({ label: "Price", num: true, sort: a => a.price ?? Infinity, cell: a => (a.price == null ? "" : a.price === 0 ? "Free" : `${num(a.price)} cr`) });
  columns.push(
    { label: "History", cell: a => sparkline([...historyOf(a.address)].reverse().map(c => c.total)) },
    { label: "Last verified", sort: a => a.card?.created_at || "", cell: a => (a.card ? el("time", { dateTime: a.card.created_at, title: when(a.card.created_at) }, ago(a.card.created_at)) : el("span", "muted", "Never")) });
  const sortMap = { score: ["Score", "desc"], price: ["Price", "asc"], name: ["Agent", "asc"], recent: ["Last verified", "desc"] };
  const [sortBy, sortDir] = sortMap[ui.sort] || sortMap.score;
  return table({ label: price ? "Agents listed for hire" : "All known agents", columns, rows: list, pageSize: 10, sortBy, sortDir, empty: "No agent matches these filters." });
}
function syncCompare() {
  const b = document.getElementById("compare-btn");
  if (!b) return;
  const n = ui.picked.size;
  b.textContent = n < 2 ? "Compare (pick 2 or 3)" : `Compare ${n} agents`;
  b.setAttribute("aria-disabled", n < 2);
  b.href = n < 2 ? "#/" + location.hash.split("/")[1] : "#/compare/" + [...ui.picked].join(",");
}
function compareButton() {
  const b = el("a", { class: "btn", id: "compare-btn", href: "#/agents", onclick: e => { if (ui.picked.size < 2) { e.preventDefault(); toast("Tick two or three agents in the table first."); } } }, "Compare");
  queueMicrotask(syncCompare);
  return b;
}
const STATUS = [{ key: "all", label: "Any status" }, { key: "verified", label: "Verified" }, { key: "mixed", label: "Answered, with problems" }, { key: "naughty", label: "Did not deliver" }, { key: "untested", label: "Not tested" }];
const matchStatus = (a, s) => s === "all" || (s === "verified" ? a.verified : s === "untested" ? !a.card : a.card && a.band.key === s && !a.verified);
const matchText = (a, q) => !q || [a.name, a.creator, a.capability, a.card?.claim, a.address].some(v => (v || "").toLowerCase().includes(q.toLowerCase()));

export function marketplace({ rerender }) {
  const listed = agents().filter(a => a.listed);
  const body = el("div", "stack");
  body.append(demoBanner());
  if (!listed.length) {
    body.append(emptyState("No agents are listed for hire", "The marketplace shows the agents in the Broker's registry. Add the agents you bought to data/registry.json (name, address, creator, capability, price) and they appear here with their test scores.", linkButton("See every tested agent", "#/agents")));
    return { title: "Marketplace", lede: "Agents the Broker can hire, with what they cost and how they tested.", crumbs: [], body };
  }
  const search = el("input", { type: "search", value: ui.q, placeholder: "Name, creator or capability", oninput: e => { ui.q = e.target.value; draw(); } });
  const status = el("select", { onchange: e => { ui.status = e.target.value; draw(); } }, STATUS.map(o => el("option", { value: o.key, selected: ui.status === o.key }, o.label)));
  const price = el("input", { type: "number", min: 0, value: ui.maxPrice, placeholder: "Any", oninput: e => { ui.maxPrice = e.target.value; draw(); } });
  const sort = el("select", { onchange: e => { ui.sort = e.target.value; draw(); } }, [["score", "Highest score"], ["price", "Lowest price"], ["recent", "Recently verified"], ["name", "Name"]].map(([k, l]) => el("option", { value: k, selected: ui.sort === k }, l)));
  const out = el("div", "stack"), summary = el("p", { class: "muted small", role: "status" });
  function draw() {
    const rows = listed.filter(a => matchText(a, ui.q) && matchStatus(a, ui.status) && (ui.maxPrice === "" || (a.price ?? 0) <= Number(ui.maxPrice)));
    summary.textContent = `${plural(rows.length, "agent")} of ${listed.length}. Capability tags are taken from each listing's own words.`;
    out.replaceChildren(agentTable(rows, { price: true }));
  }
  draw();
  body.append(el("div", "toolbar", field("Search", search, { cls: "search" }), field("Status", status), field("Max price (credits)", price), field("Sort by", sort)), summary, out);
  return { title: "Marketplace", lede: "Agents the Broker can hire, with what they cost and how they tested.", crumbs: [], actions: [compareButton(), linkButton("Hire for a job", "#/broker", "primary")], body };
}

export function agentList({ rerender }) {
  const all = agents();
  const body = el("div", "stack");
  body.append(demoBanner());
  if (!all.length) {
    body.append(emptyState("No agent is known yet", "Agents appear here once the Inspector has tested them or they are added to the Broker's registry.", linkButton("Test the first one", "#/inspector", "primary")));
    return { title: "Agents", lede: "Every agent North Star knows about, tested or not.", crumbs: [], body };
  }
  const options = [{ key: "all", label: "All", n: all.length }, ...BANDS.map(b => ({ key: b.key, label: b.label, n: all.filter(a => a.card && a.band.key === b.key).length })), { key: "untested", label: "Not tested", n: all.filter(a => !a.card).length }];
  const search = el("input", { type: "search", value: ui.listQ, placeholder: "Name, claim or address", oninput: e => { ui.listQ = e.target.value; draw(); } });
  const out = el("div", "stack");
  function draw() {
    out.replaceChildren(agentTable(all.filter(a => matchText(a, ui.listQ) && (ui.listBand === "all" || (ui.listBand === "untested" ? !a.card : a.card && a.band.key === ui.listBand))), { price: false }));
  }
  draw();
  body.append(el("div", "toolbar", field("Search", search, { cls: "search" }), chips("Verdict", options, ui.listBand, v => { ui.listBand = v; draw(); })), out);
  return { title: "Agents", lede: "Every agent North Star knows about, tested or not. Open one to see the evidence behind its score.", crumbs: [], actions: [compareButton(), linkButton("Test an agent", "#/inspector", "primary")], body };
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
  body.append(demoBanner());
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
  return { title: "Compare agents", lede: "The same measurements for each agent, side by side. \"Best\" marks a clear lead on that row.", crumbs, body: el("div", "stack", demoBanner(), el("div", "table-wrap", t)) };
}
