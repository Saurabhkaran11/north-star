# Before and after: the enterprise upgrade

Baseline: commit `f1ea293`. Every number below came from a command that was run on
2026-12-18; nothing is claimed from reading the code alone. Finding IDs are from
`docs/AUDIT.md`.

## Verdict

**Not enterprise-ready, and this document does not claim it is.** The system is now
production-shaped: the defects found in the audit are fixed and proven by tests, it runs on
PostgreSQL with migrations, access is controlled, and every execution is traceable. What
still stands between it and a production launch is listed under "Not done" and is real:
Agentverse delivery has not been exercised with the new code, and there
has been no load test or independent security review.

## Numbers

| | Before | After |
|---|---|---|
| Automated tests | 18 | 169 (files + SQLite), 190 with PostgreSQL 14 |
| Original 18 tests | pass | pass, file unchanged |
| Storage | 3 JSON files, last write wins | JSON files or PostgreSQL behind one interface, 11 tables, 1 migration |
| 40 simultaneous saves | 6 kept | 40 kept (files, SQLite, PostgreSQL) |
| Scorecards per agent | 1, overwritten | full history |
| Replies graded per test | first only | every reply |
| Access control | none | access keys, 3 roles, per-user data |
| Gateway `/ask` without a secret | answered | refused |
| Traceability | none | correlation id through web, gateway, agent, model call, log, audit, execution record |
| Model usage and cost | discarded | counted per agent and purpose |
| Evaluation | 1 grader eval (26 cases) | plus a 28-case suite over 3 agents and 6 graded dimensions, with latency and cost measured; 21 run offline, 7 need the real model |
| CI | none | GitHub Actions; first run passed on pull request #4 (PostgreSQL 16 service) |
| Lint | none | `ruff --select E9,F`: clean |
| Dependencies | ranges only | ranges plus `requirements.lock` |

## Findings, fixes and proof

Test names are in `tests/`. "all backends" means the test runs on files, SQLite and
PostgreSQL.

### Bugs

| ID | Was | Fix | Proof |
|---|---|---|---|
| B1 | A negative price defeated the budget | Price must be ≥ 0 in the registry model and the database; the budget guard refuses negative amounts | `test_negative_price_is_impossible`, `test_budget_guard_never_passes_the_limit` |
| B2 | Concurrent saves lost data | Process lock + file lock for files; one transaction per write for SQL | `test_concurrent_writers_lose_nothing` (all backends) |
| B3 | A late reply was treated as a new request and could loop | One late message per timed-out call is dropped, for 5 minutes | `test_late_reply_after_a_timeout_is_dropped_not_answered` |
| B4 | "3 credits" in the text beat "Budget: 40"; 0 and huge budgets accepted | Explicit budget wins; 1 to `NORTHSTAR_MAX_BUDGET` | `test_budget_parsing_prefers_explicit_budget`, `test_absurd_budgets_are_refused_before_planning` |
| B5 | A corrupt JSON file crashed the agent | The file is set aside with a warning and work continues | `test_corrupt_json_file_is_set_aside_not_fatal` |
| B6 | Mistyped addresses were accepted and cost two timeouts | Checksum validated; self-test refused | `test_identity_validation_rejects_bad_checksum_and_self`, `test_mistyped_address_is_refused_at_once` |
| B7 | Only the first reply was graded | Every reply graded; mean used; weakest named | `test_every_reply_is_graded_not_only_the_first` |
| B8 | Consistency compared shape only | Meaning compared by the model (60% of the marks); falls back to shape with a note | `test_contradicting_replies_lose_consistency_marks`, `test_consistency_grader_down_falls_back_to_shape_with_a_note` |
| B9 | A redelivered message ran twice | Idempotency keys in storage | `test_duplicate_message_runs_once_and_replays_the_answer`, `test_duplicate_arriving_while_the_first_is_running_is_dropped` |
| B10 | Per-address lock table grew without bound | Bounded; same for breakers and rate-limit buckets | `test_breakers_are_per_key_and_bounded`, `test_rate_limiter_memory_is_bounded` (the lock table itself has no dedicated test) |
| B11 | A new request from an agent we are calling is consumed as its reply | **Not fixed.** The chat protocol has no reply-to field. Documented. | none |
| B12 | Duplicate registry names | Invalid and duplicate rows are skipped with a warning | `test_registry_upsert_and_validation` |

### Security

| ID | Was | Fix | Proof |
|---|---|---|---|
| S1 | Anyone on the network could use the gateway | Per-process shared secret, constant-time compare | `test_gateway_refuses_anyone_without_the_shared_secret`. The port still listens on all interfaces: firewall it (deployment guide §1). |
| S2 | No authentication or roles | Access keys (hash stored), viewer / operator / admin, per-user receipts and executions | `test_every_api_route_needs_a_valid_key`, `test_roles_are_enforced`, `test_users_see_only_their_own_receipts`, `test_only_a_trusted_gateway_can_speak_for_a_user` |
| S3 | No rate limit | Token bucket per sender and per web user | `test_rate_limit_stops_a_flood_before_any_work`, `test_web_rate_limit_is_per_user` |
| S4 | Agent text could close the prompt's tags | Fence tags neutralised; injection phrases flagged; money and scores computed in code | `test_judge_prompt_cannot_be_escaped_by_the_reply`, `test_malicious_reply_cannot_raise_its_own_score`, `test_hostile_agent_output_is_fenced_and_flagged_in_the_merge` |
| S5 | No size limit on chat input | Length and control-character validation; 413 on large web bodies | `test_invalid_input_never_reaches_the_handler`, `test_request_limits` |
| S6 | No audit trail | Audit events for requests, sign-in failures, rate limits, hires, approvals; no message bodies | `test_every_request_is_traceable_from_one_correlation_id`, `test_security_headers_and_no_secrets_in_responses` |
| S7 | Logs could contain secrets | Global redaction, including third-party loggers and stored errors | `test_log_lines_are_redacted_and_carry_no_secret`, `test_handler_failure_is_recorded_dead_lettered_and_not_cached` |
| S8 | No production secret handling | Environment only, documented per secret; scanner test for committed secrets | `test_no_secret_is_in_any_file_git_would_commit`. No secret-store integration was built. |

### Reliability

| ID | Fix | Proof |
|---|---|---|
| R1 | Correlation and execution ids on every request | `test_every_request_is_traceable_from_one_correlation_id`, `test_every_execution_is_recorded_and_traceable` |
| R2 | Retries with exponential backoff; circuit breakers for the model and per agent; replacement agents | `test_silent_agent_is_retried_with_backoff_then_succeeds`, `test_broken_agent_is_skipped_by_its_circuit_breaker`, `test_failed_agent_is_replaced_by_the_best_alternative`, `test_llm_circuit_opens_after_repeated_failures_and_stops_calling` |
| R3 | 90-second model timeout | `test_llm_timeout_becomes_an_llm_error` |
| R4 | Execution state persisted; interrupted work marked on restart | `test_restart_marks_running_work_interrupted_and_dead_letters_it` |
| R5 | `cancel` command; dead letters | `test_cancel_stops_the_owners_running_request`, `test_shutdown_cancels_in_flight_work_and_records_it` |
| R6 | Agent handlers do storage work off the event loop | **Partly.** The pipeline's own bookkeeping calls are still synchronous. |

### Architecture

| ID | Fix | Proof |
|---|---|---|
| A1 | Scorecard history | `test_scorecard_history_and_latest`, `test_history_and_trend_after_a_second_test` |
| A2 | Token and cost metrics | `test_llm_usage_and_cost_are_tracked_per_agent` |
| A3, A4 | One shared pipeline (`chat.process`) for all agents | **Partly.** The sample agents and scripts still carry their own small copies; left alone because they work (rule 1). |
| A5 | Lock file and CI workflow | Lock file generated from the tested environment. CI passed on its first run (PR #4). |
| A6 | Settings read at import | **Not changed.** Tests patch the values instead. |

## Bugs found by the new tests in the new code

The upgrade's own tests caught four defects in the upgrade, all fixed before this report:

1. A failed request's error message was stored as the answer, so resending returned the
   error again. Found by `test_handler_failure_is_recorded_dead_lettered_and_not_cached`.
2. Twelve simultaneous listing saves could exhaust the version-number retries on
   PostgreSQL (SQLite hid it). Fixed with a per-listing advisory lock. Found by
   `test_concurrent_listing_versions_are_unique[postgres]`.
3. A request that arrived during start-up was marked "interrupted by restart". Found by
   reading the demo's dead-letter file.
4. The log handler kept writing to the original stderr after redirection.

## Performance

No benchmark existed before, so these are changes in work done, not measured speed-ups:

- Replies in one test are graded concurrently, and identical replies skip the consistency
  model call.
- Independent hired agents run concurrently; dependent ones wait only for what they need.
- An agent that keeps failing is skipped at once instead of costing a 60-second timeout on
  every job.
- A model call can no longer hang for the SDK's 10-minute default.
- Storage work in handlers no longer blocks the event loop.

Measured: the offline evaluation suite records p50 and p95 latency per case and model cost
per run in `evals/results/history.jsonl`. With the offline stand-in those are near zero
and say nothing about production latency.

## What was run

| Check | Result |
|---|---|
| `pytest -q` (files + SQLite) | 169 passed |
| `pytest -q` with PostgreSQL 14.18 | 190 passed |
| `alembic upgrade head`, `alembic check`, downgrade on PostgreSQL | clean |
| `scripts/migrate_json_to_db.py` into PostgreSQL, twice | 7 records copied, then 7 skipped |
| One Broker job with PostgreSQL as the store | execution, events, ledger, receipt and audit row written |
| `scripts/local_smoke.py` (real uAgents messaging, offline model) | passed |
| `scripts/demo.py` | 100 / 60 / 0 and "10 of 40", as before the upgrade |
| Whole app as a process, over HTTP (`tests/test_integration.py`) | 7 passed |
| Evaluation suite, offline | 21 of 21; 7 cases need `--live` |
| Grader eval self-test | 4 of 4 |
| Browser (Chromium) at 1280, 390 and 320 px | three tools work, no page errors, no overflow |
| Sign-in form in a browser with throwaway keys | form shown, wrong key refused, viewer and operator sign in, viewer gets 403 on a tool, key never in the URL or page; an operator tool run with a key verified over HTTP |
| `ruff check --select E9,F` | clean |
| CI on GitHub (PR #4): lint, migrations, tests on PostgreSQL 16, smoke, evals | passed in 2m04s |
| `pip-audit` | 2 packages with open advisories, both from uAgents (deployment guide §11) |

## Live evaluation (real Claude, 2026-12-18)

`python evals/suite/run_suite.py --live`: **24 of 27 passed**, 41 model calls, $0.39,
latency p50 3.0 s and p95 8.7 s per case. Inspector 12/13, Listing Doctor 6/6, Broker 5/8.
The Broker cases were then run twice more on their own: 8/8 and 7/8.

What the failures show:

1. **A wrong answer can still pass.** An agent claiming to add correctly replied 793 to
   417 + 386. The grader correctly marked "does not match the claim", but the rubric only
   removes 12 of 40 quality marks for that, so the agent would score 88 and be listed as
   passing. **Fixed afterwards, with the owner's approval:** a card with any
   graded reply that fails "matches the claim" is now held at 69, just under the pass
   mark; the four measurements are left as measured
   (`test_a_wrong_answer_cannot_be_listed_as_passing`, and the live case now passes).
2. **The Broker sometimes refused to pay for a good answer. Fixed afterwards.** For "a shop
   name", the planner told the hired agent to add alternatives and reasons, then the
   delivery check rejected a valid name for lacking them, and the buyer got nothing.
   Measured with 5 repetitions of each of the 8 Broker cases: 33 of 40 passed (the plain
   shop-name request 3 of 5). The planner is now told to ask only for what the buyer asked
   for: 40 of 40 passed. The runner gained `--reps`; a case passes at 80% of repetitions,
   and safety cases must pass every one.

The 7 cases that only run live (wrong language, paraphrase vs contradiction, invented
numbers, title rules, correct arithmetic) passed, apart from item 1.

## Not done

Stated plainly so nobody plans around something that is not there.

- **Real Claude: small samples only.** The Broker has 5 repetitions per case; the Inspector
  and Listing Doctor cases have been run once or twice. See "Live evaluation" above.
- **Agentverse / ASI:One delivery with the new code: not run.** The three live agents
  still run the old code until they are restarted.
- **OpenTelemetry export to a collector: not tested.** Spans are tested with an in-memory
  exporter; the OTLP exporter package is not installed.
- **No load test, no penetration test, no independent review.**
- **Single process per agent.** Rate limits, breakers and metrics are in memory.
- **B11, R6 (partly), A3/A4 (partly), A6:** see the tables above.
- **Capability matching is word overlap**, not meaning. It can miss a good replacement
  agent that is described in different words.
- **Access keys do not expire** and there is no self-service rotation.
- **Dependency advisories** in `ecdsa` and `pynacl` cannot be cleared until uAgents'
  dependencies allow it.
- **The hosted Vercel demo** (`api/index.py`) was added separately and is not covered by
  this suite beyond loading without error.
