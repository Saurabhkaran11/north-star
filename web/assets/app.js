// The shell: navigation, routing, search, notifications, account menu, sign-in, polling.
import { $, el, icon, store, subscribe, refresh, restoreRuns, api, can, agents, when, ago, badge, toast, field, validate, skeleton, errorState, need, modal, tip } from "./core.js";
import { overview, marketplace, agentList, profile, compare } from "./pages-agents.js";
import { inspector, doctor } from "./pages-tools.js";
import { broker } from "./pages-broker.js";
import { analytics, admin } from "./pages-admin.js";
import { developers } from "./pages-developers.js";

const PAGES = [
  { key: "overview", group: "Workspace", hot: "o", label: "Overview", view: overview, d: "M4 13h6V4H4zM14 20h6v-9h-6zM4 20h6v-3H4zM14 7h6V4h-6z" },
  { key: "marketplace", group: "Workspace", hot: "m", label: "Marketplace", view: marketplace, d: "M4 9l1.5-5h13L20 9M4 9v11h16V9M4 9h16M9 20v-6h6v6" },
  { key: "agents", group: "Workspace", hot: "a", label: "Agents", view: agentList, sub: profile, d: "M12 12a4 4 0 100-8 4 4 0 000 8zM4.5 20a7.5 7.5 0 0115 0" },
  { key: "inspector", group: "Intelligence", hot: "i", label: "Inspector", view: inspector, d: "M10.5 17a6.5 6.5 0 100-13 6.5 6.5 0 000 13zM15.5 15.5L20 20M8 10.5l2 2 3.5-3.5" },
  { key: "doctor", group: "Intelligence", hot: "l", label: "Listing Doctor", view: doctor, d: "M6 3h9l4 4v14H6zM14 3v5h5M9.5 14.5h6M12.5 11.5v6" },
  { key: "broker", group: "Intelligence", hot: "b", label: "Broker", view: broker, d: "M6 8a2 2 0 100-4 2 2 0 000 4zM18 8a2 2 0 100-4 2 2 0 000 4zM12 20a2 2 0 100-4 2 2 0 000 4zM6 8c0 5 6 3 6 8M18 8c0 5-6 3-6 8" },
  { key: "analytics", group: "Insights", hot: "n", label: "Analytics", view: analytics, d: "M4 20V4M4 20h16M8 16v-4M12 16V8M16 16v-6" },
  { key: "developers", group: "Developers", hot: "d", label: "Developer Portal", view: developers, d: "M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14" },
  { key: "admin", group: "Administration", hot: "x", label: "Administration", view: admin, needs: "audit:read", d: "M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6zM9 12l2 2 4-4" },
];
const HIDDEN = { compare: { label: "Compare agents", view: compare, parent: "agents" } };
const visible = () => PAGES.filter(p => !p.needs || can(p.needs));
const main = $("main"), shell = $("shell");
let lastRoute = "", dirty = false;
/** Preferences stay in this browser. With storage blocked they last until the page closes. */
const memory = {}, pref = {
  get(k) { try { return localStorage.getItem("northstar-" + k) ?? memory[k] ?? ""; } catch { return memory[k] ?? ""; } },
  set(k, v) { memory[k] = String(v); try { localStorage.setItem("northstar-" + k, v); } catch { /* blocked */ } },
};

function route() {
  const [path, qs] = (location.hash.replace(/^#\/?/, "") || "overview").split("?");
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  return { parts, query: new URLSearchParams(qs || ""), key: parts[0] };
}

// ---- navigation ----
function drawNav() {
  const { key } = route(), current = HIDDEN[key]?.parent || key, small = shell.classList.contains("collapsed") && !narrow.matches;
  const counts = { agents: agents().length, marketplace: agents().filter(a => a.listed).length }, pages = visible();
  const focused = $("nav").contains(document.activeElement) ? document.activeElement.getAttribute("href") : null;
  $("nav").replaceChildren(...[...new Set(pages.map(p => p.group))].map((name, i) => el("div", {}, el("div", { class: "group", id: "nav-g" + i }, name),
    el("ul", { "aria-labelledby": "nav-g" + i }, pages.filter(p => p.group === name).map(p => {
      const a = el("a", { href: "#/" + p.key, "aria-current": p.key === current ? "page" : null, "aria-label": small ? p.label : null }, icon(p.d), el("span", "label", p.label), counts[p.key] ? el("span", "count", String(counts[p.key])) : null);
      return el("li", {}, small ? tip(a, p.label, "right") : a);
    })))));
  if (focused) $("nav").querySelector(`[href="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
}
const narrow = matchMedia("(max-width: 52rem)");
/** On a small screen the sidebar is a drawer: the page behind it cannot be reached until it closes. */
function setNavOpen(open, refocus = true) {
  shell.classList.toggle("nav-open", open);
  $("menu").setAttribute("aria-expanded", open);
  shell.querySelector(".main").inert = open;
  if (open) $("nav").querySelector('[aria-current="page"], a')?.focus(); else if (refocus) $("menu").focus();
}
$("menu").addEventListener("click", () => setNavOpen(true));
$("side-close").addEventListener("click", () => setNavOpen(false));
shell.addEventListener("click", e => { if (e.target === shell && shell.classList.contains("nav-open")) setNavOpen(false); });
narrow.addEventListener("change", () => { if (shell.classList.contains("nav-open")) setNavOpen(false, false); drawNav(); });
function setCollapsed(on) {
  shell.classList.toggle("collapsed", on);
  $("collapse").setAttribute("aria-expanded", !on);
  $("collapse").setAttribute("aria-label", on ? "Expand navigation" : "Collapse navigation");
  if (on) tip($("collapse"), "Expand navigation", "right"); else delete $("collapse").dataset.tip;
  pref.set("collapsed", on ? "1" : "");
  drawNav();
}
$("collapse").addEventListener("click", () => setCollapsed(!shell.classList.contains("collapsed")));
setCollapsed(!!pref.get("collapsed"));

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
/** New data must not disturb someone typing, so it waits. `asked` is a redraw the reader's own action needs. */
function render(asked = false) {
  const r = route(), sig = location.hash;
  const moved = sig !== lastRoute;
  if (!moved && !asked) {
    const a = document.activeElement;
    if (a && main.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && !/^(radio|checkbox)$/.test(a.type)) { dirty = true; return; }
  }
  dirty = false;
  drawNav(); drawMode(); drawBell(); drawTheme(); drawHelp(); drawAccount();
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
  try { out = view({ parts: r.parts, query: r.query, rerender: () => render(true) }); }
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
  if (moved) { const first = !lastRoute; lastRoute = sig; if (shell.classList.contains("nav-open")) setNavOpen(false, false); scrollTo(0, 0); if (!first) main.querySelector("h1").focus({ preventScroll: true }); }
  else { scrollTo(0, y); focus?.()?.focus({ preventScroll: true }); }
}
/** New data redraws the page. This finds the control that had focus in the new drawing, by id
 *  or by its name and place among controls of the same name, so a keyboard user keeps their spot. */
const nameOf = n => n.getAttribute("aria-label") || n.getAttribute("href") || n.textContent;
function focusKey() {
  const a = document.activeElement;
  if (!a || a === main || !main.contains(a)) return null;
  if (a.id && !a.id.startsWith("f-")) return () => document.getElementById(a.id);
  if (a.name && a.type === "radio") return () => main.querySelector(`input[name="${CSS.escape(a.name)}"][value="${CSS.escape(a.value)}"]`);
  const same = () => [...main.querySelectorAll(a.tagName)].filter(n => nameOf(n) === nameOf(a)), at = same().indexOf(a);
  return () => same()[at];
}
main.addEventListener("focusout", () => { if (dirty) setTimeout(() => { if (dirty) render(); }, 0); });

// ---- top bar ----
/** Always on screen, so sample results are never mistaken for real ones on any page. */
function drawMode() {
  const d = store.data, live = d?.mode === "live", have = $("mode").firstElementChild;
  if (have && d && have.dataset.mode === d.mode) return;
  $("mode").replaceChildren(d ? el("button", { class: "modechip", type: "button", "data-mode": d.mode, "aria-haspopup": "dialog", onclick: aboutMode }, live ? badge("Live agents", "pass") : badge("Demo data", "warn")) : "");
}
function aboutMode() {
  const live = store.data?.mode === "live";
  modal(live ? "Live agents" : "Demo data", el("div", "stack", live
    ? el("p", {}, "This workspace sends real messages to real agents. Their replies, scores and receipts are stored as they happened.")
    : [el("p", {}, "The agents here are samples that run on the server. They are not marketplace agents, and credits are only counted, never charged."),
      el("p", {}, "The tests, hires and receipts are real runs of North Star's own code, so timings and steps are measured. Quality is graded by a simple offline rule that stands in for the language model.")],
  store.data && !store.data.background ? el("p", "muted", "This copy keeps its records only while the server stays awake. They can disappear between visits.") : null));
}
const POPS = ["theme", "help", "bell", "account"];
const isOpen = name => !$(name + "-pop").hidden;
function closePops(except) { for (const n of POPS) if (n !== except) { $(n + "-pop").hidden = true; $(n).setAttribute("aria-expanded", "false"); } }
for (const name of POPS) {
  const pop = $(name + "-pop"), items = () => [...pop.querySelectorAll("a, button")].filter(n => n.offsetParent);
  $(name).addEventListener("click", () => {
    const open = pop.hidden; closePops(name);
    pop.hidden = !open; $(name).setAttribute("aria-expanded", open);
    if (name === "bell") { pref.set("seen", Date.now()); $("bell").querySelector(".dot")?.remove(); $("bell").setAttribute("aria-label", "Notifications"); if (!open) drawBell(); }
    if (open) items()[0]?.focus({ preventScroll: true });
  });
  pop.addEventListener("keydown", e => {
    const all = items(), i = all.indexOf(document.activeElement), to = { ArrowDown: (i + 1) % all.length, ArrowUp: (i - 1 + all.length) % all.length, Home: 0, End: all.length - 1 }[e.key];
    if (to != null && all.length) { e.preventDefault(); all[to].focus(); }
  });
  pop.parentElement.addEventListener("focusout", e => { if (e.relatedTarget && !pop.parentElement.contains(e.relatedTarget)) closePops(); });
}
document.addEventListener("click", e => { if (!e.target.closest(".pop-anchor")) closePops(); });

/** Things worth attention, taken from stored data: nothing here is invented. */
function notices() {
  const d = store.data, out = [];
  if (!d) return out;
  for (const x of need("/api/executions", 30000)?.value?.executions || []) {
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
const seenAt = () => Number(pref.get("seen") || 0);
function drawBell() {
  if (isOpen("bell")) return; // never swap a list out from under the reader
  const list = notices(), unread = list.filter(n => new Date(n.at).getTime() > seenAt()).length;
  const bell = $("bell");
  bell.querySelector(".dot")?.remove();
  bell.setAttribute("aria-label", unread ? `Notifications, ${unread} new` : "Notifications");
  if (unread) bell.append(el("span", { class: "dot", "aria-hidden": "true" }, String(unread)));
  $("bell-pop").replaceChildren(el("h2", {}, "Notifications"), list.length
    ? el("ul", {}, list.map(n => el("li", {}, el("a", { href: n.href, onclick: () => closePops() }, el("b", {}, n.title), el("span", "small wrap", n.text), el("small", {}, ago(n.at))))))
    : el("p", "muted small", "Nothing needs attention. Failed executions, flagged agents and plans awaiting approval show up here."));
}
const THEMES = [["system", "Match the system"], ["light", "Light"], ["dark", "Dark"]];
const themeNow = () => pref.get("theme") || "system";
function setTheme(t) {
  if (t === "system") delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  pref.set("theme", t);
  for (const b of document.querySelectorAll("[data-theme-choice]")) b.setAttribute("aria-checked", String(b.dataset.themeChoice === t));
}
const themeItems = cls => THEMES.map(([t, label]) => el("li", { class: cls || null, role: "none" }, el("button", { type: "button", role: "menuitemradio", "data-theme-choice": t, "aria-checked": String(themeNow() === t), onclick: () => setTheme(t) }, el("span", {}, label))));
function drawTheme() { if (!isOpen("theme")) $("theme-pop").replaceChildren(el("h2", {}, "Theme"), el("ul", { role: "menu", "aria-label": "Theme" }, themeItems())); }

const helpItems = cls => [["Documentation", "#/developers"], ["How scores work", "#/inspector/method"], ["About North Star", "/"]].map(([label, href]) => el("li", cls || "", el("a", { href, onclick: () => closePops() }, label)));
function drawHelp() {
  if (isOpen("help")) return;
  $("help-pop").replaceChildren(el("h2", {}, "Help"), el("ul", {}, helpItems(), el("li", {}, el("button", { type: "button", onclick: () => { closePops(); shortcuts(); } }, el("span", "keys", "Keyboard shortcuts", el("kbd", {}, "?"))))));
}
function drawAccount() {
  if (isOpen("account")) return;
  const u = store.data?.user, name = u?.id || (u ? "Local user" : "Signed out");
  $("avatar").textContent = (name[0] || "N").toUpperCase();
  const signOut = api.hasKey() ? [el("li", {}, el("button", { type: "button", onclick: () => { api.setKey(""); closePops(); refresh(); } }, "Sign out"))] : [];
  $("account-pop").replaceChildren(el("h2", {}, "Account"), el("div", "who", el("b", {}, name), el("div", "small muted", u ? `Role: ${u.role}` : "No workspace data loaded"), u && !u.auth ? el("div", "small muted", "No access key is required here.") : null),
    el("ul", { role: "menu", "aria-label": "Account" }, [...themeItems("narrow-only"), ...helpItems("narrow-only"), ...signOut].map(li => { li.setAttribute("role", "none"); const b = li.firstChild; if (!b.getAttribute("role")) b.setAttribute("role", "menuitem"); return li; })));
  if (!signOut.length) $("account-pop").querySelector("ul").classList.add("narrow-only");
}

// ---- shortcuts ----
const mac = /Mac|iPhone|iPad/.test(navigator.platform), singleKeys = () => pref.get("keys") !== "off";
function shortcuts() {
  const rows = [["Search and commands", [mac ? "⌘" : "Ctrl", "K"]], ["Search", ["/"]], ["Show this list", ["?"]], ["Collapse or expand navigation", ["["]], ...visible().map(p => [`Go to ${p.label}`, ["g", p.hot]])];
  const box = el("input", { type: "checkbox", checked: singleKeys(), onchange: e => pref.set("keys", e.target.checked ? "on" : "off") });
  modal("Keyboard shortcuts", el("div", "stack", el("label", "check", box, el("span", {}, "Use shortcuts made of plain letters and symbols")),
    el("dl", "keys-list", rows.map(([what, keys]) => el("div", {}, el("dt", {}, what), el("dd", {}, keys.flatMap((k, i) => [i && keys[0] === "g" ? "then" : null, el("kbd", {}, k)])))))));
}

// ---- search palette ----
function searchIndex() {
  const out = [["Test an agent", "#/inspector"], ["Rewrite a listing", "#/doctor"], ["Hire agents for a job", "#/broker"]].map(([label, href]) => ({ group: "Actions", label, href }));
  for (const [t, label] of THEMES) out.push({ group: "Actions", label: `Theme: ${label.toLowerCase()}`, kind: themeNow() === t ? "Current" : "", run: () => setTheme(t), extra: "appearance mode" });
  out.push({ group: "Actions", label: "Keyboard shortcuts", run: shortcuts, extra: "help keys" });
  for (const p of visible()) out.push({ group: "Pages", label: p.label, kind: p.group, href: "#/" + p.key });
  for (const [label, kind, href] of [["Evaluation history", "Inspector", "#/inspector/history"], ["Scoring method", "Inspector", "#/inspector/method"], ["Receipts", "Broker", "#/broker/receipts"], ["Executions", "Broker", "#/broker/executions"]]) out.push({ group: "Pages", label, kind, href });
  for (const a of agents()) out.push({ group: "Agents", label: a.name, kind: a.card ? `Scored ${Math.round(a.card.total)}` : "Not tested", href: "#/agents/" + a.address, extra: `${a.address} ${a.creator || ""} ${a.capability || a.card?.claim || ""}` });
  for (const j of [...(store.data?.jobs || [])].reverse()) out.push({ group: "Jobs", label: j.need.slice(0, 80), kind: when(j.created_at), href: j.execution_id ? "#/broker/job/" + j.execution_id : "#/broker/receipts", extra: (j.hires || []).map(h => h.name).join(" ") });
  return out;
}
function openSearch() {
  if (document.querySelector("dialog[open]")) return;
  closePops();
  const index = searchIndex();
  const input = el("input", { type: "search", placeholder: "Search agents, jobs, pages and actions", "aria-label": "Search", role: "combobox", "aria-expanded": "true", "aria-controls": "palette-results", autocomplete: "off", spellcheck: false });
  const list = el("div", { class: "results", id: "palette-results", role: "listbox", "aria-label": "Results" }), said = el("span", { class: "sr", role: "status" });
  const dlg = el("dialog", { class: "palette", "aria-label": "Search" }, input, list, said, el("div", { class: "palette-foot", "aria-hidden": "true" }, el("span", {}, el("kbd", {}, "↑"), " ", el("kbd", {}, "↓"), " to move"), el("span", {}, el("kbd", {}, "↵"), " to open"), el("span", {}, el("kbd", {}, "esc"), " to close")));
  let hits = [], at = 0;
  const go = h => { dlg.close(); if (h.run) h.run(); else location.hash = h.href; };
  const rank = (i, q) => { const l = i.label.toLowerCase(); return l.startsWith(q) ? 0 : l.includes(" " + q) ? 1 : l.includes(q) ? 2 : 3; };
  function draw() {
    const q = input.value.trim().toLowerCase(), words = q.split(/\s+/);
    const found = q ? index.filter(i => { const hay = `${i.label} ${i.kind || ""} ${i.extra || ""}`.toLowerCase(); return words.every(w => hay.includes(w)); }).sort((a, b) => rank(a, q) - rank(b, q)) : index.filter(i => i.group === "Pages" || i.group === "Actions");
    const order = q ? [...new Set(found.map(i => i.group))] : ["Pages", "Actions"];
    const groups = order.map(g => [g, found.filter(i => i.group === g).slice(0, q ? 6 : 20)]);
    hits = groups.flatMap(([, items]) => items);
    at = Math.min(at, Math.max(0, hits.length - 1));
    list.replaceChildren(...(hits.length ? groups.map(([g, items]) => el("div", { role: "group", "aria-label": g }, el("div", { class: "group", "aria-hidden": "true" }, g), items.map(h => { const i = hits.indexOf(h); return el("div", { role: "option", id: "hit-" + i, "aria-selected": String(i === at), onclick: () => go(h) }, el("span", "wrap", h.label), el("small", {}, h.kind || "")); })))
      : [el("div", { role: "option", "aria-disabled": "true", "aria-selected": "false" }, el("span", "muted", `Nothing matches "${input.value}".`))]));
    said.textContent = q ? `${hits.length} results` : "";
    if (hits.length) input.setAttribute("aria-activedescendant", "hit-" + at); else input.removeAttribute("aria-activedescendant");
    list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }
  input.addEventListener("input", () => { at = 0; draw(); });
  input.addEventListener("keydown", e => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); at = (at + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % Math.max(1, hits.length); draw(); }
    else if (e.key === "Enter" && hits[at]) { e.preventDefault(); go(hits[at]); }
  });
  dlg.addEventListener("close", () => dlg.remove());
  dlg.addEventListener("click", e => { if (e.target === dlg) dlg.close(); });
  document.body.append(dlg); draw(); dlg.showModal();
}
$("search").addEventListener("click", openSearch);
$("search-key").textContent = mac ? "⌘K" : "Ctrl K";

let afterG = 0;
document.addEventListener("keydown", e => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openSearch(); return; }
  if (e.key === "Escape") {
    if (shell.classList.contains("nav-open")) setNavOpen(false);
    const open = POPS.find(isOpen); if (open) { closePops(); $(open).focus(); }
    return;
  }
  if (e.metaKey || e.ctrlKey || e.altKey || !singleKeys() || document.querySelector("dialog[open]") || e.target.closest?.("input, textarea, select, [contenteditable]")) return;
  if (Date.now() - afterG < 1500) { afterG = 0; const p = visible().find(x => x.hot === e.key); if (p) { e.preventDefault(); location.hash = "#/" + p.key; return; } }
  if (e.key === "g") afterG = Date.now();
  else if (e.key === "/") { e.preventDefault(); openSearch(); }
  else if (e.key === "?") shortcuts();
  else if (e.key === "[" && !narrow.matches) setCollapsed(!shell.classList.contains("collapsed"));
});

// The skip link must not go through the hash router, which would treat "#main" as a page.
document.querySelector(".skip").addEventListener("click", e => { e.preventDefault(); main.focus(); });

// ---- start: draw, then poll only while the tab is visible ----
subscribe(() => render());
addEventListener("hashchange", () => render());
render();
refresh().then(restoreRuns);
setInterval(() => { if (!document.hidden) refresh(); }, 8000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
