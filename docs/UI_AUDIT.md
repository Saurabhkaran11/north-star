# North Star web app: UI audit

Written before the redesign, from `web/index.html` (855 lines, one file) and the server in
`scripts/webapp.py`. The "After" section at the end is filled in once the work is done.

## What existed

One HTML file with inline CSS and JavaScript, served by a Python standard-library server.
No build step, no framework, no dependencies beyond one web font.

| Screen | Route | What it did |
|---|---|---|
| Try it | `#/` | Marketing hero, then a three-tab workbench (Test an agent, Fix a listing, Hire for a job) with a result panel, then "How a test works" |
| The list | `#/list` | Every tested agent, best first, with a verdict filter and expandable rows |
| Receipts | `#/receipts` | One torn-edge receipt per Broker job |
| How scoring works | `#/scoring` | The 30/15/40/15 rubric and the three verdict bands |
| Footer | every screen | The three agents' addresses with copy buttons |

API calls: `GET api/data` every 4 seconds, `POST api/ask` for each tool. An access-key form
appears when the server answers 401 or 403; the key is kept in `sessionStorage`.

Functionality to preserve: the three tools and their sample buttons, the scorecard row
(two ticks, verdict, score, four-part bar, expandable evidence), the verdict filter, the
receipts, the scoring rules, agent addresses with copy, the demo/live indicator, key
sign-in, safe rendering of agent replies (text nodes only, a small Markdown subset built as
DOM), light and dark colour schemes, reduced-motion support, focus moved to the heading on
navigation.

## Problems found

### Information architecture
1. The home screen is a landing page. A returning operator has to scroll past a hero to reach
   the tools, and there is nowhere that says what is happening now.
2. Three tools share one panel and one result area. Starting a second task discards the first
   result, and a result is lost on navigation.
3. The server already records executions, an audit log, metrics, model cost, a credit ledger,
   scorecard history and roles. None of it is visible. `api/executions`, `api/metrics` and
   `api/audit` have no screen.
4. The registry (who can be hired, their price, creator and capability) is not shown anywhere;
   `api/data` only returned names.
5. No agent has a page of its own. Evidence lives inside an expandable row, so it cannot be
   linked to, compared or exported.
6. No search, no sorting, no pagination. The list renders every agent.

### Usability
7. Errors are a red sentence in the result panel. The message for a dropped connection tells a
   hosted user to run a Python script.
8. The Inspector supports `runs:`, `cases:` and writing its own test prompts, and the Broker
   supports plan approval. The forms expose none of these.
9. The Listing Doctor's answer is shown as one block of text. Which lines come from a real test
   and which are the model's suggestions is not distinguished.
10. A Broker result shows the receipt but not why agents were chosen or dropped in a form that
    can be scanned, and nothing while it runs beyond a timer.
11. Polling runs every 4 seconds for ever, including in a background tab.

### Accessibility
12. Navigation has four links and no skip link.
13. The result region is `aria-live="polite"` on a container that is fully replaced, so a long
    scorecard is read out in full on every change.
14. The filter is radio buttons hidden with `opacity: 0`; they work, but the count inside each
    pill is read before the label.
15. Part bars carry their meaning in a `title` attribute only (not available to touch or
    keyboard users). The numbers are in the expanded detail, which is fine, but collapsed rows
    are bars alone.
16. Colour contrast, focus rings and reduced motion were already handled well and are kept.

### Responsive
17. Two breakpoints (52rem and 34rem). Tables inside agent replies overflow on a phone.
18. The tab strip wraps to three full-width rows on narrow screens and pushes the form down.

### Engineering
19. One 855-line file mixes tokens, components, rendering, routing and data access.
20. Styles are written per screen, so the same button, field and card are defined several times.
21. The Content-Security-Policy allows inline scripts because the script is inline.

## Missing enterprise workflows (backend support in brackets)

- Operational overview (executions, scorecards, jobs: available)
- Marketplace with price, creator and capability (registry: available, not exposed)
- Agent profile, history and comparison (scorecard history: available, not exposed)
- Evaluation history and export (available)
- Execution timeline and credit ledger for a job (events and ledger: available, not exposed)
- Analytics over time (derivable from the above)
- Audit log, usage and role view (available to admins)
- User management, key management, billing, workspace settings (no API: keys are issued by a
  command-line script; there is nothing to manage from the browser)
- Side-by-side replies from a test (replies are not stored in a scorecard)
- Task dependencies in a finished job (the plan's "needs first" is in the approval text only)
- Choosing agents by hand for a job (the Broker chooses; there is no API to override)

---

# After: what was built (18 Dec 2026)

Screenshots are in `docs/screenshots/ui/`. Everything below was checked in a browser against
`python scripts/webapp.py --demo` and against the hosted handler (`api/index.py`) run locally.

## Design system (`web/assets/app.css`)

- **Identity kept:** slate and indigo, one amber four-point star, Bricolage Grotesque, flat
  surfaces, the two-tick mark and four-part score bar, torn-edge receipts.
- **Tokens:** spacing scale (`--s1`…`--s8`), type scale (`--t-xs`…`--t-3xl`), radii, and
  semantic colours (`--pass`, `--warn`, `--fail`, each with a tint and a text colour) for
  light and dark. Dark follows the system or the account menu's choice.
- **Layout:** dark sidebar, light workspace, 1px borders with one faint shadow. No gradients.
- **Components:** buttons (primary, default, quiet, small, disabled, busy), cards, stat tiles,
  sortable and paged tables, tabs, segmented control, filter chips, search field, select,
  checkbox, status badges (glyph and words, never colour alone), tags, modal dialog, popover
  menu, toasts, skeletons, empty states, error states with retry, inline field validation,
  progress indicator, timeline, job graph, budget meter, line / stacked-bar / horizontal-bar /
  sparkline charts with text alternatives.

## Architecture

Build-free ES modules; no framework, no Node toolchain, nothing new to deploy. The repo is
Python with a hand-written server, so a bundler would have added infrastructure for no gain.

| File | Role |
|---|---|
| `web/index.html` | Shell markup only (skip link, sidebar, top bar, main, toast region) |
| `web/assets/core.js` | DOM builder, API client, store, formatters, every shared component, charts |
| `web/assets/app.js` | Navigation, hash router, search palette, notifications, account menu, sign-in, polling |
| `web/assets/pages-agents.js` | Overview, Marketplace, Agents, agent profile, comparison |
| `web/assets/pages-tools.js` | Inspector, Listing Doctor, Broker workspaces |
| `web/assets/pages-admin.js` | Analytics, Developers, Administration |

- **One API client** with typed errors; **one store** with a small per-endpoint cache.
- **Controlled fetching:** `/api/data` is polled every 8 s (was 4 s) and only while the tab is
  visible; the page redraws only when the response text changed. Other endpoints are fetched
  when a page needs them and reused for 8 s.
- **Secure rendering:** agent text is only ever inserted as text nodes. No script uses
  `innerHTML` or `eval` (a test enforces it). The Content-Security-Policy now says
  `script-src 'self'`: inline scripts no longer run at all.
- **Typing is never interrupted:** a redraw waits while a text field has focus.

### Server changes (read-only additions; no agent or Broker logic touched)

- `GET /assets/*` serves files from `web/assets` by exact name match against the directory.
- `/api/data` also returns `registry`, the caller's `permissions`, and (admins only) `roles`.
- `GET /api/history` (needs `data:read`): up to 20 past scorecards per agent.
- `GET /api/executions/<id>` (or the older `/api/execution?id=`; owner or admin, otherwise 404): steps and credit ledger.
- The hosted handler got the same routes, as the `operator` role.

## New functionality

| Area | What you can now do | Data source |
|---|---|---|
| Shell | Collapsible sidebar, breadcrumbs, Ctrl/⌘K search over pages, agents and jobs, notifications, account menu with theme and sign-out, mobile drawer | derived from `/api/data`, `/api/executions` |
| Overview | Seven totals, reliability trend, executions per day, recent activity, top agents, period filter | scorecards, history, executions, jobs |
| Marketplace | Search, status filter, max price, sort, paging, tags, score, price, history sparkline, last verified | registry joined with scorecards |
| Agents | Every known agent, verdict chips, search, profile page, compare two or three side by side | scorecards, history, jobs |
| Inspector | Runs (1–5), auto-written test cases (1–3), evidence for every point, per-case table, history of all tests, saved suites, Markdown / JSON / CSV export, print | `/api/ask`, `/api/history` |
| Listing Doctor | Before / after, claim-by-claim table, confidence, "AI suggestion" vs "Based on an Inspector test" labels, session history, saved versions | `/api/ask` |
| Broker | Job graph, why-these-agents table, budget meter with reserved and consumed credits, live steps while running, retries and replacements, approve / reject buttons when a plan needs approval, receipt export, executions list with detail | `/api/ask`, `/api/executions`, `/api/execution` |
| Analytics | Success rate, durations, verdict mix, spend by agent, model usage (admins) | executions, history, jobs, `/api/metrics` |
| Developers | Addresses, message formats, HTTP endpoints with your access to each, a curl example | static plus `/api/data` |
| Administration | Role matrix, usage by agent, searchable audit log with CSV export | `/api/data`, `/api/metrics`, `/api/audit` |

## Preserved functionality

All three tools and their sample buttons; scorecards with ticks, score and four-part bar;
verdict filter; receipts with struck-through failed hires; scoring rules; agent addresses with
copy; demo / live indicator; access-key sign-in (tab-only storage); safe Markdown rendering of
replies; dark mode; reduced motion; print styles. Old links (`#list`, `#receipts`) land on Overview.

## Test results

- `pytest`: **174 passed** (169 before, 5 added for the new routes, permissions and the
  no-HTML-parsing rule). CI's lint rule set (`ruff check --select E9,F .`) passes.
- **Workflows in a browser:** Inspector (all three samples), Listing Doctor and Broker ran end
  to end in the local demo and in the hosted handler, with no console or page errors. Key
  sign-in, a rejected key, sign-out and a viewer's disabled buttons were checked too.
  **Not exercised:** the approve / reject buttons, live agents with real Claude, and exports.
- **Accessibility:** a scripted in-page check of 17 routes in light and dark (34 runs) for
  accessible names, form labels, duplicate ids, heading order, table captions, landmarks, text
  contrast (4.5:1, 3:1 large) and 24 px targets. It found targets under 24 px and a heading
  jump in empty states; both were fixed and a full re-run reported nothing. Keyboard checks:
  skip link, drawer opens and Escape returns focus to its button, search palette with arrow
  keys and Enter, focus moves to the page title on navigation, sorting keeps focus (paging is written
  the same way but the demo has too few rows to exercise it),
  validation focuses the first invalid field. **Not done:** axe-core was not run (loading it into the page
  was blocked by a permission check; the script above is hand-written and covers less), and no
  screen reader was used. Treat WCAG 2.2 AA as a target met on the points
  listed, not as a certified result.
- **Responsive:** 15 routes each at 820 px and 390 px: no horizontal page overflow; wide tables
  scroll inside their own frame; the sidebar becomes a drawer below 832 px.
- **Performance (local, uncompressed):** 10 requests and 172 KB for first load, first paint at
  about 56 ms, 2 polls in 17 s. Measured on loopback, so real-network numbers will be higher.
  The server does not compress responses.

## Remaining gaps (honest list)

1. **Side-by-side responses:** reply text is not stored with a scorecard, so it cannot be shown.
   The UI says so where the comparison would be.
2. **Job dependencies:** finished job records hold hires but no dependency edges, so the graph
   shows need → hires → merged result, not a true dependency graph.
3. **Manual agent selection:** the Broker chooses; there is no override API, so no control.
4. **User and key management, billing, workspaces, SSO:** no API. Administration explains the
   manual key process instead of showing buttons that would do nothing.
5. **Saved suites and Listing Doctor history** live in the browser only, and are labelled so.
6. **Categories:** the registry has none. Tags are words taken from each listing's own text.
7. **"Verified"** means one thing: a fully graded test that scored 70 or more.
8. **Metrics** are per process and reset on restart; in live mode the agents count their own.
9. **Hosted demo** runs as `operator` with sample agents and an offline grader unless a key is
   set, and is labelled "Demo data" on every page.
10. **No automated front-end tests** beyond the server-side ones; browser checks were scripted
    by hand for this pass.
11. A polished UI is not enterprise readiness. Storage, auth and operations limits are in
    `docs/AUDIT.md` and `docs/DEPLOYMENT.md`.
