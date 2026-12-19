# Next.js migration audit

Written on 18 December 2026 against `main` at `393e887`. It describes the interface in `web/`, what depends on it, and how `frontend/` replaces its functions without changing the backend.

Nothing in `web/`, `northstar/`, `scripts/` or `api/` was changed. Both interfaces run against the same server.

## 1. Existing frontend architecture

- Plain JavaScript modules in `web/assets/`, with no framework and no build step: `core.js` (requests, state, shared widgets), `app.js` (shell and hash router), and `pages-agents.js`, `pages-tools.js`, `pages-broker.js`, `pages-admin.js`.
- One HTML page, `web/index.html`. Pages are hash routes such as `#/agents`.
- `northstar/webapi.py` serves the files itself and sets the security headers.
- State lives in module variables, with drafts, the current run and the access key in browser storage.

## 2. Pages

| Existing page | New route |
|---|---|
| none | `/`, `/pricing`, `/documentation` |
| Overview | `/overview` |
| Marketplace | `/marketplace` |
| Agents, agent profile, comparison | `/agents`, `/agents/[address]`, `/agents/compare` |
| Inspector: new, history, suites, method | `/inspector`, `?tab=history`, `?tab=suites`, `?tab=method` |
| none | `/inspector?tab=compare`, two evaluations side by side |
| Listing Doctor, history | `/listing-doctor`, `?tab=history` |
| Broker, receipts, executions, job | `/broker`, `?tab=receipts`, `?tab=executions`, `/broker/jobs/[id]` |
| Analytics | `/analytics` |
| Developers | `/developers` |
| Administration | `/administration`, `?tab=registry`, `?tab=executions`, `?tab=access`, `?tab=audit` |

## 3. API endpoints

All are existing endpoints. None was added or changed.

| Endpoint | Permission | Used for |
|---|---|---|
| `GET /healthz` | none | Health in Administration |
| `GET /api/data` | `data:read` | Registry, scorecards, receipts, role, samples |
| `POST /api/executions` | `agent:ask` | Every tool run |
| `GET /api/executions`, `GET /api/executions/{id}` | `data:read` | Lists, job page, progress |
| `POST /api/executions/{id}/approve`, `/reject` | `agent:ask` | Answering a plan |
| `POST /api/executions/{id}/cancel` | `job:cancel` | Stopping a run |
| `GET /api/history` | `data:read` | Past evaluations |
| `GET /api/metrics` | `metrics:read` | Usage, timings, model cost |
| `GET /api/audit` | `audit:read` | Audit log |
| `POST /api/ask` | `agent:ask` | Not used. The execution API replaced it; it is still documented for developers. |

Errors arrive as `{ok: false, reply, seconds}` with 400, 401, 403, 404, 409, 413, 429 or 503. `lib/api/client.ts` turns each one into an `ApiError` that carries the status and the server's own message.

## 4. Backend dependencies

- **Origin check.** Writes are refused unless the `Origin` header matches the server or is in `NORTHSTAR_ALLOWED_ORIGINS`. The new app's address must be listed there.
- **No CORS.** The browser therefore calls the Next server, which passes requests on.
- **Content type.** Writes must send exactly `application/json`.
- **Access keys.** Optional bearer keys with the roles viewer, operator and admin. The server decides; the interface only hides what a role cannot use.
- **Progress** comes from polling an execution. There is no streaming endpoint.
- **Reply format.** The Listing Doctor answers in light Markdown, which `lib/listing.ts` reads. If it cannot, the full reply is shown.

## 5. User workflows

1. Test an agent, read the evidence, compare it with an earlier test or another agent.
2. Paste a listing, get a rewrite, see which claims a test supports, copy it.
3. Describe a job and a budget, review the plan, approve or reject it, follow the steps, read the result and the receipt.
4. Cancel a job part way, or reuse an old one as a new job.
5. Find an agent by capability, price or score, and compare two or three.
6. Check failures, speed and spending over a period.
7. As an administrator, check health, roles and the audit log.

## 6. Functionality to preserve

| Function | State in `frontend/` |
|---|---|
| Scores split into measured and AI-judged parts, with evidence, flags and test cases | Migrated |
| Verdict thresholds, "Quality not graded" | Migrated |
| Exports: Markdown, JSON, CSV, print | Migrated |
| Saved suites | Migrated. Kept per browser, so suites saved in the old interface do not carry over. |
| Example buttons that fill in each form | Migrated |
| Drafts and runs that survive a reload | Migrated |
| Plan approval, rejection, expiry time, owner-only answers | Migrated |
| Job graph, steps, credit ledger, stand-in agents | Migrated |
| Cancel with confirmation, use as a new job | Migrated |
| Notifications when a run ends | Migrated |
| Sign-in with an access key, role-aware controls | Migrated |
| Audit search and export, role table | Migrated |

## 7. Proposed migration architecture

- Next.js 16 App Router, React 19, strict TypeScript, Tailwind 4, shadcn/ui on Base UI, Lucide, TanStack Query, Zustand, React Hook Form, Zod, Recharts, Playwright.
- Route files are thin. Each reads its parameters and renders one component from `features/`.
- Server data lives only in TanStack Query. Zustand holds preferences, drafts and which run is current.
- Requests go through one typed client. Reads are retried; a start is repeated only with the same request key, so it cannot run twice.
- Cache Components is off. Every workspace page shows data that depends on the person's key and is fetched in the browser, so there is nothing to prerender.
- Colour has meaning: blue was measured by code, violet was judged by AI, green succeeded, amber is waiting, red failed. Navy is the brand.

Suggested order from here: review this branch, run both interfaces side by side, decide on hosting, then retire `web/`.

## 8. Risks

| Risk | Handling |
|---|---|
| Two interfaces drift apart | Decide whether `frontend/` replaces `web/`, then remove one. |
| A second landing page and design pass exists on `feat/ui-ux-transformation` | The two overlap. Pick one before merging either. |
| The hosted demo (`api/index.py`) accepts writes only from its own address | Using this app with it would be read-only. It is not deployed anywhere yet. |
| `NORTHSTAR_API_URL` is fixed at build time | Documented. Build once per environment. |
| `types/api.ts` is written by hand | A change to the server's replies can go unnoticed. The end-to-end tests cover the main paths. |
| A change on either side breaks the other | The `frontend` job in CI builds the app and runs its tests against the real server on every pull request. |

## What the backend does not support

These were in the brief. The interface says so rather than inventing data.

- **Agent versions.** Not recorded. The profile says so, and test history is shown instead.
- **Categories.** Listings have none. They are guessed from the listing's words and labelled as such.
- **Choosing agents by hand.** The Broker picks. A person can approve or reject its plan.
- **Editing the registry, users or keys.** Done in files or a shell. Administration explains how.
- **Stored replies.** Evaluations keep scores and evidence, not the replies.
- **Cost over time.** Model cost is counted per server process since it started. It is hidden until a real call is made.
- **Billing.** There are no paid plans, and the pricing page says so.

## What remains

- Deployment of `frontend/`.
- Live updates without polling, which needs a streaming endpoint.
- Testing in Safari and Firefox, and with a screen reader.
