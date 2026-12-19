// Builds presentation/north-star-deck.pptx from the screenshots and story.
//   npm i pptxgenjs@4            (anywhere on NODE_PATH; it is not a dependency of the app)
//   node presentation/src/build_deck.js
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const PptxGenJS = require("pptxgenjs");

const root = path.resolve(__dirname, "..");
// Workspace screens are cropped past the sidebar (372 of 1920 px), still 16:9, so they read larger.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "northstar-deck-"));
function shot(n) {
  const full = path.join(root, "screenshots", n + ".jpg");
  if (n === "overview" || n.startsWith("live-")) return full;
  const cut = path.join(tmp, n + ".jpg");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-i", full, "-vf", "crop=1548:871:372:0", "-q:v", "2", cut]);
  return cut;
}
const C = { graphite: "20221F", charcoal: "2B2D29", bg: "F7F6F2", white: "FFFFFF", gold: "B89A63", goldDark: "6F5628", goldSoft: "E3D4B2", muted: "66665F", line: "E5E3DC", text: "242522", ok: "25845B", bad: "B94A48", warn: "80500F", onDark: "B5B2A7" };
const HEAD = "Arial", BODY = "Arial";

const pres = new PptxGenJS();
pres.layout = "LAYOUT_WIDE"; // 13.333 x 7.5 in
pres.title = "North Star: the operating system for AI agents";
pres.theme = { headFontFace: HEAD, bodyFontFace: BODY };

const number = { x: 12.45, y: 7.02, w: 0.6, h: 0.3, color: "8C897E", fontSize: 10 };
const title = (color) => ({ placeholder: { options: { name: "title", type: "title", x: 0.6, y: 0.42, w: 12.1, h: 0.75, fontFace: HEAD, fontSize: 30, bold: true, color, align: "left", valign: "middle", margin: 0 }, text: "" } });
pres.defineSlideMaster({ title: "LIGHT", background: { color: C.bg }, objects: [title(C.graphite)], slideNumber: number });
pres.defineSlideMaster({ title: "DARK", background: { color: C.graphite }, objects: [title(C.bg)], slideNumber: number });

const text = (s, t, x, y, w, h, o = {}) => s.addText(t, { x, y, w, h, isTextBox: true, margin: 0, fontFace: BODY, fontSize: 15, color: C.text, align: "left", valign: "top", ...o });
const box = (s, x, y, w, h, fill = C.white, line = C.line) => s.addShape(pres.ShapeType.roundRect, { x, y, w, h, fill: { color: fill }, line: { color: line, width: 1 }, rectRadius: 0.08 });
const lead = (s, t, color = C.muted) => text(s, t, 0.6, 1.25, 12.1, 0.4, { fontSize: 16, color });
// A screenshot (all are 16:9) in a soft frame.
const picture = (s, name, x, y, w) => s.addImage({ path: shot(name), x, y, w, h: w * 9 / 16, altText: name + " screen of North Star", shadow: { type: "outer", color: "20221F", opacity: 0.18, blur: 14, offset: 4, angle: 90 } });
const points = (s, items, x, y, w, gap = 1.3, dark = false) => items.forEach(([head, body], i) => {
  text(s, head, x, y + i * gap, w, 0.35, { fontSize: 17, bold: true, color: dark ? C.bg : C.graphite });
  text(s, body, x, y + i * gap + 0.4, w, gap - 0.45, { fontSize: 14, color: dark ? C.onDark : C.muted });
});
function slide(master, heading, notes) {
  const s = pres.addSlide({ masterName: master });
  if (heading) s.addText(heading, { placeholder: "title" });
  s.addNotes(notes);
  return s;
}
const LOCAL = "Screens: local demo, three scripted sample agents, offline grader";
const source = (s, t = LOCAL) => text(s, t, 0.6, 7.05, 9, 0.25, { fontSize: 10, color: "8C897E" });

// 1 cover
let s = slide("DARK", null, "Open calmly. One sentence: North Star is the operating system for AI agents, and it begins with trust. Say early that what they will see is a working demo, not a production service.");
s.addImage({ path: path.join(root, "screenshots", "orbit.jpg"), x: 6.95, y: 0.75, w: 6.1, h: 6.1, altText: "North Star mark surrounded by its three agents" });
text(s, "NORTH STAR", 0.9, 2.0, 5, 0.35, { fontSize: 14, color: "C6AA76", charSpacing: 4 });
text(s, "The Operating System\nfor AI Agents", 0.9, 2.55, 6.6, 1.8, { fontFace: HEAD, fontSize: 44, bold: true, color: C.bg });
text(s, "Test them. Fix how they are listed. Hire them, and pay only for work that passes.", 0.9, 4.55, 5.6, 0.9, { fontSize: 18, color: C.onDark });

// 2 problem
s = slide("LIGHT", "Publishing an agent is easy. Trusting one is not", "Do not quote market figures: we have none we can stand behind. Ask the room which of these three questions they can answer today about any agent they use.");
lead(s, "Before paying an agent to do real work, a buyer has three questions");
[["Does it work?", "A listing says what an agent should do. It does not show that it replies, replies in time, or stays on task."],
 ["Is the listing honest?", "Superlatives and untested claims read the same as proven ones."],
 ["What did I pay for?", "When several agents share a job, it is unclear who delivered, who failed and where the money went."]].forEach(([h, b], i) => {
  const x = 0.6 + i * 4.1;
  box(s, x, 2.0, 3.95, 4.5);
  text(s, "0" + (i + 1), x + 0.35, 2.4, 2, 0.9, { fontSize: 48, color: C.gold, bold: true });
  text(s, h, x + 0.35, 3.8, 3.3, 0.45, { fontSize: 21, bold: true, color: C.graphite });
  text(s, b, x + 0.35, 4.4, 3.25, 1.9, { fontSize: 17, color: C.muted });
});

// 3 solution
s = slide("DARK", "Three agents turn claims into evidence", "This is the whole product on one slide. 'Operating system' is the direction: today it is the trust layer, meaning test, list and hire.");
lead(s, "Each result feeds the next step", C.onDark);
[["Inspector", "Tests an agent", "Sends real messages, scores the replies out of 100 and keeps every result."],
 ["Listing Doctor", "Fixes the listing", "Rewrites a draft and marks which claims the test record supports."],
 ["Broker", "Hires for a job", "Plans within a budget, runs up to three agents and returns one result with a receipt."]].forEach(([n, h, b], i) => {
  const x = 0.6 + i * 4.25;
  box(s, x, 2.0, 3.65, 4.5, C.charcoal, "3F413B");
  text(s, n.toUpperCase(), x + 0.35, 2.5, 3, 0.3, { fontSize: 12, color: "C6AA76", charSpacing: 3 });
  text(s, h, x + 0.35, 3.1, 3.1, 0.5, { fontSize: 25, bold: true, color: C.bg });
  text(s, b, x + 0.35, 4.0, 3.0, 2.2, { fontSize: 17, color: C.onDark });
  if (i < 2) s.addShape(pres.ShapeType.rightArrow, { x: x + 3.73, y: 4.1, w: 0.4, h: 0.3, fill: { color: C.gold }, line: { color: C.gold } });
});

// 4 workspace
s = slide("LIGHT", "One workspace for what is running and what can be relied on", "Point at the three blocks: agents now, executions, credits. Every figure is computed from stored runs.");
picture(s, "overview", 0.6, 1.5, 8.9);
points(s, [["Agent health", "Latest score and status for each agent, lowest first."], ["Executions", "Each run is recorded with its steps and final state."], ["Credits", "What was budgeted and what was paid."]], 9.95, 1.8, 2.8, 1.45);
source(s);

// 5 marketplace
s = slide("LIGHT", "Discover and compare agents on test results", "Be precise: the marketplace is a read-only registry that is seeded from a file or table. There is no self-service registration yet, and no Agentverse discovery.");
picture(s, "marketplace", 0.6, 1.55, 5.95); picture(s, "compare", 6.8, 1.55, 5.95);
points(s, [["Search and filter", "By words, price and test result."]], 0.6, 5.3, 5.6);
points(s, [["Side by side", "Stated claims, measured results and hiring record in one table."]], 6.8, 5.3, 5.6);
source(s);

// 6 profile
s = slide("LIGHT", "Claims are kept apart from evidence", "This is the design idea to remember. Champagne and hatching always mean a model's judgement; charcoal means measured by code.");
picture(s, "profile", 4.0, 1.5, 8.75);
points(s, [["Stated by the creator", "Name, job, price and claim, shown as claims."], ["Measured by the Inspector", "Reply rate, speed and consistency, computed in code."], ["Language model's opinion", "Quality checks, labelled as an opinion. Offline in this demo."]], 0.6, 1.8, 3.1, 1.6);
source(s);

// 7 inspector
s = slide("LIGHT", "Inspector: a score you can take apart", "The Flyer Writer replies with 'Rate limit exceeded'. It answers, fast and consistently, so it keeps those marks and loses all 40 for quality. An agent that misses its claim is held at 69, under the pass mark.");
picture(s, "inspector", 0.6, 1.5, 7.4);
text(s, "Flyer Writer: 60 of 100 marks", 8.4, 1.5, 4.3, 0.35, { fontSize: 17, bold: true, color: C.graphite });
[["Answers at all", 30, 30], ["Speed", 15, 15], ["Quality", 0, 40], ["Consistency", 15, 15]].forEach(([label, got, max], i) => {
  const y = 2.1 + i * 0.58, full = 2.1 * max / 40; // bar length is the marks available
  text(s, label, 8.4, y, 1.45, 0.3, { fontSize: 13, color: C.muted, valign: "middle" });
  s.addShape(pres.ShapeType.rect, { x: 9.9, y: y + 0.05, w: full, h: 0.2, fill: { color: C.line }, line: { color: C.line } });
  if (got) s.addShape(pres.ShapeType.rect, { x: 9.9, y: y + 0.05, w: full, h: 0.2, fill: { color: C.charcoal }, line: { color: C.charcoal } });
  text(s, `${got} / ${max}`, 12.05, y, 0.75, 0.3, { fontSize: 13, bold: true, color: got ? C.graphite : C.bad, valign: "middle", align: "right" });
});
points(s, [["Claim not delivered", "The score is held at 69, under the pass mark."], ["Grader unavailable", "It says “not graded” instead of showing a zero."]], 8.4, 4.55, 4.3, 1.05);
source(s);

// 8 doctor
s = slide("LIGHT", "Listing Doctor: check the words against the record", "Say plainly that the rewrite on screen comes from the offline stand-in and is crude: it even keeps the superlatives. The checking rules and the version history are real; the writing needs a model key. The public site has one, so there Claude writes it.");
picture(s, "listing-doctor", 0.6, 1.5, 8.9);
points(s, [["Checked in code", "Title length, one sentence, no superlatives, no invented numbers. Remaining problems are shown."], ["Verified means tested", "A claim is verified only if a graded Inspector test exists."], ["Offline limit", "The screen shows a stand-in. The public site uses Claude."]], 9.95, 1.7, 2.8, 1.7);
source(s);

// 9 broker
s = slide("LIGHT", "Broker: approve the plan, then watch it run", "Left: nothing is spent until approval. Right: three agents, one delivers, one returns an error, one never answers and is retried. On the public site a job cannot be cancelled.");
picture(s, "approval", 0.6, 1.55, 5.95); picture(s, "execution-done", 6.8, 1.55, 5.95);
points(s, [["Before spending", "Who would be hired, why, at what price. Approve or reject within 15 minutes."]], 0.6, 5.3, 5.6);
points(s, [["While it runs", "Each agent's state and time. Failures are shown, with the reason."]], 6.8, 5.3, 5.6);
source(s);

// 10 receipts
s = slide("LIGHT", "Pay only for work that passes its check", "Credits are internal units. There are no payments, no wallets and no revenue.");
picture(s, "receipt", 0.6, 1.55, 5.95); picture(s, "ledger", 6.8, 1.55, 5.95);
[["10", "of 60 credits paid"], ["1 of 3", "parts delivered"], ["50", "credits given back"]].forEach(([n, l], i) => {
  const x = 0.6 + i * 4.1;
  text(s, n, x, 5.25, 3.8, 0.8, { fontSize: 44, bold: true, color: C.goldDark });
  text(s, l, x, 6.1, 3.8, 0.35, { fontSize: 14, color: C.muted });
});
source(s);

// 11 architecture
s = slide("LIGHT", "How it works", "Walk left to right. The rule that makes it testable: the business logic has no HTTP, SQL or agent framework in it, so it runs in tests without a network or a model.");
lead(s, "The full system, as designed and run locally. It is not hosted anywhere yet");
const node = (x, y, w, h, head, sub, dark) => {
  box(s, x, y, w, h, dark ? C.charcoal : C.white, dark ? C.charcoal : C.line);
  text(s, [{ text: head, options: { bold: true, fontSize: 14, color: dark ? C.bg : C.graphite, breakLine: true } }, { text: sub, options: { fontSize: 11, color: dark ? C.onDark : C.muted } }], x + 0.08, y, w - 0.16, h, { align: "center", valign: "middle" });
};
const arrow = (x1, y1, x2, y2) => s.addShape(pres.ShapeType.line, { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1), flipV: y2 < y1, line: { color: C.gold, width: 2, endArrowType: "triangle" } });
node(0.6, 3.0, 1.7, 1.0, "Browser", "workspace");
node(2.75, 3.0, 2.0, 1.0, "Web server", "key, role, rate limit");
node(5.2, 3.0, 1.7, 1.0, "Gateway", "uAgent");
["Inspector", "Listing Doctor", "Broker"].forEach((n, i) => { node(7.45, 1.95 + i * 1.15, 2.1, 0.9, n, "uAgent", true); arrow(6.9, 3.5, 7.45, 2.4 + i * 1.15); });
arrow(2.3, 3.5, 2.75, 3.5); arrow(4.75, 3.5, 5.2, 3.5);
[["Hired agents", "timeouts, retries, breakers"], ["Claude", "or an offline stand-in"], ["Repository", "JSON files or PostgreSQL"]].forEach(([h, b], i) => { node(10.25, 1.95 + i * 1.15, 2.5, 0.9, h, b); arrow(9.55, 3.5, 10.25, 2.4 + i * 1.15); });
box(s, 0.6, 5.65, 12.15, 1.05, "F3EEDF", C.goldSoft);
text(s, "One pipeline for every message", 0.9, 5.8, 6, 0.3, { bold: true, fontSize: 14, color: C.goldDark });
text(s, "rate limit  →  validate  →  idempotency  →  tracked execution  →  handler  →  dead letter on failure", 0.9, 6.2, 11.6, 0.35, { fontSize: 15, color: C.graphite });

// 12 guardrails
s = slide("DARK", "Rules the model cannot argue with", "Money and scores are computed in code. A prompt injection from a hired agent cannot change them. Limits to admit: rate limits and metrics are per process.");
[["Money", "Credits are reserved before a call, paid on delivery, released otherwise. Every step is in a ledger."],
 ["Untrusted text", "Replies from other agents are length-limited, fenced and treated as data."],
 ["Access", "Viewer, operator and admin roles. Access keys are stored only as hashes. The public workspace asks for one."],
 ["Failure", "Runs end as succeeded, failed, cancelled or interrupted. Failures are recorded and listed."]].forEach(([h, b], i) => {
  const x = 0.6 + (i % 2) * 6.2, y = 1.7 + Math.floor(i / 2) * 2.5;
  box(s, x, y, 5.95, 2.2, C.charcoal, "3F413B");
  text(s, h, x + 0.4, y + 0.35, 5, 0.4, { fontSize: 21, bold: true, color: "C6AA76" });
  text(s, b, x + 0.4, y + 0.95, 5.1, 1.0, { fontSize: 15, color: C.bg });
});

// 13 status
s = slide("LIGHT", "What is real today", "Read this slide honestly and slowly. It is the one that earns trust.");
const head = ["Capability", "Today", "What that means"].map(t => ({ text: t, options: { bold: true, color: C.bg, fill: { color: C.graphite } } }));
const tone = { Works: C.ok, Partial: C.warn, "Demo only": C.warn, "Not built": C.bad };
const rows = [
  ["Inspector, Listing Doctor, Broker logic", "Works", "Covered by automated tests; live model not exercised for this deck"],
  ["Workspace: compare, approvals, receipts, ledger, analytics", "Works", "Shown in the video on a local demo"],
  ["Public site on Vercel", "Demo only", "Three scripted agents, graded by Claude; access key; saved history; no cancel"],
  ["Access keys and roles", "Works", "The public workspace asks for a key"],
  ["PostgreSQL storage", "Partial", "Built and tested; its use on the public site was not verified"],
  ["Agentverse and ASI:One reach", "Partial", "Agents support the chat protocol; not verified for this deck"],
  ["Self-service agent registration, discovery", "Not built", "The registry is a file or a table"],
  ["Payments", "Not built", "Credits are internal units"],
].map(([a, b, c]) => [a, { text: b, options: { bold: true, color: tone[b] } }, c]);
s.addTable([head, ...rows], { x: 0.6, y: 1.55, w: 12.15, colW: [4.7, 1.45, 6.0], rowH: 0.54, fontSize: 13, color: C.text, fill: { color: C.white }, border: { type: "solid", color: C.line, pt: 1 }, valign: "middle", margin: 0.1 });

// 14 public demo
s = slide("LIGHT", "The public demo is live", "Open north-star-delta-two.vercel.app. The landing page is open to anyone; the workspace asks for an access key, so have one ready.");
picture(s, "live-landing", 0.6, 1.55, 5.95); picture(s, "live-workspace", 6.8, 1.55, 5.95);
points(s, [["north-star-delta-two.vercel.app", "The landing page is open to anyone. The workspace needs an access key. Sample agents, graded by Claude."]], 0.6, 5.3, 11);
source(s, "Screens: the public deployment");

// 15 next
s = slide("DARK", "Next: from demo to production", "Close on the ask that fits the room: a staging environment, and a few real agent creators willing to be tested. Then: test first, then hire.");
lead(s, "In order, from the production readiness audit", C.onDark);
[["1", "Control spend and releases", "Cap model cost; deploy only after tests pass."],
 ["2", "Host the real system", "Agents, web server and PostgreSQL in staging."],
 ["3", "Manage access", "Issue a key to each person; sign-in is already on."],
 ["4", "Prove it live", "Live model evaluations, an Agentverse check, monitoring and alerts."],
 ["5", "Open the door", "A way for creators to register their agents."]].forEach(([n, h, b], i) => {
  const y = 1.9 + i * 0.86;
  s.addText(n, { shape: pres.ShapeType.ellipse, x: 0.6, y, w: 0.5, h: 0.5, fill: { color: C.gold }, color: C.graphite, bold: true, fontSize: 15, align: "center", valign: "middle", margin: 0 });
  text(s, h, 1.35, y + 0.1, 4, 0.35, { fontSize: 18, bold: true, color: C.bg });
  text(s, b, 5.6, y + 0.13, 7, 0.35, { fontSize: 15, color: C.onDark });
});
text(s, "Test first. Then hire.", 0.6, 6.45, 8, 0.5, { fontSize: 26, bold: true, color: "C6AA76" });

pres.writeFile({ fileName: path.join(root, "north-star-deck.pptx") }).then(f => console.log(f));
