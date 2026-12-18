# Product gap analysis

Taken on 2026-12-18 at commit `644ece8` (main), before the product development phase.

Each finding says how it is known. **Ran** means the behaviour was demonstrated by running the
product. **Read** means it follows from the code and was not separately demonstrated.

## Progress

Steps 0 to 3 of the plan are done. The findings below are left as they were first written.

| Finding | Now | Shown by |
|---|---|---|
| G1 | A fast test beside a 12 s one took 11.5 s; it now takes under 0.1 s | Measured on the local demo, tests |
| G2 | A reloaded page finds its run and its result | Chrome, tests |
| G3 | Cancel took 11.1 s and did nothing; it now stops the work in about 0.1 s (0.9 s as seen on the page) | Measured, Chrome, tests |
| G4 | The page and `POST /api/executions` with a key start one run. `/api/ask`, which has no key, still runs twice | Tests |
| G5 | Work continues and is stored however long it takes; `/api/ask` stops waiting at 150 s and gives the id | Read |
| G6 | A held plan is `awaiting_approval`, and its answer continues the same execution | Tests |
| G7, G8 | Results are joined by id; the reason for each hire is stored and shown | Tests |
| V4 | One HTTP layer and one set of tool handlers serve both servers | Read |

An axe scan (WCAG 2.2 AA rules) of the new job form, a waiting job, a finished job and the Developers
page, on desktop and phone widths in light and dark, finds no violations. No screen reader was used.

Left over: the gateway still has the old blocking `/ask` route. The web app no longer uses it.

## Summary

The three agents, the scoring, the budget rules and the pages work. The weak part is what sits
between the browser and the agents: one blocking request that nothing can resume, cancel or run
beside another. Most missing product features depend on fixing that first.

The five findings that matter most:

1. One slow request blocks every other user of the same tool (G1).
2. Refreshing the page loses the result of work that is still running (G2).
3. Sending the same job twice runs it, and charges for it, twice (G4).
4. The hosted demo disagrees with itself from one request to the next (V1).
5. The hosted demo gave every visitor's network address and request text to the others (V2,
   fixed with this document; live only once merged and deployed).

## 1. Existing capabilities (verified)

| Area | What works | Known from |
|---|---|---|
| Inspector | Runs 1 to 5, cases 1 to 3, four-part score, capped score for wrong answers, history, trend line | Ran |
| Listing Doctor | Rewrite, claim table, numbered versions on the server | Ran earlier today |
| Broker | Plan, budget limit, dependencies, retry, replacement agent, quality check, receipt, credit ledger | Ran |
| Plan approval | Offered when asked for, single use, expires after 15 minutes, owner checked | Ran |
| Storage | Files or PostgreSQL behind one interface, 11 tables, one migration | Tests; PostgreSQL run earlier today and in CI |
| Web app | Overview, marketplace, agents, profile, compare, three workspaces, analytics, developers, administration | Ran |
| Access control | Roles and keys, when configured | Tests |
| Checks | 177 tests pass; lint clean | Ran for this audit |

## 2. Broken or disconnected workflows

| # | Severity | Finding | Evidence |
|---|---|---|---|
| G1 | High | **Requests to one tool run one at a time for everybody.** The gateway holds a lock per agent until it answers. | Ran: a test that takes under 0.1 s alone took 11.5 s when another user's 12 s test started first |
| G2 | High | **A refresh loses running work.** The result lives only in page memory. The server finishes and records the run, but the page never shows it and the form is emptied. | Ran in Chrome |
| G3 | High | **Cancel cannot work from the web.** The cancel message waits behind the same lock, so it arrives after the work ends. The `job:cancel` permission is defined and never checked. | Ran: cancel took 11.1 s and answered "nothing running" |
| G4 | High | **A double submit runs twice.** Duplicate protection is keyed on the chat message id, and each web request gets a new one. | Ran: 2 executions, 2 jobs |
| G5 | High | **Long requests are cut off.** The web path gives up after 150 s. Five runs against a silent agent take 300 s at the 60 s default. The late answer is discarded. | Read |
| G6 | Medium | **A plan waiting for approval is recorded as "succeeded".** The `awaiting_approval` state exists and is never set. The approved run is a separate execution with no link to the plan. | Ran |
| G7 | Medium | **The page finds its own job by time, not by id.** Two people starting jobs together can be shown each other's result. | Read |
| G8 | Medium | **Why an agent was chosen is thrown away.** The plan has a reason and dependencies per step; the job record stores neither. "Why these agents" shows score and price only. | Read |

## 3. Incomplete capabilities

| Area | Has | Lacks |
|---|---|---|
| Inspector | History, per-case numbers, Markdown/JSON/CSV export | Stored replies (so no side-by-side comparison), run comparison, regression detection, your own multi-case suites, server-side suites (they live in one browser) |
| Listing Doctor | Versions, claim labels | Structured versions in the page (text only), approve, rollback, history across browsers |
| Broker | Receipt, ledger, live steps while the page stays open | Plan step before hiring by default, resume, cancel, link between plan and run |
| Marketplace | Search, status, price, sort, paging, compare | Agent version, success rate in real jobs, capability filter, availability |
| Analytics | Volume, success, duration, spend, verdicts | Filter by agent, failure categories, stored model cost, drill-down links |
| Administration | Audit log, role table | Dead letters (stored, never shown), full ledger, storage and agent health, configuration view |
| Developers | Formats, endpoints, one curl example | Response examples, error codes, Python example, registration steps |

## 4. Missing backend functionality

- Start a request and get an id back at once; read its status, steps and result later; cancel it.
- A stored result on the execution. Today only its state, steps and error are kept.
- A client-supplied key so a retry returns the first run.
- Stored replies for each test message, with a retention limit.
- Test suites, listing approval state and rollback.
- Stored model usage. Tokens and cost are counted in each process and reset on restart, and the
  web app cannot see the counts of agents running as separate processes.
- Filters and paging on executions, audit and history. The page works from the latest 100
  executions, so totals on Overview and Analytics are wrong once there are more.
- Registering an agent through the API. `upsert_agent` exists and only the import script uses it.

## 5. Missing frontend functionality

- A page per execution with its own address, so it can be reopened, shared and refreshed.
- Drafts that survive a refresh.
- Plan review as a step: agents, reasons, cost, approve.
- Side-by-side replies and run comparison.
- Drill-down from every chart and total to the records behind it.
- "Name this suite" uses a browser prompt, not the product's own dialog.

## 6. Data architecture

| # | Finding |
|---|---|
| D1 | `executions` has no result, no parent and no link to its job, plan or scorecard except through ids inside JSON. |
| D2 | Scorecards are one JSON document each, with no table for individual test runs. |
| D3 | Agents have no version, so a score cannot be tied to the version that earned it. |
| D4 | Jobs name the hired agents but do not store their addresses. Renaming an agent detaches its history. |
| D5 | Approvals are kept in the duplicate-request table as text, so they cannot be listed. |
| D6 | No table has an organisation column. One owner per record is enough for now; new tables should carry the owner. |

## 7. Vercel integration

| # | Severity | Finding | Evidence |
|---|---|---|---|
| V1 | High | Each serverless copy has its own temporary storage. | Ran: 24 reads at the same moment returned 0, 1 or 2 jobs |
| V2 | High | `/api/data` returned every stored job to every visitor, with the visitor's network address, request and answer. | Ran: 38 of 38 jobs returned carried an address. **Fixed in this change** |
| V3 | High | It never reaches the real agents. Sample agents are functions in `api/index.py`. The page is labelled "Demo data". | Read |
| V4 | Medium | Routing, validation, headers and the demo data are written twice, in `api/index.py` and `scripts/webapp.py`. The two already differ: V2 was correct in one and wrong in the other. | Read |
| V5 | Medium | An approval can land on a copy that never saw the plan. | Read (follows from V1) |

## 8. Performance

- G1 is the main limit. It is a queue, not slow code.
- Every `/api/data` poll (8 s per open tab) returns all scorecards and up to 200 jobs with full answers.
- `/api/history` makes one storage read per agent.
- Static files are sent with `no-store`, so each visit downloads them again. The local server does not compress.
- File storage rewrites the whole collection on every change. It suits demos, not production.
- No load test has been run. No throughput figure is claimed anywhere.

## 9. Testing gaps

- No automated browser tests. Checks so far were scripts run by hand.
- The hosted handler had no tests at all, which is how V2 went unnoticed. This change adds the first.
- Not covered: refresh during a run, two web users at once, a database restart while the app is
  running, approval in the browser, exports, upgrade from existing data for the next migration.
- No screen reader has been used.

## 10. Plan, in priority order

The app must run, with all tests passing, after every step. Steps 0 to 3 are done.

| Step | Work | Closes | Needs a decision |
|---|---|---|---|
| 0 | Stop the hosted demo exposing visitors (this change) | V2 | Merge |
| 1 | **Execution API.** `POST /api/executions` returns an id at once; status, steps, result and cancel by id; duplicate key; stored result; correct approval state; parallel requests per agent. `/api/ask` keeps working. Migration `0002`. | G1 to G7, D1 | No |
| 2 | **Broker as a page per execution:** requirement, plan with reasons, approve, live steps, result, receipt. Survives refresh. | G2, G6, G8, D4 | No |
| 3 | **One shared HTTP layer** used by both servers, so rules exist once | V4 | No |
| 4 | **Inspector evidence:** store replies, compare runs, flag regressions, server-side suites | D2, section 3 | No |
| 5 | **Listing Doctor:** structured versions, approve, rollback | section 3 | No |
| 6 | **Overview, analytics, admin:** totals computed by the server, stored model cost, filters, drill-downs, dead letters | section 4 | No |
| 7 | **Marketplace and developers:** version, job record, registration, examples, error codes | D3, section 3 | No |
| 8 | **Persistent backend:** containers for the agents and web API, PostgreSQL, Vercel forwarding to it, demo mode kept separate and labelled | V1, V3, V5 | **Yes: where to host it** |
| 9 | Automated browser tests, database restart test, accessibility pass, load measurement | section 9 | No |

Step 1 comes first because steps 2, 4 and 8 all need it. Redis is not needed while one copy of
each process runs; add it only when there are several.

Step 1 changes how the gateway matches a reply to a request. The chat protocol carries no
"in reply to" field, so two questions to one agent cannot be told apart by sender. The plan is for
the web app to submit work to our own agents by execution id and read the result from storage,
leaving the chat path unchanged for everyone else.

## 11. Security backlog (postponed by the brief)

Not being built in this phase, and still required before real users:

- Sign-in for people, single sign-on, organisations and per-organisation permissions.
- Access keys that expire and can be managed without a shell.
- Rate limits shared between processes.
- Saved listing versions can be read by anyone who knows the agent's address. Approve and
  rollback (step 5) must check the owner.
- Open advisories in `ecdsa` and `pynacl`, both pinned by uAgents.
- Penetration test.
- Retention and deletion rules for stored replies (step 4) and visitor identifiers.
