// Code blocks: light highlighting built as DOM nodes, tabs for languages, copy with feedback.
import { el, toast } from "./core.js";

const WORDS = /^(import|from|const|let|await|async|return|for|while|if|else|not|in|as|def|with|print|new|function|true|false|null|True|False|None)$/;
/** Strings, comments, numbers, keywords. Enough to read by; not a parser. */
export function highlight(text, lang = "") {
  const comment = lang === "python" || lang === "bash" ? "(?:^|(?<=\\s))#.*$" : "(?:^|(?<=\\s))//.*$";
  const rx = new RegExp(`(${comment})|("(?:[^"\\\\\\n]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*'|\`[^\`]*\`)|\\b(\\d+(?:\\.\\d+)?)\\b|([A-Za-z_]+)|(\\s-{1,2}[A-Za-z-]+)`, "gm");
  const out = el("code"); let at = 0;
  for (const m of text.matchAll(rx)) {
    const cls = m[1] ? "tok-c" : m[2] ? "tok-s" : m[3] ? "tok-n" : m[4] && lang !== "bash" && lang !== "text" && WORDS.test(m[4]) ? "tok-k" : m[5] && lang === "bash" ? "tok-p" : "";
    if (!cls || lang === "text") continue;
    out.append(text.slice(at, m.index), el("span", cls, m[0])); at = m.index + m[0].length;
  }
  out.append(text.slice(at));
  return out;
}
let serial = 0;
/** samples: [{ label, lang, text }]. More than one gets tabs. */
export function codeBlock(samples, { title = "", wrap = false } = {}) {
  const id = "code-" + ++serial; let current = samples[0];
  const pre = el("pre", { tabIndex: 0, class: wrap ? "soft" : "" });
  const copy = el("button", { class: "copy", type: "button" }, "Copy");
  copy.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(current.text); copy.textContent = "Copied"; setTimeout(() => { copy.textContent = "Copy"; }, 1600); if (document.getElementById("toasts")) toast("Copied"); }
    catch { copy.textContent = "Select the text to copy"; }
  });
  const tabs = samples.length > 1 ? el("div", { class: "code-tabs", role: "tablist", "aria-label": title || "Language" }, samples.map(s => el("button", { type: "button", role: "tab", id: `${id}-${s.lang}`, "aria-controls": id, onclick: () => pick(s) }, s.label))) : el("span", {}, title || samples[0].label);
  if (samples.length > 1) { pre.setAttribute("role", "tabpanel"); tabs.addEventListener("keydown", e => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!step) return;
    e.preventDefault(); const next = samples[(samples.indexOf(current) + step + samples.length) % samples.length]; pick(next); tabs.children[samples.indexOf(next)].focus();
  }); } else { pre.setAttribute("role", "region"); pre.setAttribute("aria-label", title || samples[0].label); }
  pre.id = id;
  function pick(s) {
    current = s; copy.textContent = "Copy"; pre.replaceChildren(highlight(s.text, s.lang));
    if (samples.length > 1) { [...tabs.children].forEach((b, i) => { b.setAttribute("aria-selected", samples[i] === s); b.tabIndex = samples[i] === s ? 0 : -1; }); pre.setAttribute("aria-labelledby", `${id}-${s.lang}`); }
  }
  pick(current);
  return el("div", "code", el("div", "code-head", tabs, copy), pre);
}
