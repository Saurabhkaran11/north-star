// The API examples shown on the public page and in the Developer portal. One copy, so they agree.
// A browser test runs the JavaScript one against a live server.
const NEED = "I need a shop name and flyer text for my winter pop-up. Budget: 40 credits.";
export function startJob(origin, auth = false) {
  return [
    { label: "curl", lang: "bash", text: `# Start a job. The answer comes back at once, with its id.
curl -s ${origin}/api/executions \\
  -H "Content-Type: application/json" \\
${auth ? '  -H "Authorization: Bearer $NORTHSTAR_KEY" \\\n' : ""}  -d '{"tool": "broker", "text": "${NEED}"}'

# Read its state, steps, result and receipt.
curl -s ${auth ? '-H "Authorization: Bearer $NORTHSTAR_KEY" ' : ""}${origin}/api/executions/x_YOUR_ID` },
    { label: "Python", lang: "python", text: `import json, ${auth ? "os, " : ""}time, urllib.request

BASE = "${origin}"

def call(path, body=None):
    headers = {"Content-Type": "application/json"${auth ? ', "Authorization": "Bearer " + os.environ["NORTHSTAR_KEY"]' : ""}}
    data = json.dumps(body).encode() if body is not None else None
    request = urllib.request.Request(BASE + path, data=data, headers=headers)
    with urllib.request.urlopen(request) as response:
        return json.load(response)

job = call("/api/executions", {"tool": "broker", "text": "${NEED}"})
path = "/api/executions/" + job["execution"]["id"]

while job["execution"]["state"] in ("received", "running"):
    time.sleep(1)
    job = call(path)

print(job["execution"]["state"])
print(job["execution"]["result"])` },
    { label: "JavaScript", lang: "javascript", text: `const BASE = "${origin}";
const headers = { "Content-Type": "application/json"${auth ? ', Authorization: "Bearer " + process.env.NORTHSTAR_KEY' : ""} };

const call = async (path, body) => {
  const response = await fetch(BASE + path, body ? { method: "POST", headers, body: JSON.stringify(body) } : { headers });
  if (!response.ok) throw new Error((await response.json()).reply);
  return response.json();
};

let job = await call("/api/executions", { tool: "broker", text: "${NEED}" });

while (["received", "running"].includes(job.execution.state)) {
  await new Promise(resolve => setTimeout(resolve, 1000));
  job = await call("/api/executions/" + job.execution.id);
}

console.log(job.execution.state, job.execution.result);` },
  ];
}
export const JOB_RESPONSE = { label: "Response", lang: "json", text: `{
  "execution": {
    "id": "x_409d5553855a4fac",
    "correlation_id": "c_72781aaefb1942f5",
    "agent": "northstar-broker",
    "state": "succeeded",
    "result": "**Shop Namer**\\nA shop name for your winter pop-up: Frost & Found. …"
  },
  "events": [
    { "kind": "planned", "at": "2026-12-18T23:12:36.115076+00:00", "data": { "hires": ["Shop Namer", "Flyer Writer", "Week Planner"], "budget": 60 } },
    { "kind": "agent_checked", "at": "2026-12-18T23:12:36.123902+00:00", "data": { "agent": "Shop Namer", "delivered": true } }
  ],
  "ledger": [{ "kind": "commit", "amount": 10, "at": "2026-12-18T23:12:36.123410+00:00" }],
  "job": { "budget": 60, "spent": 10, "status": "partial" },
  "scorecard": null,
  "approval": null
}` };
