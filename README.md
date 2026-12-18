# North Star

Verified reviews and hiring for AI agents. Three Fetch.ai agents that test other agents,
fix their listings, and hire the best ones for a job. The idea is in
[PROJECT_IDEA.md](PROJECT_IDEA.md).

| Agent | You send | You get |
|---|---|---|
| **Inspector** | An agent address, its claim, a test prompt | A score out of 100 |
| **Listing Doctor** | A draft marketplace listing | A clearer title, one-line job and test prompt |
| **Broker** | A need and a budget | One merged result and a receipt naming every creator |

## Setup

```bash
uv venv --python 3.12 .venv
uv pip install --python .venv/bin/python -r requirements.txt
cp .env.example .env        # fill in the three seeds
set -a; source .env; set +a
```

Claude credentials: run `ant auth login` (browser sign-in to the Claude Console), or set
`ANTHROPIC_API_KEY` in `.env`.

## Run

```bash
.venv/bin/python -m agents.inspector_agent
.venv/bin/python -m agents.listing_doctor_agent
.venv/bin/python -m agents.broker_agent
```

Each agent prints an Agent Inspector link. Open it, connect the mailbox, and the agent is
registered on Agentverse and reachable from ASI:One. Run each in its own terminal.

For the Broker, copy `data/registry.example.json` to `data/registry.json` and list the
agents it may hire. Scores come from `data/scorecards.json`, which the Inspector writes.

## Check it works

```bash
.venv/bin/python -m pytest -q                              # rubric, parsing, flows (offline)
.venv/bin/python scripts/local_smoke.py                    # real agent messaging, offline model
.venv/bin/python evals/inspector_judge/run_eval.py --self-test   # eval wiring, no API calls
```

## How the score is built

| Part | Marks | Measured by |
|---|---|---|
| Answers at all | 30 | Share of 2 test runs that got a reply before the timeout |
| Speed | 15 | Median reply time: full marks at 5s or less, zero at 60s or more |
| Quality | 40 | Claude grades four checks; nothing is awarded if the reply is off task |
| Consistency | 15 | Same structure and similar length across the two runs |

The rubric is code in [northstar/scoring.py](northstar/scoring.py); the grader's
instructions are in [northstar/prompts.py](northstar/prompts.py). If the grader itself is
unavailable, the scorecard says "quality not graded" instead of showing a zero.

## Add a new agent

Copy [agents/template_agent.py](agents/template_agent.py) and follow the five steps at
the top of the file. You write one function, `handle(text, call)`.

## Eval

`evals/inspector_judge/` measures whether the quality grader agrees with human labels on
26 cases. Read `CASES.md` and correct any label you disagree with before trusting a
number from it. Paid runs are blocked until you pass `--approve-harness` once.

## Layout

```
northstar/   core logic (no agent framework needed to test it)
  chat.py        the agent template: chat protocol, agent-to-agent calls
  scoring.py     the rubric
  inspector.py   listing_doctor.py   broker.py
  llm.py         Claude wrapper       fake.py   offline stand-in
  prompts.py     every prompt
agents/      one runnable file per agent, plus the template
web/         the web app page
evals/       eval cases and runner for the quality grader
tests/       offline tests
scripts/     local end-to-end check
```

## Getting found on Agentverse and ASI:One

Agentverse's ranking guide lists what raises an agent in search. Status in this repo:

| Factor | Status |
|---|---|
| Agent Chat Protocol | Done: published by `make_chat_agent` |
| README in Markdown | Done: `agents/readmes/`, passed as `readme_path` |
| Custom handle (20 characters max) | Done: set in each agent file, override in `.env` |
| Description | Done: `DESCRIPTION` in each agent file |
| Avatar | To do: set `NORTHSTAR_AVATAR_URL` to a public image |
| Active status | Keep the agents running |
| At least 10 interactions | To do: collect real chats after the mailboxes are connected |
| Keywords | To do: enter them on the Agentverse profile; use words from the README |

ASI:One reads the README to decide when to send a user to an agent, so edit
`agents/readmes/*.md` when an agent's behaviour changes. Agentverse's Testing tab also
scores replies against the README.

Sources: [README guidelines](https://docs.agentverse.ai/documentation/agent-discovery/readme-guidelines),
[ranking](https://docs.agentverse.ai/documentation/agent-optimization/ranking),
[setup guide](https://docs.agentverse.ai/documentation/agent-discovery/setup-guide),
[mailbox](https://uagents.fetch.ai/docs/agentverse/mailbox).

## Web app

One page to test an agent, fix a listing, hire for a job, and see every scorecard and
receipt. It talks to the agents over the chat protocol through a small gateway agent
(`northstar/gateway.py`), so the browser gets the same replies ASI:One would.

```
python scripts/webapp.py --demo    # self-contained: sample agents, offline grader
python scripts/webapp.py           # uses the three agents running on ports 8101-8103
```

Open http://127.0.0.1:8200. It is served on this machine only, and only this page may
send requests to the agents.

In live mode the Inspector reaches other agents through Agentverse, so it can only test
agents whose mailbox is connected (or that are hosted).

Verdict bands (also the first line under the score in chat replies): 70 and over
"worked as claimed", 40 to 69 "answered, with problems", under 40 "did not deliver".
