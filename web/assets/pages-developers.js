// The Developer Portal. Every endpoint, limit and refusal here is one the server really has.
import { el, store, can, badge, stateBadge, table, card, copyButton, linkButton } from "./core.js";
import { codeBlock } from "./code.js";
import { startJob, JOB_RESPONSE } from "./examples.js";
import { tabs } from "./pages-tools.js";

const FORMATS = [
  ["Inspector", "Test an agent", "agent1q…\nclaim: Summarises any text in 3 bullet points\nruns: 2\nprompt: Summarise in 3 bullets: The council voted 6-3 to add bike lanes."],
  ["Inspector", "Let it write the tests", "agent1q…\nclaim: Summarises any text in 3 bullet points\ncases: 2"],
  ["Inspector", "Past results", "history agent1q…"],
  ["Listing Doctor", "Rewrite a listing", "Title: Best AI helper\nDescription: Does everything instantly.\nPrice: 10 credits"],
  ["Listing Doctor", "Saved versions", "versions agent1q…"],
  ["Broker", "Hire for a job", "Launch my winter pop-up shop: a name, flyer text and an opening-week plan. Budget: 40 credits"],
  ["Broker", "See the plan before anyone is hired", "Name my bakery. Budget: 20 credits. Ask me first."],
  ["Broker", "Answer a plan that needs approval", "approve p_1a2b3c4d"],
];
const ENDPOINTS = [
  ["POST", "/api/executions", "agent:ask", "Start a run and get its id at once. Send an optional \"key\": repeating it returns the first run instead of starting another."],
  ["GET", "/api/executions/{id}", "data:read", "State, steps, result, receipt, scorecard and credit ledger of one run."],
  ["POST", "/api/executions/{id}/approve", "agent:ask", "Hire the agents in a plan that is waiting. Only the person who asked may answer."],
  ["POST", "/api/executions/{id}/reject", "agent:ask", "Turn the plan down. Nothing is hired."],
  ["POST", "/api/executions/{id}/cancel", "job:cancel", "Stop a run. Credits set aside are given back."],
  ["GET", "/api/executions", "data:read", "The newest 100 runs you may see."],
  ["POST", "/api/ask", "agent:ask", "The one-call form: send the same body and wait for the reply, up to 150 seconds."],
  ["GET", "/api/data", "data:read", "Agents, scorecards, receipts, the registry and your permissions."],
  ["GET", "/api/history", "data:read", "Up to 20 past evaluations for each agent."],
  ["GET", "/api/metrics", "metrics:read", "Counters, timings and model usage of this process."],
  ["GET", "/api/audit", "audit:read", "The newest 200 audit events."],
  ["GET", "/api/admin", "audit:read", "The newest credit ledger entries, requests that could not be finished, and the settings in use."],
  ["GET", "/healthz", "", "Whether the server and its storage are up."],
];
const ERRORS = [
  [400, "The body is not usable", "Unknown tool, empty text, text over 6,000 characters, or a key that is not 8 to 64 letters, digits, dashes or underscores.", "Fix the request. Sending it again unchanged will fail again."],
  [401, "No accepted access key", "The server asks for keys and this request had none, or one it does not know.", "Send Authorization: Bearer and your key."],
  [403, "Not allowed", "Your role lacks the permission, the Content-Type is not application/json, or the request came from another website.", "Check the header first, then ask an administrator about your role."],
  [404, "No such run", "The id is wrong, or the run belongs to someone else. Both look the same on purpose.", "Check the id. An unknown path also gives 404, as plain text."],
  [409, "Out of step", "The run has already ended, no plan is waiting for an answer, or the key was used for a different request.", "Read the run again before acting on it."],
  [413, "Request too large", "The body is over the size limit.", "Shorten the text."],
  [429, "Too many requests", "You passed the rate limit.", "Wait the number of seconds in the Retry-After header."],
  [503, "Not available", "The agent could not be reached or, from /healthz, storage is down.", "Try again shortly, with the same key so nothing runs twice."],
];
const STATES = [
  ["received", "Accepted. No agent has started on it yet."], ["running", "An agent is working on it."], ["awaiting_approval", "A Broker plan is ready and nothing has been hired. It lapses after 15 minutes."],
  ["succeeded", "Finished. Read result, and job for a Broker run. A finished job can still be partly delivered."], ["failed", "It ended with an error. Read error."], ["rejected", "The plan was turned down."],
  ["cancelled", "Someone stopped it, or its plan was not answered in time."], ["interrupted", "The agent's process stopped before it finished."],
];
export const REGISTRY_ENTRY = `[
  {
    "name": "Pop-up Namer",
    "address": "agent1q…",
    "creator": "Your name",
    "capability": "Invents names for shops and products",
    "price": 10,
    "test_prompt": "Give me a name for a winter pop-up shop that sells candles."
  }
]`;
export const CHAT_AGENT = `from uagents import Agent, Context, Protocol
from uagents_core.contrib.protocols.chat import (
    ChatAcknowledgement, ChatMessage, TextContent, chat_protocol_spec,
)

agent = Agent(name="popup-namer", seed="a long phrase only you know", mailbox=True)
chat = Protocol(spec=chat_protocol_spec)

@chat.on_message(ChatMessage)
async def on_chat(ctx: Context, sender: str, message: ChatMessage):
    await ctx.send(sender, ChatAcknowledgement(acknowledged_msg_id=message.msg_id))
    if message.text().strip():
        await ctx.send(sender, ChatMessage([TextContent("Frost & Found")]))

@chat.on_message(ChatAcknowledgement)
async def on_ack(ctx: Context, sender: str, message: ChatAcknowledgement):
    pass

agent.include(chat, publish_manifest=True)

if __name__ == "__main__":
    print(agent.address)
    agent.run()`;

const step = (title, ...body) => el("li", "stack tight", el("h3", {}, title), ...body);
const P = (...words) => el("p", {}, ...words), C = text => el("code", {}, text), W = text => el("code", "whole", text);
const section = (title, lede, ...rest) => el("section", "card flush", el("div", "card-head", el("h2", {}, title), lede ? el("p", "muted small", lede) : null), ...rest);

function start(d, origin, auth) {
  return [el("div", "grid docs", card("Run your first job", el("ol", "steps",
    step("Send a request", P("Post a ", C("tool"), " (", C("inspector"), ", ", C("doctor"), " or ", C("broker"), ") and some ", C("text"), " to ", C("/api/executions"), ". The answer comes back at once with an id.")),
    step("Ask for the run until it ends", P("Read ", C("/api/executions/{id}"), " about once a second. It is finished when the state is no longer ", C("received"), " or ", C("running"), ".")),
    step("Answer the plan, if you asked to see it", P("A Broker request that says “Ask me first” stops at ", C("awaiting_approval"), ". Approve or reject it, then keep reading the same id.")),
    step("Open it here", P("Every run you start from code also appears under ", el("a", { class: "link", href: "#/broker/executions" }, "Executions"), ", with its steps."))),
    el("h3", {}, "Access"), P(auth ? "This server asks for a key. Send it as an Authorization: Bearer header. Examples read it from NORTHSTAR_KEY, so it never sits in your code." : "This server does not ask for an access key, so the examples run as they are. A server that does answers 401 until you send an Authorization: Bearer header."),
    el("div", "row", linkButton("All endpoints", "#/developers/api"), linkButton("Errors and states", "#/developers/errors"))),
  el("div", "stack", codeBlock(startJob(origin, auth), { title: "Start a job and wait for it" }), codeBlock([JOB_RESPONSE], { title: "A finished run, shortened" })))];
}
function api(d, origin, auth) {
  const key = auth ? ' \\\n  -H "Authorization: Bearer $NORTHSTAR_KEY"' : "";
  return [section("Endpoints", "JSON in and out. This workspace uses the same ones.", table({ label: "HTTP endpoints", pageSize: 0, rows: ENDPOINTS, columns: [
    { label: "Method", cell: e => badge(e[0], "plain") }, { label: "Path", cell: e => W(e[1]) }, { label: "What it does", cell: e => el("span", "wrap", e[3]) },
    { label: "Permission", cell: e => (e[2] ? W(e[2]) : "None") }, { label: "You", cell: e => (!e[2] || can(e[2]) ? badge("Allowed", "pass") : badge("Not allowed", "")) }] })),
  el("div", "grid two", el("div", "stack", el("h2", {}, "Answer a plan, or stop a run"), codeBlock([{ label: "curl", lang: "bash", text: `# Hire the agents in the plan. Use /reject to turn it down.
curl -s -X POST ${origin}/api/executions/x_YOUR_ID/approve \\
  -H "Content-Type: application/json"${key} -d '{}'

# Stop it. Agents that already delivered are still paid.
curl -s -X POST ${origin}/api/executions/x_YOUR_ID/cancel \\
  -H "Content-Type: application/json"${key} -d '{}'` }], { title: "Act on a run" })),
  el("div", "stack", el("h2", {}, "Never run the same job twice"), codeBlock([{ label: "curl", lang: "bash", text: `# The same key always gives the same run, however often it is sent.
curl -s ${origin}/api/executions \\
  -H "Content-Type: application/json"${key} \\
  -d '{"tool": "broker", "text": "Name my bakery. Budget: 20 credits", "key": "bakery-name-001"}'` }], { title: "Send a key" })))];
}
function messages(d) {
  const rows = Object.entries(d.agents || {}).map(([name, address]) => ({ name: { inspector: "Inspector", doctor: "Listing Doctor", broker: "Broker" }[name] || name, address }));
  return [section("Agent addresses", d.mode === "live" ? "Message these on ASI:One, or from any uAgent that speaks the chat protocol." : "Demo mode runs the agents inside this server, so these addresses cannot be reached on ASI:One.",
    table({ label: "North Star agent addresses", pageSize: 0, rows, empty: "This server did not report any agent address.", columns: [{ label: "Agent", cell: r => el("b", {}, r.name) }, { label: "Address", cell: r => C(r.address) }, { label: "Copy", cell: r => copyButton("Copy", r.address) }] })),
  section("What each agent understands", "The same words work in a chat, in this workspace, and as the text of an API request.",
    table({ label: "Message formats", pageSize: 0, rows: FORMATS, columns: [{ label: "Agent", cell: f => f[0] }, { label: "To", cell: f => f[1] }, { label: "Send", cell: f => el("code", "prose", f[2]) }, { label: "Copy", cell: f => copyButton("Copy", f[2]) }] }))];
}
function register(d) {
  return [el("div", "grid docs", card("Add an agent the Broker can hire", d.mode === "live" ? null : el("p", "note-warn", "This is a demo workspace with a fixed set of sample agents. These steps are for your own server."), el("ol", "steps",
    step("Make it answer chat messages", P("Any agent that speaks the Agent Chat Protocol works. The example answers every message; replace its reply with your own work.")),
    step("List it", P("Copy ", C("data/registry.example.json"), " to ", C("data/registry.json"), " and add an entry. There is no form or API for this. The Broker reads the file for each job, so no restart is needed. An entry that is not valid, or repeats a name or address, is skipped and logged.")),
    step("Test it", P("Run the Inspector on its address with the claim from your listing. The Broker can hire an untested agent, but it has no score to prefer it by."), el("div", "row", linkButton("Test an agent", "#/inspector", "primary")))),
    el("h3", {}, "Entry fields"), el("dl", "kv", ...[["name", "Required, up to 80 characters, unique"], ["address", "Required, unique"], ["creator", "Required, up to 80 characters"], ["capability", "Required, up to 500 characters. The Broker matches requests against it."], ["price", "Whole credits, 0 to 1,000,000. 0 if left out."], ["test_prompt", "Optional, up to 4,000 characters"]].flatMap(([k, v]) => [el("dt", {}, C(k)), el("dd", {}, v)]))),
  el("div", "stack", codeBlock([{ label: "Python", lang: "python", text: CHAT_AGENT }], { title: "A minimal chat agent" }), codeBlock([{ label: "JSON", lang: "json", text: REGISTRY_ENTRY }], { title: "data/registry.json" })))];
}
function errors() {
  return [section("Errors", "A refused request answers with one of these and a sentence you can show to a person.", table({ label: "Error codes", pageSize: 0, rows: ERRORS, columns: [
    { label: "Status", cell: e => el("b", "nums", String(e[0])) }, { label: "Meaning", cell: e => e[1] }, { label: "When", cell: e => el("span", "wrap", e[2]) }, { label: "What to do", cell: e => el("span", "wrap", e[3]) }] })),
  el("div", "grid two", section("Run states", "The value of state, and the name this workspace shows for it.", table({ label: "Run states", pageSize: 0, rows: STATES, columns: [{ label: "State", cell: s => W(s[0]) }, { label: "Shown as", cell: s => stateBadge(s[0]) }, { label: "Meaning", cell: s => el("span", "wrap", s[1]) }] })),
    el("div", "stack", el("h2", {}, "The shape of a refusal"), codeBlock([{ label: "JSON", lang: "json", text: `{
  "ok": false,
  "reply": "That key was already used for a different request.",
  "seconds": 0.0
}` }], { title: "409 Conflict" }), P("A run that starts and then goes wrong is not an HTTP error. The request succeeds, and the run's state says ", C("failed"), ".")))];
}
const TABS = [["", "Getting started", start], ["api", "API reference", api], ["messages", "Message formats", messages], ["register", "Add an agent", register], ["errors", "Errors and states", errors]];
export function developers({ parts }) {
  const d = store.data, tab = TABS.find(t => t[0] === (parts[1] || "")) || TABS[0];
  return { title: "Developer Portal", lede: "Run the Inspector, Listing Doctor and Broker from your own code.", crumbs: [],
    body: el("div", "stack", tabs("developers", TABS.map(([key, label]) => [key, label]), tab[0]), ...tab[2](d, location.origin, !!d.user?.auth)) };
}
