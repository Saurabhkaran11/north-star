# Production deployment guide

This guide covers the three agents and the web app. The Vercel page (`api/index.py`,
`scripts/deploy_vercel.sh`) is a separate hosted demo with sample agents and temporary
storage; it is not the production system and is not covered here.

## 1. What you run

| Process | Command | Port | Exposure |
|---|---|---|---|
| Inspector | `python -m agents.inspector_agent` | 8101 | Outbound to Agentverse mailbox only |
| Listing Doctor | `python -m agents.listing_doctor_agent` | 8102 | same |
| Broker | `python -m agents.broker_agent` | 8103 | same |
| Web app + gateway | `python scripts/webapp.py` | 8200 (web), 8104 (gateway) | 8200 behind your TLS proxy |

uAgents binds its ports on all interfaces. **Block 8101–8104 at the firewall or security
group**; only the reverse proxy needs to reach 8200. The gateway also refuses any request
without its per-process secret, but do not rely on that alone.

Run one copy of each process. Rate limits, circuit breakers and metrics live in process
memory (see limits below).

## 2. Requirements

Python 3.12, PostgreSQL 14 or later, a TLS-terminating reverse proxy, a secret store.

```bash
python -m venv .venv && .venv/bin/pip install -r requirements.lock
```

## 3. Secrets

Never put these in the repository or an image. Inject them as environment variables from
your secret store (AWS Secrets Manager, Vault, Doppler, the platform's own).

| Secret | Used by | Notes |
|---|---|---|
| `NORTHSTAR_INSPECTOR_SEED`, `NORTHSTAR_DOCTOR_SEED`, `NORTHSTAR_BROKER_SEED` | each agent | Fixes the agent's address. Whoever has it *is* the agent. Rotating it changes the address. |
| `NORTHSTAR_WEB_SEED` | web app | Fixes the gateway address, so work in flight is still recognised after a restart. |
| `ANTHROPIC_API_KEY` | agents | Use a key in production (a browser sign-in is for a developer's machine). |
| `NORTHSTAR_DATABASE_URL` | all | `postgresql+psycopg://user@host:5432/northstar`; supply the password with `PGPASSWORD` or a `.pgpass` file. |
| `NORTHSTAR_API_KEYS` | web app | Holds hashes, not keys, so it is low-sensitivity, but treat it as configuration you control. |

Logs are redacted automatically for key formats and for the values of any environment
variable whose name contains SEED, KEY, TOKEN, SECRET or PASSWORD.

## 4. Database

```bash
createdb northstar
export NORTHSTAR_DATABASE_URL=postgresql+psycopg://northstar@db:5432/northstar
.venv/bin/alembic upgrade head        # creates the 11 tables
.venv/bin/alembic check               # confirms tables match the code
```

Move existing file data across (safe to run twice; it skips what is already there):

```bash
.venv/bin/python scripts/migrate_json_to_db.py --data-dir data --dry-run
.venv/bin/python scripts/migrate_json_to_db.py --data-dir data
```

Give the application role `SELECT, INSERT, UPDATE, DELETE` only; run migrations with a
separate owner role. Back up with your provider's point-in-time recovery or `pg_dump`.
To go back to files, unset `NORTHSTAR_DATABASE_URL`; the JSON files are left untouched by
the migration.

## 5. Users and access keys

```bash
.venv/bin/python scripts/create_api_key.py alice operator          # prints the key once and the table entry
.venv/bin/python scripts/create_api_key.py alice operator --store  # or save the user in the database
```

Set `NORTHSTAR_API_KEYS=alice:operator:<hash>,…` or `NORTHSTAR_AUTH=required` to use
database users. Roles: `viewer` reads, `operator` runs tools, `admin` also sees every
user's data, `/api/metrics`, `/api/audit` and `/api/admin`. To revoke a key, remove its entry (or the
database row) and restart the web app. With neither setting the web app is open and must
stay on a private machine.

Set `NORTHSTAR_ALLOWED_ORIGINS=https://your.host` so the page's own origin is accepted.

## 6. Start order

1. Database migrated.
2. The three agents.
3. Web app, with the **same** `NORTHSTAR_DATABASE_URL` or `NORTHSTAR_DATA_DIR` as the agents.
   `/healthz` says `"agents": "ready"` once its gateway is up (10 to 15 seconds).
4. Open each agent's Inspector link once and connect its mailbox.

## 7. Settings

| Setting | Default | Meaning |
|---|---|---|
| `NORTHSTAR_MODEL` / `NORTHSTAR_EFFORT` | `claude-opus-5-5` / `medium` | Model and effort |
| `NORTHSTAR_LLM_TIMEOUT_S` / `NORTHSTAR_LLM_ATTEMPTS` | 90 / 3 | Per model call |
| `NORTHSTAR_PROBE_TIMEOUT_S` | 60 | Wait for another agent's reply |
| `NORTHSTAR_BROKER_RETRIES` | 1 | Extra tries for a silent hired agent |
| `NORTHSTAR_BROKER_APPROVAL` | `off` | `always` or `over:N` to ask before spending |
| `NORTHSTAR_MAX_BUDGET` | 10000 | Largest budget one request may name |
| `NORTHSTAR_RATE_PER_MINUTE` | 20 | Per sender and per web user |
| `NORTHSTAR_MAX_MESSAGE_CHARS` / `NORTHSTAR_MAX_REPLY_CHARS` | 8000 / 20000 | Input limits |
| `NORTHSTAR_LOG_FORMAT` / `NORTHSTAR_LOG_LEVEL` | `json` / `INFO` | Logging |
| `NORTHSTAR_WEB_PORT` / `NORTHSTAR_GATEWAY_PORT` | 8200 / 8104 | Ports |
| `NORTHSTAR_DATA_DIR` | `./data` | File backend location |
| `NORTHSTAR_MAILBOX` | 1 | 0 runs without Agentverse (local testing) |
| `NORTHSTAR_FAKE_LLM` | unset | 1 uses the offline stand-in. **Never in production**: scores are meaningless. |
| `NORTHSTAR_*_HANDLE`, `NORTHSTAR_AVATAR_URL` | | Agentverse profile |

## 8. Monitoring

- **Health:** `GET /healthz` returns 200 with `{"ok": true}`, or 503 when storage is down.
  It needs no key and reveals nothing else.
- **Metrics:** `GET /api/metrics` (admin). Per agent: requests, failures, failure rate. Model:
  calls, failures, tokens, dollars. Alert on failure rate above 5% for 10 minutes, on
  `llm_failures_total{kind=circuit_open}` rising, and on any new dead letter.
- **Traces:** install `opentelemetry-exporter-otlp-proto-http` and set
  `OTEL_EXPORTER_OTLP_ENDPOINT`. Each request is one trace with the correlation id on it.
- **Logs:** JSON on stderr. Search by `correlation_id`; the same id is in the reply a user
  sees when something fails, in the execution record and in the audit log.
- **Model prices:** the table in `northstar/observability.py` must be updated when prices
  change. A model with no listed price is counted in `llm_unpriced_calls_total`, not guessed.

## 9. Runbook

| Symptom | Look at | Action |
|---|---|---|
| A user reports "failed on my side (Reference c_…)" | Logs and `executions` for that id; `dead_letters` | Fix the cause; the user can resend (failures are not cached). |
| Jobs skip an agent "that has been failing" | That agent's circuit is open | It retries by itself after 60 s. Remove the agent from the registry if it is gone. |
| Model calls fail with `circuit_open` | Anthropic status, key validity, rate limits | The breaker closes after a successful trial call. |
| Executions in state `interrupted` after a deploy | Expected: the process stopped mid-work | They are dead-lettered; ask the owner to resend. |
| "No agent picked this up" | The agents are stopped, or use different storage from the web app | Start them with the same database or data folder. |
| 429 for one user | Their request rate | Raise `NORTHSTAR_RATE_PER_MINUTE` or wait. |
| `/healthz` is 503 | Database reachability | Requests fail loudly rather than lose data. |

## 10. Release procedure

1. CI green (`.github/workflows/ci.yml`: lint, migrations on PostgreSQL, tests on all three
   backends, agents end to end, evaluation suite).
2. With Claude credentials: `python evals/suite/run_suite.py --live --reps 5`, then `--compare`. Do
   not release if it lists a regression. This costs money and is not run by CI.
3. `alembic upgrade head` (migrations are additive; take a backup first).
4. Restart the agents **and** the web app together. Versions from before and after migration
   `0002` do not understand each other. In-flight work is recorded as cancelled.
5. Check `/healthz`, run one request through each tool, read `/api/metrics`.
6. Roll back by deploying the previous version; `alembic downgrade -1` only if the release
   added a migration and you have a backup.

## 11. Known limits to plan around

- **One process per agent.** Rate limits, breakers and metrics are in memory. Running two
  copies doubles the allowed rate and splits the metrics. Idempotency, approvals,
  executions and the ledger are in the database and are safe across processes.
- **Dependencies with open advisories.** `pip-audit` reports `ecdsa` (no fixed version
  exists) and `pynacl 1.6.0` (fixed in 1.6.2, but `cosmpy`, required by uAgents, pins
  1.6.0 exactly). Both come from uAgents. Track the upstream fix; CI reports them on
  every run.
- **No TLS, no session expiry, no key rotation schedule in the app.** Terminate TLS at the
  proxy; access keys are valid until removed.
- **Not load-tested.** Concurrency is tested for correctness (50 simultaneous requests, 40
  simultaneous writers), not for throughput.
