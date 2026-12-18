# UI and UX transformation plan

Written 2026-12-18 at `e6dce30` (main), before any interface change. The earlier redesign is
recorded in [UI_AUDIT.md](UI_AUDIT.md); this plan starts from what that left.

How the audit was done: every file in `web/` and both servers were read, the demo was started
and filled with real runs (four evaluations, one rewrite, one finished job, one plan waiting
for approval), and 19 routes were opened in Chromium in light and dark at 1440, 1280, 1024,
768, 390 and 375 px, with axe-core on each.

## 1. Where the interface stands

### What is already good, and must not regress

| Check | Baseline |
|---|---|
| axe-core (WCAG 2.2 AA and best practice), 19 routes, both themes | 0 violations |
| Horizontal page overflow, 19 routes, five narrower widths | none |
| Console errors from the app | none |
| Server tests | 213 pass |
| Lighthouse mobile: performance, accessibility, best practices, SEO | 91, 100, 100, 90 |
| Lighthouse desktop | 100, 100, 100, 90 |
| Mobile largest contentful paint, layout shift | 2.9 s, 0.109 |

So this is not a rescue of broken pages. The gaps are the missing front door, the visual
quality, the information hierarchy, and depth in the workspaces.

### What is wrong

| # | Where | Finding |
|---|---|---|
| 1 | Site | **No public page.** `/` opens the internal Overview. Nothing explains the product. |
| 2 | Every page | A yellow "Demo data" banner is the first and loudest thing on all pages. |
| 3 | Overview | Seven equal tiles, no hierarchy, nothing is clickable. No latency, no availability, no agent health. |
| 4 | Overview, Analytics, Profile | Charts group by day, so a new workspace shows half-empty cards saying "a trend needs two". No hover detail. |
| 5 | Marketplace | The table is cut off at 1440 px ("Last verifie"). No capability or availability filter, no card view. |
| 6 | Sparkline | A flat run of 100s draws as a stray line above the row. |
| 7 | Profile | Claims made by the creator and results measured by the Inspector look the same. |
| 8 | Inspector | The result pane is an empty box until a run ends. Two past runs cannot be compared, and a fall in score is not pointed out. |
| 9 | Scoring copy | "15 points for each test message" is only true for two runs. The marks are a share of however many were sent. |
| 10 | Listing Doctor | Before and after are two blocks of text; what changed is not marked. |
| 11 | Broker job | The graph draws dotted stubs, not edges, and ignores the recorded dependencies. The page is one long column. |
| 12 | Developers | One curl example. No Python or JavaScript, no response example, no error codes, no highlighting. |
| 13 | Administration | Times wrap onto two lines. No platform health. Stored dead letters are never shown. |
| 14 | Colour | Blue means success, primary action and link at once. |
| 15 | Navigation | Nine links in one flat list. No help, no theme control in view, one shortcut. |
| 16 | Delivery | Nothing is cached or compressed; the font comes from another origin. `HEAD /` answers 501 on the live site, which fails link checkers and uptime monitors. |

## 2. What exists and is kept

Overview; Marketplace; Agents (list, profile, compare up to three); Inspector (run, history,
saved suites, method, Markdown, JSON and CSV export, print); Listing Doctor (rewrite, session
history, stored versions); Broker (job, plan approval, cancel, live steps, ledger, receipts,
executions); Analytics; Developers; Administration (roles, usage, audit log, CSV); search
(Ctrl/⌘ K); notifications; theme; key sign-in; drafts and runs that survive a reload; job
addresses that can be shared.

No API contract, agent behaviour, scoring or budget rule changes.

## 3. Design direction

**Idea: every mark on the page says where it came from.** North Star's product is evidence, so
the visual language separates kinds of evidence:

- **Blue** is measured by code, and is the colour of action.
- **Violet** is written or judged by a language model. It is used nowhere else.
- **Green, amber, red** are outcomes only: delivered, waiting or doubtful, failed.
- **Navy** is the brand surface: the sidebar and the opening of the public page.
- The **gold star** appears only in the mark.

Colour is never alone. Outcomes carry a glyph and words. Blue and violet sit too close for some
readers (measured: 2.2 apart where 8 is needed), so a judged bar is also hatched.

| Token | Light | Dark |
|---|---|---|
| Page, surface, sunken | `#F6F8FB` `#FFFFFF` `#EEF2F7` | `#0A1122` `#111A2E` `#17223A` |
| Text, muted | `#0E1730` `#55627A` | `#EDF1F8` `#9AA8BF` |
| Action | `#2460F5` | `#6C9BFF` |
| Model | `#7C4DEB` | `#9A72F5` |
| Chart success, failure | `#18A572` `#BE1931` | `#2DB584` `#D63447` |
| Brand navy | `#0B1530` | `#070D1B` |

**Type:** Geist for everything, Geist Mono only for addresses, code and identifiers. Both are
served from this site. Scale 12, 13, 14, 16, 18, 22, 28, 40, 64.
**Space:** 4 px steps. **Corners:** 6 px controls, 10 px panels, none on rows and dividers.
**Borders before shadows;** shadows only on things that float.

**Signature:** the execution graph. One component draws a job from its recorded plan and steps,
with real dependency edges. The public page and the Broker use the same code, so what a visitor
sees is what they get.

## 4. Pages

| Page | Change |
|---|---|
| Public page (new, `/`) | Ten sections from the brief. The hero replays a recorded run in which one of three agents delivers and only that one is paid. Live registry when readable, labelled sample otherwise. |
| App (`/app`) | The workspace moves here. Old `/#/…` links are forwarded. |
| Overview | One metric strip grouped by agents, executions and cost, each linked to its records; run history bars; agent health; activity. |
| Marketplace | Cards and table, filter rail (capability, verdict, answering, price), paging, compare tray. |
| Agents and profile | "Stated by the creator" and "Measured by the Inspector" separated; activity; reply time. |
| Compare | Grouped rows, score bars, clear lead marked. |
| Inspector | Guided empty state, plan of the run, change against the previous test, compare two past runs. |
| Listing Doctor | Word-level changes marked, reasons beside them, claim table. |
| Broker | Wide graph with edges, live timeline with durations, side panel for budget and facts. |
| Analytics | Filters by period and tool, buckets that fit the data, hover detail, links to records, a table behind every chart. |
| Developers | Sections with their own navigation, Python, JavaScript and curl, responses, errors, highlighting. |
| Administration | Health, execution states, ledger, dead letters, audit. |

## 5. Components

Kept and restyled: button, input, select, checkbox, segmented control, chips, tabs, modal,
popover, badge, table with sort and paging, toast, skeleton, empty state, error state, timeline,
meter, receipt, command palette.
New: tooltip, metric strip, drawer, code block, chart frame with hover and table view, run
history bars, execution graph, provenance label, diff, compare tray, pagination.

## 6. Responsive and accessibility work

- Filters move into a disclosure and tables scroll in their own frame on small screens.
- The graph becomes a vertical list with the same content.
- Touch targets at least 24 px, main controls 40 px.
- Single-key shortcuts can be switched off (WCAG 2.1.4).
- Charts are reachable by keyboard and have a table.
- Nothing depends on hover. Reduced motion removes all movement.

## 7. Not supported by the server, so not shown as working

Agent versions, categories set by creators, stored replies and so side-by-side answers,
choosing agents by hand, approving or rolling back a listing, editing users, keys or
settings, billing, pricing plans, sign-up, stored cost over time. Where a visitor would look for one of these the page says so in one line.

## 8. Phases

1. This plan. 2. Public page. 3. Design system. 4. Shell. 5. Overview, Marketplace.
6. Profiles, comparison. 7. Inspector. 8. Listing Doctor. 9. Broker. 10. Analytics,
Developers. 11. Administration. 12. Responsive and accessible interactions.
13. Browser tests. 14. QA report. Each is tested, committed and pushed before the next.

Work happens on `feat/ui-ux-transformation`, because `main` deploys to the live site and
earlier work reached it through pull requests.

Server changes are limited to what the interface needs: serving the two pages and fonts,
`HEAD`, caching and compression, and a read-only list of dead letters for administrators.

## 9. Done means

- Every route: no axe violation, no overflow at six widths, no console error, both themes.
- Every link resolves and every button does something, checked by a test.
- Every feature in section 2 still works, checked by a test.
- Lighthouse, public page: performance 90, accessibility 95, best practices 95, SEO 95 or more.
- Server tests still pass; results and limits are reported in `UI_UX_QA_REPORT.md`.
