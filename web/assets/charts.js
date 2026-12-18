// Charts. Each is drawn at the size it has on the page, answers the pointer and the arrow keys
// the same way, and has the same numbers in a table. Labels are only ever inserted as text.
import { el, svg, num, plural, table, when } from "./core.js";

const text = (x, y, value, attrs = {}) => Object.assign(svg("text", { x, y, ...attrs }), { textContent: value });
/** Clean steps from 0 to at least `top`. */
export function scale(top, steps = 4) {
  if (!(top > 0)) return [0, 1];
  const raw = top / steps, size = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map(m => m * size).find(s => s >= raw);
  return Array.from({ length: Math.ceil(top / step - 1e-9) + 1 }, (_, i) => +(i * step).toPrecision(6));
}
/** marks(width) -> { nodes, hits }. A hit is { x, w, y?, title, lines: [[value, label, colour class]], href?, node? }. */
function frame({ label, height = 200, marks, legend, rows, columns }) {
  const art = svg("svg", { height, "aria-hidden": "true" }), tip = el("div", { class: "chart-tip", hidden: true });
  const box = el("div", { class: "chart", tabIndex: 0, role: "img", "aria-label": `${label}. Use the arrow keys to read it, or open the table below.` }, art, tip), live = el("span", { class: "sr", role: "status" });
  let hits = [], at = -1, width = 0;
  function show(i, speak) {
    at = i; const h = hits[i];
    hits.forEach((o, k) => o.node?.classList.toggle("dim", k !== i && !!h && !h.cursor));
    art.querySelector(".cursor")?.remove(); tip.hidden = !h;
    box.style.cursor = h?.href ? "pointer" : "";
    if (!h) return;
    tip.replaceChildren(el("p", {}, h.title), ...h.lines.map(([v, l, c]) => el("div", {}, c ? el("i", "fill-" + c) : null, el("b", {}, v), el("span", "muted", l))));
    if (h.cursor) art.prepend(svg("line", { class: "cursor", x1: h.x + h.w / 2, x2: h.x + h.w / 2, y1: 8, y2: height - 26 }));
    const c = h.x + h.w / 2; tip.style.top = Math.max(0, (h.y ?? 20) - 12) + "px";
    if (c > width / 2) { tip.style.right = width - c + 14 + "px"; tip.style.left = "auto"; } else { tip.style.left = c + 14 + "px"; tip.style.right = "auto"; }
    if (speak) live.textContent = `${h.title}: ${h.lines.map(([v, l]) => `${v} ${l}`).join(", ")}`;
  }
  const open = () => { const href = hits[at]?.href; if (href) location.hash = href; };
  const near = e => { const x = e.clientX - art.getBoundingClientRect().left; return hits.reduce((b, h, i) => (Math.abs(h.x + h.w / 2 - x) < Math.abs((hits[b]?.x ?? 1e9) + (hits[b]?.w ?? 0) / 2 - x) ? i : b), 0); };
  box.addEventListener("pointermove", e => { if (hits.length) show(near(e)); });
  box.addEventListener("pointerleave", () => show(-1));
  box.addEventListener("blur", () => show(-1));
  box.addEventListener("click", e => { if (hits.length) { if (e.pointerType !== "touch" || at === near(e)) { show(near(e)); open(); } else show(near(e)); } });
  box.addEventListener("keydown", e => {
    const to = { ArrowRight: at + 1, ArrowLeft: at < 0 ? hits.length - 1 : at - 1, Home: 0, End: hits.length - 1 }[e.key];
    if (to != null && hits.length) { e.preventDefault(); show(Math.max(0, Math.min(hits.length - 1, to)), true); }
    else if (e.key === "Enter") open(); else if (e.key === "Escape") show(-1);
  });
  new ResizeObserver(([entry]) => {
    const w = Math.round(entry.contentRect.width); if (!w || w === width) return;
    width = w; art.setAttribute("viewBox", `0 0 ${w} ${height}`);
    const drawn = marks(w, height); hits = drawn.hits; art.replaceChildren(...drawn.nodes.flat(9).filter(Boolean)); show(-1);
  }).observe(box);
  return el("figure", {}, box, live, legend?.length > 1 ? el("ul", "legend", legend.map(([c, n]) => el("li", {}, el("i", "fill-" + c), n))) : null,
    rows ? el("details", "as-table", el("summary", {}, "Show as a table"), table({ label, columns, rows, pageSize: 0 })) : null);
}
const none = words => el("p", "muted", words);
function grid(ticks, W, H, L, unit) {
  const y = v => 10 + (H - 36) * (1 - v / ticks.at(-1));
  return { y, nodes: ticks.map(t => [svg("line", { class: t ? "grid-line" : "axis", x1: L, x2: W, y1: y(t), y2: y(t) }), text(L - 8, y(t) + 4, tickText(t, ticks[1]) + (t === ticks.at(-1) ? unit : ""), { "text-anchor": "end" })]) };
}
/** As many decimals as the step needs, so no two ticks read the same. */
const tickText = (t, step) => num(t, t === 0 || step % 1 === 0 ? 0 : Math.min(4, Math.max(1, -Math.floor(Math.log10(step)) + (String(step).includes("25") ? 1 : 0))));
const gutter = (ticks, unit) => 14 + 7 * Math.max(...ticks.map(t => tickText(t, ticks[1]).length + (t === ticks.at(-1) ? unit.length : 0)));
/** Which labels fit along the bottom: never two on top of each other. */
const every = (n, W, each = 64) => Math.max(1, Math.ceil(n * each / W));

/** points: { x, y, title?, href?, note? }, oldest first. y may be null for a period with nothing in it. */
export function lineChart(points, { label, max = null, unit = "", what = "value", empty = "Nothing to plot in this period." } = {}) {
  const have = points.filter(p => p.y != null);
  if (!have.length) return none(empty);
  const ticks = scale(max ?? Math.max(...have.map(p => p.y)), 4), peak = Math.max(...have.map(p => p.y)), digits = max != null || peak >= 10 ? 0 : peak && peak < .1 ? 4 : 2;
  return frame({ label, columns: [{ label: "When", cell: p => p.title || p.x }, { label: what[0].toUpperCase() + what.slice(1), num: true, cell: p => num(p.y, digits) + unit }], rows: have,
    marks(W, H) {
      const L = gutter(ticks, unit), { y, nodes } = grid(ticks, W, H, L, unit), slot = (W - L) / points.length, X = i => L + slot * (i + .5);
      const dots = points.map((p, i) => ({ ...p, cx: X(i), i })).filter(p => p.y != null), path = dots.map((p, i) => `${i ? "L" : "M"}${p.cx} ${y(p.y)}`).join("");
      const skip = every(points.length, W - L), final = dots.at(-1);
      return { nodes: [nodes, dots.length > 1 ? [svg("path", { class: "area", d: `${path}L${final.cx} ${y(0)}L${dots[0].cx} ${y(0)}Z` }), svg("path", { class: "series", d: path })] : null,
        dots.length <= 40 ? dots.map(p => svg("circle", { class: "pt", cx: p.cx, cy: y(p.y), r: 4.5 })) : svg("circle", { class: "pt", cx: final.cx, cy: y(final.y), r: 4.5 }),
        text(final.cx, y(final.y) - 11, num(final.y, digits) + unit, { class: "value", "text-anchor": "middle" }),
        points.map((p, i) => (i % skip ? null : text(X(i), H - 6, p.x, { "text-anchor": "middle" })))],
        hits: dots.map(p => ({ x: p.cx - slot / 2, w: slot, y: y(p.y), cursor: true, title: p.title || p.x, href: p.href, lines: [[num(p.y, digits) + unit, p.note || what, "measured"]] })) };
    } });
}
const STATES = [["ok", "Completed"], ["bad", "Failed"], ["other", "Other"]];
/** Stacked columns: rows of { x, title?, ok, bad, other }. */
export function stackChart(rows, { label, names = STATES } = {}) {
  if (!rows.some(r => r.ok + r.bad + r.other)) return none("Nothing to plot in this period.");
  const shown = names.filter(([k]) => rows.some(r => r[k])), ticks = scale(Math.max(...rows.map(r => r.ok + r.bad + r.other))).filter(t => t % 1 === 0);
  return frame({ label, legend: names, rows: rows.filter(r => r.ok + r.bad + r.other), columns: [{ label: "When", cell: r => r.title || r.x }, ...names.map(([k, n]) => ({ label: n, num: true, cell: r => r[k] }))],
    marks(W, H) {
      const L = gutter(ticks, ""), { y, nodes } = grid(ticks, W, H, L, ""), slot = (W - L) / rows.length, bw = Math.max(2, Math.min(24, slot * .62)), skip = every(rows.length, W - L), hits = [];
      const bars = rows.map((r, i) => {
        let sum = 0; const x = L + slot * i + (slot - bw) / 2, top = shown.filter(([k]) => r[k]).at(-1)?.[0];
        const g = svg("g", {}, shown.filter(([k]) => r[k]).map(([k]) => { const y1 = y(sum), y2 = y(sum += r[k]), h = Math.max(1, y1 - y2 - (k === top ? 0 : 2)), q = k === top ? Math.min(4, h, bw / 2) : 0; return svg("path", { class: "fill-" + k, d: `M${x} ${y2 + h}V${y2 + (k === top ? 0 : 2) + q - (k === top ? 0 : 2)}q0 ${-q} ${q} ${-q}h${bw - 2 * q}q${q} 0 ${q} ${q}V${y2 + h}Z` }); }));
        if (sum) hits.push({ x: L + slot * i, w: slot, y: y(sum), node: g, href: r.href, title: r.title || r.x, lines: names.filter(([k]) => r[k]).map(([k, n]) => [String(r[k]), n.toLowerCase(), k]) });
        return [g, i % skip ? null : text(L + slot * (i + .5), H - 6, r.x, { "text-anchor": "middle" })];
      });
      return { nodes: [nodes, bars], hits };
    } });
}
/** One bar per run, oldest to newest: height is how long it took, colour is how it ended.
 *  runs: { title, seconds, tone: ok|bad|other, outcome, href } */
export function runChart(runs, { label, height = 168 } = {}) {
  if (!runs.length) return none("No runs in this period.");
  const ticks = scale(Math.max(...runs.map(r => r.seconds), .1), 3);
  return frame({ label, height, legend: STATES.filter(([k]) => k !== "other" || runs.some(r => r.tone === k)), rows: [...runs].reverse(), columns: [{ label: "Run", cell: r => r.title }, { label: "Ended", cell: r => r.outcome }, { label: "Took", num: true, cell: r => num(r.seconds, 1) + "s" }],
    marks(W, H) {
      const L = gutter(ticks, "s"), { y, nodes } = grid(ticks, W, H, L, "s"), slot = Math.min(28, (W - L) / runs.length), bw = Math.max(3, slot - 4), from = L, hits = [];
      const bars = runs.map((r, i) => { const x = from + slot * i + (slot - bw) / 2, h = Math.max(4, y(0) - y(r.seconds)), q = Math.min(4, bw / 2, h), top = y(0) - h; const node = svg("path", { class: "fill-" + r.tone, d: `M${x} ${y(0)}V${top + q}q0 ${-q} ${q} ${-q}h${bw - 2 * q}q${q} 0 ${q} ${q}V${y(0)}Z` }); hits.push({ x: from + slot * i, w: slot, y: top, node, href: r.href, title: r.title, lines: [[num(r.seconds, 1) + "s", r.outcome, r.tone]] }); return node; });
      return { nodes: [nodes, bars, runs.length > 4 ? [text(from, H - 6, "oldest"), text(from + slot * runs.length, H - 6, "newest", { "text-anchor": "end" })] : null], hits };
    } });
}
export function hbars(rows, { max, unit = "" } = {}) {
  const top = max ?? Math.max(1, ...rows.map(r => r.value));
  return el("div", "hbars", rows.map(r => { const f = el("i"); f.style.width = (100 * r.value / top) + "%"; if (!r.value) f.style.visibility = "hidden"; if (r.tone) f.className = "fill-" + r.tone; return el("div", "hbar", r.href ? el("a", { class: "title wrap", href: r.href }, r.label) : el("span", "wrap", r.label), el("span", { class: "bar", "aria-hidden": "true" }, f), el("span", {}, `${num(r.value, r.digits ?? 0)}${unit}`)); }));
}
/** Past scores on a fixed 0 to 100 scale, so a flat line means a steady score. */
export function sparkline(values) {
  if (!values.length) return el("span", "muted small", "No tests");
  const X = i => (values.length < 2 ? 82 : 4 + 78 * i / (values.length - 1)), Y = v => 4 + 16 * (1 - v / 100);
  return svg("svg", { class: "spark", viewBox: "0 0 88 24", role: "img", "aria-label": `${plural(values.length, "test")}: ${values.map(v => Math.round(v)).join(", ")}` }, svg("line", { x1: 2, x2: 86, y1: 22.5, y2: 22.5 }),
    values.length > 1 ? svg("path", { d: values.map((v, i) => `${i ? "L" : "M"}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`).join("") }) : null, svg("circle", { cx: X(values.length - 1), cy: Y(values.at(-1)), r: 2.75 }));
}

const MIN = 6e4, HOUR = 36e5, DAY = 864e5;
/** Group rows into periods that suit how much time they cover, with empty periods kept, so a
 *  new workspace shows its first hour and an old one shows its weeks. */
export function buckets(rows, key = "created_at") {
  if (!rows.length) return [];
  const times = rows.map(r => new Date(r[key]).getTime()), first = Math.min(...times), span = Date.now() - first;
  const step = span <= 2 * HOUR ? 10 * MIN : span <= 12 * HOUR ? HOUR : span <= 2.5 * DAY ? 3 * HOUR : span <= 45 * DAY ? DAY : 7 * DAY;
  const start = new Date(first); if (step >= DAY) start.setHours(0, 0, 0, 0); else if (step >= HOUR) start.setHours(step > HOUR ? Math.floor(start.getHours() / 3) * 3 : start.getHours(), 0, 0, 0); else start.setMinutes(Math.floor(start.getMinutes() / 10) * 10, 0, 0);
  const out = [];
  for (let t = start.getTime(); t <= Date.now();) {
    const next = new Date(t); if (step >= DAY) next.setDate(next.getDate() + step / DAY); else next.setTime(t + step);
    const d = new Date(t); out.push({ from: t, to: next.getTime(), items: [], x: step >= DAY ? d.toLocaleDateString([], { month: "short", day: "numeric" }) : d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }), title: step >= DAY ? d.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" }) : when(d) });
    t = next.getTime();
  }
  rows.forEach((r, i) => out.find(b => times[i] >= b.from && times[i] < b.to)?.items.push(r));
  return out;
}
