// The public page. Everything it shows is either read from this server or a labelled recording,
// drawn with the same components as the workspace.
import { $, el, agentCard, agents, store } from "./core.js";
import { codeBlock } from "./code.js";
import { startJob, JOB_RESPONSE } from "./examples.js";
import { jobFlow, partsOf, timeline } from "./job.js";
import { SAMPLE_RUN, SAMPLE_REGISTRY, SAMPLE_SCORECARDS } from "./sample-run.js";

const calm = matchMedia("(prefers-reduced-motion: reduce)");

// ---- menu on small screens ----
const menu = $("nav-toggle"), links = $("nav-links");
const setMenu = open => { links.classList.toggle("open", open); menu.setAttribute("aria-expanded", open); menu.textContent = open ? "Close" : "Menu"; };
menu.addEventListener("click", () => setMenu(menu.getAttribute("aria-expanded") !== "true"));
links.addEventListener("click", e => { if (e.target.closest("a")) setMenu(false); });
document.addEventListener("keydown", e => { if (e.key === "Escape" && menu.getAttribute("aria-expanded") === "true") { setMenu(false); menu.focus(); } });

// ---- the three views in the hero ----
const tabs = [...$("proof").querySelectorAll('[role="tab"]')];
const pick = tab => tabs.forEach(t => { const on = t === tab; t.setAttribute("aria-selected", on); t.tabIndex = on ? 0 : -1; $(t.getAttribute("aria-controls")).hidden = !on; });
tabs.forEach((t, i) => {
  t.addEventListener("click", () => pick(t));
  t.addEventListener("keydown", e => { const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (step) { e.preventDefault(); const next = tabs[(i + step + tabs.length) % tabs.length]; pick(next); next.focus(); } });
});

// ---- marketplace: the live registry when this server lets a visitor read it ----
function drawMarket(note) {
  const best = agents().filter(a => a.listed).sort((a, b) => (b.card?.total ?? -1) - (a.card?.total ?? -1)).slice(0, 3);
  $("market-cards").replaceChildren(...best.map(a => agentCard(a, { href: "/app#/agents/" + encodeURIComponent(a.address) })));
  $("market-source").textContent = note;
}
store.data = { registry: SAMPLE_REGISTRY, scorecards: SAMPLE_SCORECARDS, names: {}, jobs: [] };
drawMarket("Sample agents with recorded results, graded by an offline stand-in.");
fetch("/api/data", { cache: "no-store" }).then(r => (r.ok ? r.json() : r.text().then(() => null))).then(d => {
  // A demo server that has just started has tested nothing yet: the recording says more, and says it is one.
  if (!d?.registry?.length || (d.mode === "demo" && !Object.keys(d.scorecards).length)) return;
  store.data = { ...d, jobs: [] };
  drawMarket(d.mode === "live" ? "Read from this workspace just now." : "Read from the demo workspace just now. These are sample agents, graded by an offline stand-in.");
}).catch(() => { /* the recorded sample stays, and says what it is */ });

// ---- the run: recorded steps, played through the Broker's own graph ----
const { events } = SAMPLE_RUN, budget = SAMPLE_RUN.job.budget, planAt = events.findIndex(e => e.kind === "planned");
function frame(count) {
  const seen = events.slice(0, count), over = count === events.length;
  const view = { ...SAMPLE_RUN, events: seen, job: over ? SAMPLE_RUN.job : null, execution: { ...SAMPLE_RUN.execution, state: over ? "succeeded" : "running" } };
  const parts = partsOf(view);
  $("run-graph").replaceChildren(jobFlow(view, parts, { link: false }));
  $("run-steps").replaceChildren(timeline(seen, 6));
  const price = list => list.reduce((n, p) => n + p.price, 0);
  const paid = price(parts.filter(p => p.tone === "ok")), back = price(parts.filter(p => p.tone === "bad")), held = count > planAt ? price(parts) - paid - back : 0;
  const seg = (cls, n) => { const i = el("i", cls); i.style.flexGrow = n; return n ? i : null; };
  const cell = (n, label) => el("div", {}, el("dt", {}, label), el("dd", {}, String(n)));
  $("run-credits").replaceChildren(el("div", { class: "meter", role: "img", "aria-label": `Of ${budget} credits: ${paid} paid, ${held} set aside, ${back} given back` }, [seg("paid", paid), seg("held", held), seg("back", back), seg("", budget - paid - held - back)].filter(Boolean)),
    el("dl", "tally", cell(paid, "paid"), cell(held, "set aside"), cell(back, "given back")));
}
let playing = 0;
async function play() {
  const mine = ++playing;
  for (let n = 3; n <= events.length; n++) {
    if (mine !== playing) return;
    frame(n);
    const gap = new Date(events[n]?.at) - new Date(events[n - 1].at);
    await new Promise(r => setTimeout(r, gap > 1000 ? 1600 : 420));
  }
}
$("replay").hidden = false;
$("replay").addEventListener("click", play);
frame(events.length);

const onceSeen = (node, share, fn) => new IntersectionObserver((es, io) => { if (es.some(e => e.isIntersecting)) { io.disconnect(); fn(); } }, { threshold: share }).observe(node);
if (!calm.matches) {
  onceSeen($("run-graph"), .5, play);
  const path = document.querySelector(".path"); path.classList.add("wait");
  onceSeen(path, .4, () => path.classList.replace("wait", "seen"));
}

// ---- code ----
$("dev-code").append(codeBlock(startJob(location.origin), { title: "Start a job and wait for it" }), codeBlock([JOB_RESPONSE], { title: "What comes back, shortened" }));
