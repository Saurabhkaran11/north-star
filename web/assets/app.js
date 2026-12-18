// The shell: navigation, routing, search, notifications, account menu, sign-in, polling.
import { $, el, icon, store, subscribe, refresh, restoreRuns, api, can, agents, when, ago, badge, toast, field, validate, skeleton, errorState } from "./core.js";
import { overview, marketplace, agentList, profile, compare } from "./pages-agents.js";
import { inspector, doctor } from "./pages-tools.js";
import { broker } from "./pages-broker.js";
import { analytics, developers, admin } from "./pages-admin.js";

const PAGES = [
  { key: "overview", label: "Overview", view: overview, d: "M4 13h6V4H4zM14 20h6v-9h-6zM4 20h6v-3H4zM14 7h6V4h-6z" },
  { key: "marketplace", label: "Marketplace", view: marketplace, d: "M4 9l1.5-5h13L20 9M4 9v11h16V9M4 9h16M9 20v-6h6v6" },
  { key: "agents", label: "Agents", view: agentList, sub: profile, d: "M12 12a4 4 0 100-8 4 4 0 000 8zM4.5 20a7.5 7.5 0 0115 0" },
  { key: "inspector", label: "Inspector", view: inspector, d: "M10.5 17a6.5 6.5 0 100-13 6.5 6.5 0 000 13zM15.5 15.5L20 20M8 10.5l2 2 3.5-3.5" },
  { key: "doctor", label: "Listing Doctor", view: doctor, d: "M6 3h9l4 4v14H6zM14 3v5h5M9.5 14.5h6M12.5 11.5v6" },
  { key: "broker", label: "Broker", view: broker, d: "M6 8a2 2 0 100-4 2 2 0 000 4zM18 8a2 2 0 100-4 2 2 0 000 4zM12 20a2 2 0 100-4 2 2 0 000 4zM6 8c0 5 6 3 6 8M18 8c0 5-6 3-6 8" },
  { key: "analytics", label: "Analytics", view: analytics, d: "M4 20V4M4 20h16M8 16v-4M12 16V8M16 16v-6" },
  { key: "developers", label: "Developers", view: developers, d: "M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14" },
  { key: "admin", label: "Administration", view: admin, needs: "audit:read", d: "M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6zM9 12l2 2 4-4" },
];
const HIDDEN = { compare: { label: "Compare agents", view: compare, parent: "agents" } };
const visible = () => PAGES.filter(p => !p.needs || can(p.needs));
const main = $("main"), shell = $("shell");
let lastRoute = "", dirty = false;

function route() {
  const [path, qs] = (location.hash.replace(/^#\/?/, "") || "overview").split("?");
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  return { parts, query: new URLSearchParams(qs || ""), key: parts[0] };
}

// ---- navigation ----
function drawNav() {
  const { key } = route(), current = HIDDEN[key]?.parent || key;
  const counts = { agents: agents().length || null, marketplace: agents().filter(a => a.listed).length || null };
  $("nav").replaceChildren(...visible().map(p => el("li", {}, el("a", { href: "#/" + p.key, "aria-current": p.key === current ? "page" : null, "aria-label": shell.classList.contains("collapsed") ? p.label : null, title: shell.classList.contains("collapsed") ? p.label : null },
    icon(p.d), el("span", "label", p.label), counts[p.key] ? el("span", { class: "count" }, String(counts[p.key])) : null))));
}
function setNavOpen(open) {
  shell.classList.toggle("nav-open", open);
  $("menu").setAttribute("aria-expanded", open);
  $("menu").setAttribute("aria-label", open ? "Close navigation" : "Open navigation");
  if (open) $("nav").querySelector("a")?.focus();
}
$("menu").addEventListener("click", () => setNavOpen(!shell.classList.contains("nav-open")));
shell.addEventListener("click", e => { if (e.target === shell) setNavOpen(false); });
$("collapse").addEventListener("click", () => {
  const on = shell.classList.toggle("collapsed");
  localStorage.setItem("northstar-collapsed", on ? "1" : "");
  $("collapse").setAttribute("aria-pressed", on);
  $("collapse").setAttribute("aria-label", on ? "Expand navigation" : "Collapse navigation");
  drawNav();
});
if (localStorage.getItem("northstar-collapsed")) $("collapse").click();

// ---- sign-in ----
function signIn() {
  const key = el("input", { type: "password", required: true, autocomplete: "current-password" });
  const form = el("form", { class: "card stack signin", novalidate: true }, el("h1", {}, "Sign in to North Star"),
    el("p", "muted", store.error.status === 403 ? "That key is not allowed to view this workspace. Try another." : api.hasKey() ? "That key was not accepted. Check it and try again." : "This workspace needs an access key. Ask its administrator for one."),
    field("Access key", key, { hint: "Kept for this browser tab only." }), el("button", { class: "btn primary", type: "submit" }, "Sign in"));
  form.addEventListener("submit", async e => { e.preventDefault(); if (!validate(form)) return; api.setKey(key.value.trim()); await refresh(); });
  return form;
}

// ---- page rendering ----
function render() {
  const r = route(), sig = location.hash;
  const moved = sig !== lastRoute;
  if (!moved) {
    const a = document.activeElement;
    if (a && main.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && !/^(radio|checkbox)$/.test(a.type)) { dirty = true; return; }
  }
  dirty = false;
  drawNav(); drawMode(); drawBell(); drawAccount();
  if (!store.data) {
    $("crumbs").replaceChildren();
    if (store.error && [401, 403].includes(store.error.status)) main.replaceChildren(signIn());
    else if (store.error) main.replaceChildren(errorState(store.error, refresh));
    else main.replaceChildren(el("div", "stack", skeleton(true), skeleton()));
    return;
  }
  const page = visible().find(p => p.key === r.key) || HIDDEN[r.key];
  if (!page) { location.replace("#/overview"); return; }
  const view = page.sub && r.parts[1] ? page.sub : page.view;
  let out;
  try { out = view({ parts: r.parts, query: r.query, rerender: render }); }
  catch (e) { console.error(e); out = { title: page.label, crumbs: [], body: errorState(new Error("This page hit an error while drawing. Reload to try again.")) }; }
  const focus = moved ? null : focusKey();
  const y = scrollY;
  const crumbs = [{ label: "North Star", href: "#/overview" }, ...(out.crumbs || []), { label: out.title }];
  $("crumbs").replaceChildren(...crumbs.map((c, i) => el("li", {}, i < crumbs.length - 1 ? el("a", { href: c.href }, c.label) : el("span", { "aria-current": "page" }, c.label))));
  main.replaceChildren(...[
    store.error ? el("p", { class: "banner error", role: "alert" }, "Not connected. Showing the last data received; retrying.") : null,
    el("div", "page-head", el("div", {}, el("h1", { tabIndex: -1 }, out.title), out.lede ? el("p", {}, out.lede) : null), out.actions?.length ? el("div", "row no-print", out.actions) : null),
    out.body].filter(Boolean));
  document.title = `${out.title} | North Star`;
  if (moved) { const first = !lastRoute; lastRoute = sig; scrollTo(0, 0); if (!first) main.querySelector("h1").focus({ preventScroll: true }); if (shell.classList.contains("nav-open")) setNavOpen(false); }
  else { scrollTo(0, y); if (focus) main.querySelector(focus)?.focus({ preventScroll: true }); }
}
function focusKey() {
  const a = document.activeElement;
  if (!a || !main.contains(a)) return null;
  if (a.name && a.type === "radio") return `input[name="${CSS.escape(a.name)}"][value="${CSS.escape(a.value)}"]`;
  if (a.id) return "#" + CSS.escape(a.id);
  return null;
}
main.addEventListener("focusout", () => { if (dirty) setTimeout(() => { if (dirty) render(); }, 0); });

// ---- top bar ----
function drawMode() {
  const d = store.data;
  $("mode").replaceChildren(d ? (d.mode === "live" ? badge("Live agents", "pass") : badge("Demo data", "warn")) : "");
}
function closePops(except) {
  for (const [btn, pop] of [["bell", "bell-pop"], ["account", "account-pop"]]) if (pop !== except) { $(pop).hidden = true; $(btn).setAttribute("aria-expanded", "false"); }
}
function togglePop(btn, pop) {
  const open = $(pop).hidden;
  closePops(open ? pop : null);
  $(pop).hidden = !open; $(btn).setAttribute("aria-expanded", open);
  if (open) $(pop).querySelector("a, button, input")?.focus();
}
document.addEventListener("click", e => { if (!e.target.closest(".pop-anchor")) closePops(); });

/** Things worth attention, taken from stored data: nothing here is invented. */
function notices() {
  const d = store.data, out = [];
  if (!d) return out;
  for (const x of store.cache["/api/executions"]?.value?.executions || []) {
    if (x.state === "failed") out.push({ at: x.updated_at, title: "An execution failed", text: x.error || "Open Executions for its steps.", href: /broker/.test(x.agent) ? "#/broker/job/" + x.id : "#/broker/executions" });
    if (x.state === "awaiting_approval") out.push({ at: x.updated_at, title: "A plan is waiting for approval", text: "The Broker paused before spending.", href: "#/broker/job/" + x.id });
  }
  for (const a of agents()) {
    if (a.card?.flags?.length) out.push({ at: a.card.created_at, title: `${a.name} was flagged`, text: a.card.flags[0], href: "#/agents/" + a.address });
    else if (a.card && a.card.total < 40) out.push({ at: a.card.created_at, title: `${a.name} did not deliver`, text: `Scored ${Math.round(a.card.total)} in its latest test.`, href: "#/agents/" + a.address });
  }
  for (const j of d.jobs) { const bad = (j.hires || []).filter(h => !h.delivered); if (bad.length) out.push({ at: j.created_at, title: `${bad.length} hired agent${bad.length > 1 ? "s" : ""} failed a job`, text: j.need.slice(0, 70), href: j.execution_id ? "#/broker/job/" + j.execution_id : "#/broker/receipts" }); }
  return out.sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 12);
}
const seenAt = () => Number(localStorage.getItem("northstar-seen") || 0);
function drawBell() {
  const list = notices(), unread = list.filter(n => new Date(n.at).getTime() > seenAt()).length;
  const bell = $("bell");
  bell.querySelector(".dot")?.remove();
  bell.setAttribute("aria-label", unread ? `Notifications, ${unread} new` : "Notifications");
  if (unread) bell.append(el("span", { class: "dot", "aria-hidden": "true" }, String(unread)));
  $("bell-pop").replaceChildren(el("h2", {}, "Notifications"), list.length
    ? el("ul", {}, list.map(n => el("li", {}, el("a", { href: n.href, onclick: () => closePops() }, el("b", {}, n.title), el("span", "small wrap", n.text), el("small", {}, ago(n.at))))))
    : el("p", { class: "muted small", style: "padding:.25rem .75rem .75rem" }, "Nothing needs attention. Failed executions, flagged agents and plans awaiting approval show up here."));
}
$("bell").addEventListener("click", () => { togglePop("bell", "bell-pop"); localStorage.setItem("northstar-seen", String(Date.now())); if ($("bell-pop").hidden) drawBell(); else $("bell").querySelector(".dot")?.remove(); });

function setTheme(t) {
  t === "system" ? delete document.documentElement.dataset.theme : (document.documentElement.dataset.theme = t);
  localStorage.setItem("northstar-theme", t);
  drawAccount(true);
}
function drawAccount(keepOpen) {
  const u = store.data?.user, theme = localStorage.getItem("northstar-theme") || "system";
  const name = u?.id || (u ? "Local user" : "Signed out");
  $("avatar").textContent = (name[0] || "N").toUpperCase();
  const items = [el("li", { style: "padding:.5rem .75rem" }, el("b", {}, name), el("div", "small muted", u ? `Role: ${u.role}${u.auth ? "" : " (no access key required)"}` : "No workspace data loaded")), el("li", "sep"),
    ...["system", "light", "dark"].map(t => el("li", {}, el("button", { type: "button", "aria-pressed": String(theme === t), onclick: () => setTheme(t) }, el("span", {}, `${t[0].toUpperCase()}${t.slice(1)} theme${theme === t ? " (current)" : ""}`))))];
  if (api.hasKey()) items.push(el("li", "sep"), el("li", {}, el("button", { type: "button", onclick: () => { api.setKey(""); closePops(); refresh(); } }, el("span", {}, "Sign out"))));
  $("account-pop").replaceChildren(el("h2", {}, "Account"), el("ul", {}, items));
  if (keepOpen) $("account-pop").querySelector('[aria-pressed="true"]')?.focus();
}
$("account").addEventListener("click", () => togglePop("account", "account-pop"));
const savedTheme = localStorage.getItem("northstar-theme");
if (savedTheme && savedTheme !== "system") document.documentElement.dataset.theme = savedTheme;

// ---- search palette ----
function searchIndex() {
  const out = visible().map(p => ({ label: p.label, kind: "Page", href: "#/" + p.key }));
  out.push({ label: "Test an agent", kind: "Action", href: "#/inspector" }, { label: "Rewrite a listing", kind: "Action", href: "#/doctor" }, { label: "Hire agents for a job", kind: "Action", href: "#/broker" },
    { label: "Evaluation history", kind: "Page", href: "#/inspector/history" }, { label: "Scoring method", kind: "Page", href: "#/inspector/method" }, { label: "Receipts", kind: "Page", href: "#/broker/receipts" }, { label: "Executions", kind: "Page", href: "#/broker/executions" });
  for (const a of agents()) out.push({ label: a.name, kind: a.card ? `Agent, scored ${Math.round(a.card.total)}` : "Agent, not tested", href: "#/agents/" + a.address, extra: `${a.address} ${a.creator || ""} ${a.capability || a.card?.claim || ""}` });
  for (const j of store.data?.jobs || []) out.push({ label: j.need.slice(0, 80), kind: `Job, ${when(j.created_at)}`, href: j.execution_id ? "#/broker/job/" + j.execution_id : "#/broker/receipts", extra: (j.hires || []).map(h => h.name).join(" ") });
  return out;
}
function openSearch() {
  if (document.querySelector("dialog.palette")) return;
  const index = searchIndex();
  const input = el("input", { type: "search", placeholder: "Search agents, jobs and pages", "aria-label": "Search", role: "combobox", "aria-expanded": "true", "aria-controls": "palette-results", autocomplete: "off" });
  const list = el("ul", { class: "results", id: "palette-results", role: "listbox", "aria-label": "Results" });
  const dlg = el("dialog", { class: "palette", "aria-label": "Search" }, input, list);
  let hits = [], at = 0;
  const go = h => { dlg.close(); location.hash = h.href; };
  function draw() {
    const q = input.value.trim().toLowerCase();
    hits = (q ? index.filter(i => (i.label + " " + (i.extra || "")).toLowerCase().includes(q)) : index.filter(i => i.kind === "Page" || i.kind === "Action")).slice(0, 12);
    at = Math.min(at, Math.max(0, hits.length - 1));
    list.replaceChildren(...(hits.length ? hits.map((h, i) => el("li", { role: "option", id: "hit-" + i, "aria-selected": String(i === at), onclick: () => go(h) }, el("span", "wrap", h.label), el("small", {}, h.kind)))
      : [el("li", { role: "option", "aria-disabled": "true", "aria-selected": "false" }, el("span", "muted", `Nothing matches "${input.value}".`))]));
    input.setAttribute("aria-activedescendant", hits.length ? "hit-" + at : "");
    list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }
  input.addEventListener("input", () => { at = 0; draw(); });
  input.addEventListener("keydown", e => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); at = (at + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % Math.max(1, hits.length); draw(); }
    else if (e.key === "Enter" && hits[at]) { e.preventDefault(); go(hits[at]); }
  });
  dlg.addEventListener("close", () => { dlg.remove(); });
  dlg.addEventListener("click", e => { if (e.target === dlg) dlg.close(); });
  document.body.append(dlg); draw(); dlg.showModal();
}
$("search").addEventListener("click", openSearch);
if (/Mac|iPhone|iPad/.test(navigator.platform)) $("search-key").textContent = "⌘K";
document.addEventListener("keydown", e => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openSearch(); }
  if (e.key === "Escape") { if (shell.classList.contains("nav-open")) { setNavOpen(false); $("menu").focus(); } const open = ["bell", "account"].find(b => $(b).getAttribute("aria-expanded") === "true"); if (open) { closePops(); $(open).focus(); } }
});

// The skip link must not go through the hash router, which would treat "#main" as a page.
document.querySelector(".skip").addEventListener("click", e => { e.preventDefault(); main.focus(); });

// ---- start: draw, then poll only while the tab is visible ----
subscribe(render);
addEventListener("hashchange", render);
render();
refresh().then(restoreRuns);
setInterval(() => { if (!document.hidden) refresh(); }, 8000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
