# Engineering audit

Taken on 2026-12-18 at commit `f1ea293`, before any change on `feat/enterprise-hardening`.
Every finding marked **reproduced** was demonstrated by running code, not inferred.

## Baseline

| Check | Result |
|---|---|
| `pytest -q` | 18 passed, 0 failed (1.8 s) |
| `scripts/local_smoke.py` | SMOKE PASSED |
| `evals/inspector_judge/run_eval.py --self-test` | 4 of 4 PASS |
| Browser test, 3 widths, 2 themes | 0 errors, 0 accessibility violations |
| Lint, type check, CI | none configured |
| Live Claude output, Agentverse delivery | never exercised (no credentials, no mailbox) |

## Architecture as found

```
browser ──HTTP──> scripts/webapp.py ──HTTP /ask──> northstar/gateway.py (uAgent)
                                                        │ Agent Chat Protocol
ASI:One / other agents ──Chat Protocol──> agents/*_agent.py  (one process each)
                                                        │
                                  northstar/chat.py  make_chat_agent + AgentCaller
                                                        │ handler(text, call)
                 northstar/inspector.py  listing_doctor.py  broker.py   (business logic)
                                   │                │
                     northstar/llm.py (Claude)   northstar/store.py (JSON files)
```

- 3,000 lines of Python, one 830-line HTML page, 18 tests in one file.
- Business logic is already independent of uAgents: it receives `call` and `llm` as
  arguments. That boundary is kept.
- Agent interactions: Inspector calls any agent; Broker calls registry agents and reuses the
  Inspector's `judge_reply`; Listing Doctor and Broker read the Inspector's scorecards.

## Findings

Severity: **H** can lose money, data or control; **M** wrong result or outage; **L** hygiene.

### Bugs

| # | Sev | Finding | Evidence |
|---|---|---|---|
| B1 | H | A negative registry price defeats the budget. `enforce` sums prices, so a 500-credit agent plus a −480 one "fits" a budget of 40. | reproduced |
| B2 | H | Lost updates. `save_scorecard` and `save_job` read, modify and write with no lock. 40 concurrent saves kept 6. Agents run with `handle_messages_concurrently=True`. | reproduced |
| B3 | M | Reply loop. `AgentCaller` matches replies by sender only while a call is pending. A reply that arrives after the timeout is treated as a new request and answered, which the other agent may answer again. | reproduced |
| B4 | M | Budget parsing takes the first `N credits` it sees: "Write 3 credits pages… Budget: 40" gives budget 3. Budget 0 and 999,999,999,999 are both accepted. | reproduced |
| B5 | M | A corrupt JSON data file raises `JSONDecodeError` on every request until someone edits it by hand. | reproduced |
| B6 | M | Any 38+ character string after `agent1q` is accepted as an address; a mistyped address is tested for two full timeouts. | reproduced |
| B7 | M | Only the first reply is graded. A second, wrong reply does not lower quality. | read |
| B8 | M | Consistency is structural only (same bullets/JSON, similar length). Two replies that contradict each other score 15 of 15. | read |
| B9 | M | Duplicate delivery of one chat message runs the handler twice: a second test, a second paid job. No idempotency. | read |
| B10 | L | `AgentCaller._locks` grows by one lock per address forever. | read |
| B11 | L | A message from an agent that we are currently calling is always consumed as the reply, even if it is a new request. | read |
| B12 | L | Duplicate names in the registry silently collapse to the last one. | read |

### Security

| # | Sev | Finding | Evidence |
|---|---|---|---|
| S1 | H | The gateway's `/ask` listens on all interfaces (`*:8104`) with no authentication. Anyone on the network can make the agents spend model tokens, bypassing the web app's Origin and size checks. | reproduced |
| S2 | H | No authentication or authorisation on the web API; every visitor sees every receipt. | read |
| S3 | H | No rate limit anywhere. Any agent or page can drive unbounded Claude spend. | read |
| S4 | M | Prompt-injection breakout: agent replies are placed inside `<output>`/`<agent_reply>` tags unescaped, so a reply containing `</agent_reply>` can leave its fence. | reproduced |
| S5 | M | Chat messages have no size limit (the web path caps at 6,000 characters; the chat path does not). | read |
| S6 | M | No audit trail: nothing records who asked for what. | read |
| S7 | L | Logs are unstructured and unredacted. No secret was found in a log, but nothing prevents one. | read |
| S8 | L | Seeds live in `.env` (git-ignored, mode 600). Acceptable locally; there is no documented production secret store. | read |

### Reliability

| # | Sev | Finding |
|---|---|---|
| R1 | M | No request identity: a job cannot be traced across the web app, gateway, Broker, hired agents and model calls. |
| R2 | M | No retries beyond the Anthropic SDK default, no backoff on agent calls, no circuit breaker: a dead agent costs a full timeout on every job. |
| R3 | M | No model-call timeout; the SDK default is 10 minutes, longer than the gateway waits. |
| R4 | M | State lives only in memory during a job. A restart mid-job loses it with no record. |
| R5 | M | No cancellation and no dead-letter record for failed work. |
| R6 | L | Blocking file I/O inside async handlers. |

### Architecture, duplication, dependencies

| # | Sev | Finding |
|---|---|---|
| A1 | M | One scorecard per address; each test overwrites history. |
| A2 | M | Token usage is read from every model response and then discarded. No cost visibility. |
| A3 | L | The chat-protocol boilerplate is written three times (`chat.py`, `gateway.py`, `webapp.py` sample agents, plus two scripts). |
| A4 | L | The three `agents/*_agent.py` files repeat the same `make_chat_agent` wiring. |
| A5 | L | Dependencies are ranges with no lock file; builds are not reproducible. No CI. |
| A6 | L | `config.py` reads the environment at import, so settings cannot change per test without reloading. |

### What is already sound and is kept

- Budget, agent limit and receipt are enforced in code, never by the model.
- Grader failure is reported as "not graded", never scored as zero.
- Prompts already tell the model that agent text is untrusted.
- Atomic file replace on write; the web page renders agent text as text only, with a CSP.
- Business logic takes `call` and `llm` as parameters and is tested without a network.

## Plan

Each finding above is addressed in the phase that owns it; `docs/BEFORE_AFTER.md` maps every
ID to its fix and the test that proves it.
