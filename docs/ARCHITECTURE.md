# North Star architecture

Written after the enterprise upgrade (agent version 0.2.0). `docs/AUDIT.md` describes the
system before it; `docs/BEFORE_AFTER.md` maps each audit finding to its fix and test.

## Shape of the system

```
 browser ──HTTP──▶ web server (scripts/webapp.py, 127.0.0.1:8200)
                     │  access key → user and role, rate limit, size limit, audit
                     ▼
                  gateway agent (8104)      shared secret per process; passes user + correlation id
                     │  Agent Chat Protocol
     ┌───────────────┼───────────────────┐
     ▼               ▼                   ▼
 Inspector (8101)  Listing Doctor (8102)  Broker (8103)        ◀── also reached from ASI:One / Agentverse
     │               │                   │
     └── every message goes through northstar.chat.process ──┐
                                                            ▼
         rate limit → validate → idempotency → tracked execution → handler → dead letter on failure
                                                            │
              ┌─────────────────────────┬───────────────────┴───────────┐
              ▼                         ▼                               ▼
     agent-to-agent calls        Claude (ResilientLLM)           Repository
     (AgentCaller: timeout,      timeout, retry with backoff,    JSON files  or  PostgreSQL/SQLite
      late-reply drop,           circuit breaker, usage + cost   (same interface, chosen by one setting)
      retries, breakers)
```

## Layers

| Layer | Files | Knows about |
|---|---|---|
| Business logic | `northstar/scoring.py`, `inspector.py`, `listing_doctor.py`, `broker.py`, `prompts.py` | Nothing but its inputs. Takes `call`, `llm` and `repo` as parameters; has no uAgents, HTTP or SQL in it. |
| Cross-cutting | `security.py`, `reliability.py`, `observability.py` | Standard library only (OpenTelemetry is optional). |
| Storage | `repo.py` (interface + two implementations), `db.py` (tables), `migrations/` | SQLAlchemy. `store.py` keeps the old function names working. |
| Model | `llm.py` (`ClaudeLLM`, `ResilientLLM`), `fake.py` (offline stand-in) | Anthropic SDK. |
| Pipeline | `pipeline.py` (one request from arrival to recorded answer), `handlers.py` (what each tool does) | The layers above. No agent framework. Used by the agents and the hosted demo. |
| Web API | `webapi.py` (routes, checks, limits, who may see what) | HTTP. Shared by both web servers. |
| Framework edge | `chat.py`, `gateway.py`, `agents/*.py`, `scripts/webapp.py`, `api/index.py` | uAgents, and the few things each server does its own way. |

The rule that keeps this testable: the pipeline `pipeline.process()` and every agent's logic run
in tests without a network, an agent runtime, a model or a database server.

## Life of one request

1. **Identity.** `request_context()` gives the message a correlation id, an execution id and
   an owner. The owner is the sender's agent address, unless the sender is a gateway listed
   in `NORTHSTAR_TRUSTED_GATEWAYS`, in which case it is the signed-in web user the gateway
   names. A stranger who claims to be someone else is ignored.
2. **Admission.** Token-bucket rate limit per sender, then input validation (length, control
   characters).
3. **Idempotency.** The key is agent + sender + message id. A duplicate of a finished
   request gets the stored answer; a duplicate of a running one is dropped. Failed requests
   are not remembered, so they can be resent.
4. **Execution record.** State `running` is written before any work, with events appended as
   the work proceeds (`planned`, `agent_called`, `scored`, …) and a final state:
   `succeeded`, `failed`, `cancelled` or, after a restart, `interrupted`.
5. **Work.** The handler runs as a task that the owner can cancel by sending `cancel`.
6. **Failure.** An exception is logged with its trace, stored (redacted) on the execution
   and in the dead-letter list, and the sender gets a short message with the correlation id.
   Nothing is swallowed.
7. **Shutdown and restart.** On shutdown, in-flight tasks are cancelled and recorded. On
   start, executions left `running` by an earlier process are marked `interrupted` and
   dead-lettered.

## Requests from the web app

A web request is an *execution* from the first moment, so no connection has to stay open.

```
page ── POST /api/executions ──> web app ── writes record (received) ──> storage
                                    └── gateway ── message naming the record ──> agent
page <── GET /api/executions/<id> ── web app <── storage <── state, steps, result ── agent
```

- The agent acts on such a message only if the record exists, is for this agent, and names the
  message's sender. The record supplies the owner, so a chat message cannot claim one.
- Picking up a record is a compare-and-set (`claim_execution`): delivered twice, it runs once.
- The same owner and `key` return the first execution. The page sends a new key per click.
- States: `received`, `running`, `awaiting_approval`, then `succeeded`, `failed`, `rejected`,
  `cancelled` or `interrupted`. An approval resumes the same execution. A plan whose prices
  rose after the buyer saw it is refused.
- Reading a record also closes it if it is dead: not picked up in 30 seconds, not approved in
  15 minutes, or running for over 45 minutes.
- Cancelling, or restarting after a crash, gives back credits that were set aside.
- **The web app and the agents must share storage**: one data folder, or one database.
- The hosted demo has the same API but finishes the work inside the request, because a
  serverless function stops once it has answered. It offers no cancel for that reason.

| Route | Permission | Answer |
|---|---|---|
| `POST /api/executions` `{tool, text, key?}` | `agent:ask` | 202 new, 200 same key again, 409 key used for something else |
| `GET /api/executions` | `data:read` | Your executions, newest first (an admin sees all) |
| `GET /api/executions/<id>` | `data:read` | Execution, steps, ledger, receipt, scorecard, approval. 404 if it is not yours |
| `POST /api/executions/<id>/approve` or `/reject` | `agent:ask`, owner only | 202, or 409 if no plan is waiting |
| `POST /api/executions/<id>/cancel` | `job:cancel` | 202, or 409 if it has ended |
| `POST /api/ask` `{tool, text}` | `agent:ask` | The older form: waits up to 150 seconds for the answer |

## The three agents

**Inspector.** Validates the address (bech32 checksum; refuses to test itself), sends the
test prompt `runs` times (1–5, default 2), grades *every* reply and averages, compares the
*meaning* of the replies for consistency, flags replies that contain text addressed to an
AI model, and saves every run to history. With no prompt it writes up to five test prompts
from the claim. If some grading calls fail the card says how many replies counted; if all
fail the card is "not graded" and never replaces the last graded card.

**Listing Doctor.** Rewrites a draft, then checks the result in code (title length, one
sentence, no superlatives, no numbers or addresses that were not in the draft) and asks
once more with the errors if it fails. Remaining problems are shown to the user. A claim
can only be "verified" if a graded Inspector test exists. States a confidence level taken
from the test record, suggests a handle and keywords, and keeps numbered versions.

**Broker.** Parses the budget strictly, plans with the model, then enforces everything in
code: registry membership, three-agent limit, budget (reserve before calling, charge only
on delivery, release otherwise, each step written to the credit ledger), dependency order,
retries with backoff, circuit breakers per agent, and replacement by the best-matching
unused agent that fits the remaining budget. Results are labelled complete, partial or
failed. Optional human approval (`ask me first`, or `NORTHSTAR_BROKER_APPROVAL`) holds a
plan for 15 minutes for its owner only.

## Data model

Eleven tables (`northstar/db.py`, migrations `0001` and `0002`): `users`, `agents` (registry),
`scorecards` (full history, one row flagged latest per address), `executions`,
`execution_events`, `jobs` (receipts), `listing_versions`, `credit_ledger`, `audit_events`,
`dead_letters`, `idempotency_keys`. Each repository method is one transaction. The file
backend stores the same records as JSON with a process lock plus a file lock and atomic
replace, so the offline demo needs nothing installed.

## Security model

- **Who may do what.** Roles `viewer` (read), `operator` (run tools, cancel own work),
  `admin` (see all users' data, metrics, audit log). Access keys are stored as SHA-256 only.
- **Isolation.** Receipts and executions are filtered by owner; only an admin sees all.
- **Untrusted text.** Everything from another agent or a user is length-limited, fenced in
  tags it cannot close, and described to the model as data. Scores, budgets and receipts
  are computed in code, so a successful injection cannot change them.
- **Secrets.** Read from the environment only. A global log filter redacts key formats and
  the values of secret environment variables from every log line, including third-party
  ones. Audit events record who did what, never message bodies.

## Observability

One JSON log line per event with `correlation_id`, `execution_id` and `agent`. Counters and
timings per agent (requests, failures, rejections, duplicates, agent calls, model calls,
tokens, dollars) at `/api/metrics`. Spans (`request` → `agent.call` / `llm.call`) go to an
OpenTelemetry collector when one is configured.

## Decisions and their reasons

| Decision | Reason |
|---|---|
| Keep the stdlib web server and single-file page | It works, has tests, and a rewrite would add risk for no user benefit. |
| Two storage backends behind one interface | The brief requires PostgreSQL and also requires the offline demo to keep working. |
| Idempotency and approvals stored in the repository | They must survive a restart and work with more than one process. |
| Identity check is on in the agent, off in the library default | The 18 original tests use placeholder addresses; the default keeps them valid. |
| Money rules never go through the model | A model can be argued with; arithmetic cannot. |

## Known limits

See "Not done" in `docs/BEFORE_AFTER.md`. The main ones: metrics and rate limits are per
process; the chat protocol has no reply-to field, so replies are matched by sender; the
repository calls inside the pipeline are synchronous.
