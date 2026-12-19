/** What northstar/webapi.py and the agents accept. Keep in step with those files. */
import type { ExecutionState, Permission } from "@/types/api";

export const ENDPOINTS: { method: "GET" | "POST"; path: string; needs: Permission | null; text: string }[] = [
  { method: "POST", path: "/api/executions", needs: "agent:ask", text: "Start work and get its id at once. An optional key makes a repeat return the first run." },
  { method: "GET", path: "/api/executions/{id}", needs: "data:read", text: "State, steps, result, receipt, scorecard and credit ledger of one run." },
  { method: "POST", path: "/api/executions/{id}/approve", needs: "agent:ask", text: "Hire the agents in a plan that is waiting." },
  { method: "POST", path: "/api/executions/{id}/reject", needs: "agent:ask", text: "Turn a waiting plan down." },
  { method: "POST", path: "/api/executions/{id}/cancel", needs: "job:cancel", text: "Stop a run. Credits set aside are given back." },
  { method: "GET", path: "/api/executions", needs: "data:read", text: "The latest 100 executions you may see." },
  { method: "POST", path: "/api/ask", needs: "agent:ask", text: "The one-call form: send the same body and wait up to 150 seconds for the reply." },
  { method: "GET", path: "/api/data", needs: "data:read", text: "Registry, latest scorecards, your receipts and your permissions." },
  { method: "GET", path: "/api/history", needs: "data:read", text: "Up to 20 past evaluations per agent." },
  { method: "GET", path: "/api/metrics", needs: "metrics:read", text: "Counters, timings and model usage for this process." },
  { method: "GET", path: "/api/audit", needs: "audit:read", text: "The latest 200 audit events." },
  { method: "GET", path: "/healthz", needs: null, text: "Whether the server and its storage are up." },
];

export const ERRORS: { status: string; when: string; fix: string }[] = [
  { status: "400", when: "The tool, text or key is missing or malformed.", fix: "Send a tool of inspector, doctor or broker, and up to 6,000 characters of text." },
  { status: "401", when: "No access key, or one that is not known.", fix: "Send Authorization: Bearer with your key." },
  { status: "403", when: "Your role lacks the permission, the Origin is not allowed, or Content-Type is not exactly application/json.", fix: "Check the permission column above. For a browser app, add its origin to NORTHSTAR_ALLOWED_ORIGINS." },
  { status: "404", when: "No such execution, or it belongs to someone else.", fix: "Check the id. The two cases look the same on purpose." },
  { status: "409", when: "The run already ended, no plan is waiting, or the key was used for a different request.", fix: "Read the execution again to see where it stands." },
  { status: "413", when: "The request body is too large.", fix: "Shorten the text." },
  { status: "429", when: "Too many requests from you.", fix: "Wait for the number of seconds in the Retry-After header." },
  { status: "503", when: "The agent could not be reached, or storage is down.", fix: "Try again shortly, and check /healthz." },
];

export const MESSAGES: { agent: string; purpose: string; text: string }[] = [
  { agent: "Inspector", purpose: "Test an agent", text: "agent1q…\nclaim: Summarises any text in 3 bullet points\nruns: 2\nprompt: Summarise in 3 bullets: The council voted 6-3 to add bike lanes." },
  { agent: "Inspector", purpose: "Let it write the tests", text: "agent1q…\nclaim: Summarises any text in 3 bullet points\ncases: 2" },
  { agent: "Inspector", purpose: "Past results", text: "history agent1q…" },
  { agent: "Listing Doctor", purpose: "Rewrite a listing", text: "Title: Best AI helper\nDescription: Does everything instantly.\nPrice: 10 credits" },
  { agent: "Listing Doctor", purpose: "Saved versions", text: "versions agent1q…" },
  { agent: "Broker", purpose: "Hire for a job", text: "Name my bakery and write its opening flyer. Budget: 40 credits" },
  { agent: "Broker", purpose: "See the plan before paying", text: "Name my bakery. Budget: 20 credits. Ask me first." },
];

export function examples(base: string, auth: boolean) {
  const body = `{"tool": "broker", "text": "Name my bakery. Budget: 20 credits"}`;
  return {
    curl: `curl -s ${base}/api/executions \\\n  -H 'Content-Type: application/json' \\\n${auth ? `  -H "Authorization: Bearer $NORTHSTAR_KEY" \\\n` : ""}  -d '${body}'\n\n# Then follow it with the id you were given:\ncurl -s ${base}/api/executions/EXECUTION_ID${auth ? ` -H "Authorization: Bearer $NORTHSTAR_KEY"` : ""}`,
    python: `import json, os, time, urllib.request

BASE = "${base}"

def call(path, body=None):
    headers = {"Content-Type": "application/json"}
${auth ? `    headers["Authorization"] = "Bearer " + os.environ["NORTHSTAR_KEY"]\n` : ""}    data = json.dumps(body).encode() if body is not None else None
    request = urllib.request.Request(BASE + path, data=data, headers=headers)
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.load(response)

view = call("/api/executions", {"tool": "broker", "text": "Name my bakery. Budget: 20 credits"})
while view["execution"]["state"] in ("received", "running"):
    time.sleep(1)
    view = call("/api/executions/" + view["execution"]["id"])
print(view["execution"]["state"], view["execution"]["result"])`,
    javascript: `// Run this on a server (Node 18 or later). Browsers on other origins are refused.
const BASE = "${base}";
const headers = { "Content-Type": "application/json"${auth ? ', Authorization: `Bearer ${process.env.NORTHSTAR_KEY}`' : ""} };

async function call(path, body) {
  const response = await fetch(BASE + path, body ? { method: "POST", headers, body: JSON.stringify(body) } : { headers });
  const answer = await response.json();
  if (!response.ok) throw new Error(\`\${response.status}: \${answer.reply}\`);
  return answer;
}

let view = await call("/api/executions", { tool: "broker", text: "Name my bakery. Budget: 20 credits" });
while (["received", "running"].includes(view.execution.state)) {
  await new Promise((resolve) => setTimeout(resolve, 1000));
  view = await call(\`/api/executions/\${view.execution.id}\`);
}
console.log(view.execution.state, view.execution.result);`,
  };
}

export const RESPONSE = `{
  "execution": {
    "id": "x_07e85442f2154c75",
    "correlation_id": "c_77c9251b6539497b",
    "agent": "northstar-broker",
    "state": "succeeded",
    "input": "I need a shop name … Budget: 40 credits.",
    "result": "**Shop Namer**\\nA shop name for your winter pop-up: Frost & Found. …",
    "error": "",
    "created_at": "2026-12-18T23:31:44.801035+00:00",
    "updated_at": "2026-12-18T23:31:44.825792+00:00"
  },
  "events": [{ "kind": "agent_checked", "at": "…", "data": { "agent": "Shop Namer", "delivered": true } }],
  "ledger": [{ "kind": "commit", "agent_address": "agent1q…", "amount": 10, "at": "…" }],
  "job": { "need": "…", "budget": 40, "spent": 10, "status": "partial", "hires": ["…"], "answer": "…" },
  "scorecard": null,
  "approval": null
}`;
export const ERROR_RESPONSE = `HTTP 429
Retry-After: 3

{ "ok": false, "reply": "Too many requests. Wait a little and try again.", "seconds": 0.0 }`;

export const RUN_STATES: [ExecutionState, string][] = [
  ["received", "Accepted. No agent has started on it yet."],
  ["running", "An agent is working on it."],
  ["awaiting_approval", "A Broker plan is ready and nothing has been hired. It lapses after 15 minutes."],
  ["succeeded", "Finished. Read result, and job for a Broker run. A finished job can still be partly delivered."],
  ["failed", "It ended with an error. Read error."],
  ["rejected", "The plan was turned down."],
  ["cancelled", "Someone stopped it, or its plan was not answered in time."],
  ["interrupted", "The agent's process stopped before it finished."],
];

/** What northstar/repo.py checks for each entry in data/registry.json. */
export const REGISTRY_FIELDS: [string, string][] = [
  ["name", "Required, up to 80 characters, unique"],
  ["address", "Required, up to 120 characters, unique"],
  ["creator", "Required key, up to 80 characters"],
  ["capability", "Required key, up to 500 characters. The Broker matches requests against it."],
  ["price", "Whole credits, 0 to 1,000,000. 0 if left out."],
  ["test_prompt", "Optional, up to 4,000 characters"],
];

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
