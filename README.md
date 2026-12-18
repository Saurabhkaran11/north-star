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
evals/       eval cases and runner for the quality grader
tests/       offline tests
scripts/     local end-to-end check
```
