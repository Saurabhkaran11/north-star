# Production readiness audit

Written on 18 December 2026, before any code was changed on `feature/north-star-production-readiness`.

| | |
|---|---|
| Starting commit | `9642ca04` (`origin/main`). The branch was cut at `42dac2c` and fast-forwarded while still unmodified; only `web/` styling and `docs/` differ between the two. |
| Working tree at the start | clean |
| Evidence | Every finding marked *reproduced* was run, *measured* was timed, *read* was found in the code and not executed. |

What was fixed later is recorded in [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md). This file is kept as the "before" picture.

## 1. Current architecture

```mermaid
flowchart LR
  subgraph Local or own host
    B1[Browser] --> W["scripts/webapp.py :8200<br/>serves web/ and the API"]
    B1 -. optional .-> N["frontend/ (Next.js)<br/>proxies /api and /healthz"] --> W
    W --> G["gateway agent :8104"]
    G --> I["Inspector :8101"] & D["Listing Doctor :8102"] & K["Broker :8103"]
    W & I & D & K --> S[("PostgreSQL or data/*.json")]
    I & D & K --> C[Claude API]
    I & K --> X[Other agents on the network]
  end
  subgraph Vercel
    B2[Browser] --> F["api/index.py, one Python function<br/>web/ + API + three canned agents"]
    F --> T[("/tmp, one copy per instance")]
  end
```

### Answers to the frontend questions

| Question | Answer |
|---|---|
| Which frontend is served locally? | `web/`, by `scripts/webapp.py`. `frontend/` runs only when started separately. |
| Which is deployed on Vercel? | `web/`. `/` and `/app` answer 200; `/overview`, a Next.js route, answers 404 (*reproduced*). |
| Which has the latest UI work? | `web/` (pull requests 14 to 16). `frontend/` was built from the interface before that. |
| Does Next.js support every workflow? | All 16 journeys exist, but 5 gaps block retiring `web/` (section 4). |
| Are its API requests compatible? | Yes, for the 9 endpoints it calls. It does not call `GET /api/admin`. |
| What is duplicated? | Score thresholds and weights, the Listing Doctor reply parser, event wording, the job graph, the receipt, CSV export. They disagree in about 20 places (section 5 and 6). |
| Does the Vercel configuration suit Next.js? | No. The project is a Python project rooted at `.`, and `vercel.json` sends every path to the Python function. |

## 2. Existing functionality

Inspector, Listing Doctor and Broker as uAgents over the Agent Chat Protocol; an execution API with idempotency keys, plan approval and cancellation; a credit ledger; role-based access with hashed keys; rate limits; audit log; dead letters; structured, redacted logs; JSON-file and PostgreSQL storage behind one interface; two web interfaces.

## 3. Completed work, with the baseline measured today

| Check | Result |
|---|---|
| `pytest -q` (files and SQLite, includes `web/` browser tests) | 299 passed |
| Storage, migration, reliability and pipeline tests on PostgreSQL 14 | 132 passed |
| `ruff check --select E9,F .` | clean |
| `frontend/`: type check, lint, build | clean |
| `frontend/`: Playwright end to end | 10 passed |

## 4. Missing functionality

| ID | Sev | File or component | Description | User impact | Recommended fix | Verify by |
|---|---|---|---|---|---|---|
| M1 | P1 | `frontend/features/administration` | `GET /api/admin` is never called: no dead letters, platform ledger or settings in use | An administrator on Next.js cannot see failed work | Add the three views | Browser test |
| M2 | P1 | `frontend/app` | Old links `/app#/…` and `/#/…` are not redirected | Every saved link breaks on the day of the switch | Redirect in the client; the server never sees the hash | Browser test |
| M3 | P1 | `frontend/hooks` | A finished run is kept in memory only | On the hosted copy a reload shows "not found" | Keep finished runs in the tab | Browser test with a forgetful server |
| M4 | P2 | `frontend/features/inspector/run-comparison.tsx` | Two tests of one agent show a score difference but never name a regression | The reason to re-test an agent is lost | Better or worse per part, name the regression | Unit and browser test |
| M5 | P2 | `frontend/components/shared/score.tsx` | "What cost it points" is absent | The score is not explained | Port it | Unit test |
| M6 | P2 | `frontend/features/developers` | The guide to adding an agent is absent | A seller cannot list an agent from the docs | Port it | Browser test |
| M7 | P3 | `frontend/` | Word-level rewrite diff, stage timing bars, analytics drill-down, keyboard shortcuts, linkable filters | Convenience | Port after the switch | Review |

## 5. Critical bugs

| ID | Sev | File or component | Description | User impact | Recommended fix | Verify by |
|---|---|---|---|---|---|---|
| B1 | **P0** | `northstar/db.py` `executions.idempotency_key` | The column holds 120 characters. The key is `agent:sender:message id`: 122 for the Inspector, 127 for the Listing Doctor, 119 for the Broker. *Reproduced* on PostgreSQL: `StringDataRightTruncation` | **On PostgreSQL, every chat message to the Inspector or Listing Doctor fails.** The tests miss it because SQLite ignores lengths and test names are short | Widen to 160, the length of the key table | PostgreSQL test with real names and address lengths |
| B2 | **P0** | `api/index.py`, production | Each Vercel instance has its own `/tmp`. *Reproduced* on the live site: of 24 reads of an execution that had just succeeded, 21 answered 404 | Reload, history, receipts and plan approval fail at random | Use PostgreSQL when configured; keep finished runs in the tab; say that the demo forgets | Two-instance test; live check after deploy |
| B3 | P1 | `frontend/lib/listing.ts:53` | The claim's own words are judged as its verdict: `Never failed a customer: verified by test` shows as "Not supported" | A true claim is called false | Judge only the verdict part | Unit test |
| B4 | P1 | `overview-page.tsx:67`, `analytics-page.tsx:89` | Ungraded scores (out of 60) are averaged with graded ones (out of 100) | Wrong averages | Graded only | Unit test |
| B5 | P1 | `features/listing-doctor/review.tsx:25` | The copied rewrite drops the address and price lines of the draft | The seller publishes a listing without its address | Keep those lines | Unit test |
| B6 | P1 | `features/agents/compare-page.tsx:44` | An ungraded 60 of 60 beats a graded 55 of 100 as "Best" | The wrong agent is recommended | Rank graded scores only | Unit test |
| B7 | P1 | `northstar/webapi.py` | An unexpected error closes the connection with no answer. *Reproduced* with the database down | "The server did not respond", nothing to quote to support, nothing in the log | Answer 500 with a reference and log it | API test |
| B8 | P2 | `lib/period.ts`, `lib/agents.ts`, `lib/format.ts`, `evaluation-form.tsx` | Days a year apart merge; "omar flyer" finds nothing; 612 s reads "612.0s"; the message count shown is wrong when messages are written automatically | Misleading | Fix each | Unit tests |

## 6. Architectural risks

| ID | Sev | File or component | Description | User impact | Recommended fix | Verify by |
|---|---|---|---|---|---|---|
| A1 | P1 | `web/`, `frontend/` | Two interfaces, the same rules written twice and already in disagreement | Different answers on different pages | Make Next.js primary; change `web/` only for bugs; retire it after approval | Migration checklist |
| A2 | P1 | `frontend/types/api.ts` | 190 lines of types copied by hand from Python | A changed field breaks pages silently | Generate from one schema, check real answers against it, detect breaking changes in CI | Contract tests |
| A3 | P2 | agents and web app | Rate limits, circuit breakers and metrics live in each process | A second copy doubles the limits | One copy per process, documented | Review |

## 7. Deployment risks

| ID | Sev | File or component | Description | User impact | Recommended fix | Verify by |
|---|---|---|---|---|---|---|
| D1 | P1 | `vercel.json`, Vercel project | Next.js cannot be deployed from the current project | The primary interface is not live | A second Vercel project rooted at `frontend/` | Preview deployment |
| D2 | P1 | `api/index.py` `origin_allowed` | Only its own address may write, so Next.js in front of it would be read-only | Every button fails with 403 | Honour `NORTHSTAR_ALLOWED_ORIGINS`, as `webapp.py` does | API test |
| D3 | P1 | Vercel | A function cannot keep agents online: a uAgent must listen for messages, and a job can outlast the 60 s limit | Real agents cannot run there | Agents, gateway and API on a host with long-running processes | Documented |
| D4 | P2 | `next.config.ts` | The server address is fixed at build time and defaults to `127.0.0.1` | A deployment without it builds, then fails everywhere | Fail the hosted build when it is missing | Build test |
| D5 | P2 | `main` | A merge deploys production at once | No pause between review and release | Document; the owner decides | Review |

## 8. Testing gaps

| ID | Sev | Component | Description | User impact | Recommended fix | Verify by |
|---|---|---|---|---|---|---|
| T1 | P1 | storage tests | Names and lengths do not match production, so B1 passed CI | Undetected outage | Real lengths; run the whole system on PostgreSQL | CI |
| T2 | P1 | `frontend/` | No unit or component tests | B3 to B6 shipped | Add them for the rules and the main components | CI |
| T3 | P2 | `frontend/tests/e2e` | 375 px and the default theme only; no 503, administration, regression or hosted-demo test | Gaps on other screens | Extend | CI |
| T4 | P2 | real agents | CI uses the offline grader. A live run needs credentials and spends money | Real behaviour not proven per release | `REQUIRES USER ACTION` | `scripts/live_check.py` |

## 9. Performance gaps

Measured with Lighthouse 13, median of three, production build on this machine with seeded demo data. Mobile uses Lighthouse's simulated slow 4G and 4x slower processor.

| Page | Perf mobile | Perf desktop | Accessibility | Best practices | SEO | LCP mobile | CLS | Blocking time mobile | Script |
|---|---|---|---|---|---|---|---|---|---|
| Next.js landing | 100 | 100 | 100 | 100 | 100 | 0.92 s | 0.000 | 51 ms | 436 KB |
| Next.js overview | **63** | 97 | 100 | 100 | 100 | **5.26 s** | 0.002 | 696 ms | 420 KB |
| Next.js marketplace | **79** | 99 | 100 | 100 | 100 | **4.00 s** | 0.002 | 352 ms | 296 KB |
| Next.js inspector | **81** | 99 | 100 | 100 | 100 | **4.22 s** | 0.002 | 250 ms | 345 KB |
| Next.js analytics | **80** | 98 | 100 | 100 | 100 | **4.72 s** | 0.002 | 194 ms | 419 KB |
| `web/` landing | 100 | 100 | 100 | 100 | 100 | 0.91 s | 0.000 | 61 ms | 28 KB |
| `web/` workspace | 95 | 100 | 100 | 100 | 60 | 2.12 s | 0.122 | 34 ms | 82 KB |

P2: the workspace pages miss the mobile target of 90 and the 2.5 s LCP target. The SEO score of 60 on the `web/` workspace is deliberate (`noindex`).

## 10. Monitoring gaps

| ID | Sev | Component | Description | User impact | Recommended fix | Verify by |
|---|---|---|---|---|---|---|
| O1 | P1 | `/api/metrics` | Counts live in each process, so with separate agents the web app reports no agent or model figures, though `DEPLOYMENT.md` tells operators to alert on them | Failures go unseen | Add figures read from storage | Test with separate processes |
| O2 | P2 | `observability.configure_otel` | Traces are exported, metrics are not: no meter provider is created | Dashboards stay empty | Create one | Unit test |
| O3 | P2 | web server | No request log, latency or request id | An incident cannot be traced | Log each API request without its content; return the id | API test |
| O4 | P2 | `frontend/` | Browser errors are reported to nobody | Broken pages go unnoticed | Send them to our own server and log them; no paid service | Browser test |

## 11. Recommended sequence

1. B1, B2, B7, D2: the backend must work on PostgreSQL before anything is put in front of it.
2. A2: one contract, with types generated from it.
3. B3 to B6, B8, with unit tests (T2).
4. M1 to M6: close the gaps that block retiring `web/`.
5. O1 to O4.
6. T3, accessibility, then performance.
7. CI, documentation, final review.

Needs the owner: creating the hosted database and the second Vercel project, a paid live run, retiring `web/`.
