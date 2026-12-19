# North Star UI and UX: QA report

Checked on 18 December 2026, on branch `feat/ui-ux-transformation`, in Chromium on macOS, against the
local demo server (`scripts/webapp.py --demo`). The demo runs the real Inspector, Listing Doctor and
Broker with three sample agents. Language model answers come from the offline stand-in, not a live model.

## Summary

| Check | Result |
|---|---|
| All tests | 299 passed: 215 server tests and 84 browser tests |
| Automated accessibility rules (axe, WCAG 2.2 A and AA, plus best practices) | No violations on 29 pages, in light and dark, desktop and phone |
| Page overflow at 1440, 1280, 1024, 768, 390, 375 and 320 px | None |
| Links and buttons | Every link opens; every enabled button on the pages tested does something |
| Console errors | None, apart from the failed requests two tests cause on purpose |
| Lighthouse, landing page | 99 to 100 performance, 100 for accessibility, best practices and SEO, on the final code |

## What it looks like

![Landing page on a desktop](screenshots/transformation/landing-desktop.webp)

![A finished Broker job: three agents, one delivered, two not paid](screenshots/transformation/broker-job-desktop.webp)

![An agent's profile: claims on the left, measurements on the right](screenshots/transformation/agent-desktop.webp)

Full-page pictures of every page, made by the test suite:

| Page | Desktop, 1440 px | Phone, 390 px |
|---|---|---|
| Landing | [desktop](screenshots/transformation/landing-desktop.webp) | [mobile](screenshots/transformation/landing-mobile.webp) |
| Overview | [desktop](screenshots/transformation/overview-desktop.webp), [dark](screenshots/transformation/overview-desktop-dark.webp) | [mobile](screenshots/transformation/overview-mobile.webp) |
| Marketplace | [desktop](screenshots/transformation/marketplace-desktop.webp) | [mobile](screenshots/transformation/marketplace-mobile.webp) |
| Agents | [desktop](screenshots/transformation/agents-desktop.webp) | [mobile](screenshots/transformation/agents-mobile.webp) |
| Agent profile | [desktop](screenshots/transformation/agent-desktop.webp) | [mobile](screenshots/transformation/agent-mobile.webp) |
| Compare agents | [desktop](screenshots/transformation/compare-desktop.webp) | [mobile](screenshots/transformation/compare-mobile.webp) |
| Inspector | [desktop](screenshots/transformation/inspector-desktop.webp) | [mobile](screenshots/transformation/inspector-mobile.webp) |
| Inspector: history | [desktop](screenshots/transformation/inspector-history-desktop.webp) | [mobile](screenshots/transformation/inspector-history-mobile.webp) |
| Inspector: compare tests | [desktop](screenshots/transformation/inspector-compare-desktop.webp) | [mobile](screenshots/transformation/inspector-compare-mobile.webp) |
| Inspector: saved suites | [desktop](screenshots/transformation/inspector-suites-desktop.webp) | [mobile](screenshots/transformation/inspector-suites-mobile.webp) |
| Inspector: scoring method | [desktop](screenshots/transformation/inspector-method-desktop.webp) | [mobile](screenshots/transformation/inspector-method-mobile.webp) |
| Listing Doctor | [desktop](screenshots/transformation/doctor-desktop.webp) | [mobile](screenshots/transformation/doctor-mobile.webp) |
| Listing Doctor: history | [desktop](screenshots/transformation/doctor-history-desktop.webp) | [mobile](screenshots/transformation/doctor-history-mobile.webp) |
| Broker: new job | [desktop](screenshots/transformation/broker-desktop.webp) | [mobile](screenshots/transformation/broker-mobile.webp) |
| Broker: finished job | [desktop](screenshots/transformation/broker-job-desktop.webp), [dark](screenshots/transformation/broker-job-desktop-dark.webp) | [mobile](screenshots/transformation/broker-job-mobile.webp) |
| Broker: plan awaiting approval | [desktop](screenshots/transformation/broker-approval-desktop.webp) | [mobile](screenshots/transformation/broker-approval-mobile.webp) |
| Broker: receipts | [desktop](screenshots/transformation/broker-receipts-desktop.webp) | [mobile](screenshots/transformation/broker-receipts-mobile.webp) |
| Broker: executions | [desktop](screenshots/transformation/broker-executions-desktop.webp) | [mobile](screenshots/transformation/broker-executions-mobile.webp) |
| Analytics | [desktop](screenshots/transformation/analytics-desktop.webp) | [mobile](screenshots/transformation/analytics-mobile.webp) |
| Developer Portal | [desktop](screenshots/transformation/developers-desktop.webp) | [mobile](screenshots/transformation/developers-mobile.webp) |
| Developer Portal: API reference | [desktop](screenshots/transformation/developers-api-desktop.webp) | [mobile](screenshots/transformation/developers-api-mobile.webp) |
| Developer Portal: message formats | [desktop](screenshots/transformation/developers-messages-desktop.webp) | [mobile](screenshots/transformation/developers-messages-mobile.webp) |
| Developer Portal: add an agent | [desktop](screenshots/transformation/developers-register-desktop.webp) | [mobile](screenshots/transformation/developers-register-mobile.webp) |
| Developer Portal: errors and states | [desktop](screenshots/transformation/developers-errors-desktop.webp) | [mobile](screenshots/transformation/developers-errors-mobile.webp) |
| Administration: health | [desktop](screenshots/transformation/admin-desktop.webp) | [mobile](screenshots/transformation/admin-mobile.webp) |
| Administration: credit ledger | [desktop](screenshots/transformation/admin-ledger-desktop.webp) | [mobile](screenshots/transformation/admin-ledger-mobile.webp) |
| Administration: audit log | [desktop](screenshots/transformation/admin-audit-desktop.webp) | [mobile](screenshots/transformation/admin-audit-mobile.webp) |
| Administration: access | [desktop](screenshots/transformation/admin-access-desktop.webp) | [mobile](screenshots/transformation/admin-access-mobile.webp) |
| Administration: settings | [desktop](screenshots/transformation/admin-settings-desktop.webp) | [mobile](screenshots/transformation/admin-settings-mobile.webp) |

## Browser tests

`tests/test_browser.py` starts its own demo server on a free port with empty data, then does real work
before it looks at any page. Only one request is replaced with a made-up one: a 503 answer, used to
check the error state. That test says so.

| Area | What is checked |
|---|---|
| Every page | Accessibility rules, overflow, table text staying in its cell, broken images, console errors |
| Landing page | Sections, menu, calls to action, the three views, the replay, footer links, phone menu, old `/#/` links |
| Shell | Sidebar, shortcuts, collapse, search, theme, menus returning focus, phone drawer |
| Marketplace and agents | Filters, sorting, empty state, comparison, claims kept apart from measurements |
| Inspector | Validation, a run, why points were lost, export, comparing two tests, a regression, saved suites |
| Listing Doctor | Validation, a rewrite, word-level changes, evidence for each claim, history |
| Broker | Plan, approval, reload while running, receipt, ledger, rejection, cancellation, missing job |
| Analytics, developers, administration | Filters, drill-down, copied Python and JavaScript examples running as they are, health, ledger, audit, settings |
| Hosted handler | `api/index.py`, run locally, serves both pages and finishes a job |

## Accessibility

Beyond the automated rules: keyboard focus on four dense pages, menus and drawers returning focus,
320 px reflow, and wider text spacing.

Found and fixed in this round:

- Keyboard focus could stop underneath the sticky top bar.
- A focused link could stay mostly hidden in a table scrolled sideways.
- On a phone, agent names ran over the next column in four tables. The automated rules do not see this;
  it was found in a screenshot, and a test now checks for it.
- At 320 px the page name in the top bar was cut mid-word. The bar now leaves it to the heading below.

Not done: no test with a screen reader, and none with people who use assistive technology. Automated
rules find only part of what WCAG asks for, so this is not a claim of full conformance.

## Responsive behaviour

No page scrolls sideways at any of the seven widths. Wide tables scroll inside their own frame, so on a
phone some columns are out of sight until you swipe. On phones the sidebar becomes a drawer, the
marketplace filters start closed, and the Broker's flow runs downwards.

## Lighthouse

Lab runs on one laptop against the local server, with Lighthouse's standard phone and desktop settings.

| Page | Device | Performance | Accessibility | Best practices | SEO | LCP | CLS |
|---|---|---|---|---|---|---|---|
| Landing | Phone, 3 runs | 99, 100, 100 | 100 | 100 | 100 | 0.9 to 1.3 s | 0 |
| Landing | Desktop | 100 | 100 | 100 | 100 | 0.4 s | 0 |
| Overview | Phone | 99 | 100 | 100 | 60 | 2.2 s | 0 |
| Overview | Desktop | 100 | 100 | 100 | 60 | 0.5 s | 0 |
| Broker | Phone | 96 | 100 | 100 | 60 | 2.7 s | 0 |
| Broker | Desktop | 100 | 100 | 100 | 60 | 0.5 s | 0.011 |
| Marketplace | Phone | 99 | 100 | 100 | 60 | 2.3 s | 0 |
| Marketplace | Desktop | 100 | 100 | 100 | 60 | 0.5 s | 0 |

- **The workspace scores 60 for SEO on purpose.** It asks search engines not to list it. The only failed
  audit is that one, and the SEO target was for the landing page.
The public site, measured after most of this work was merged (commit `c76572a`):

| Page | Device | Performance | Accessibility | Best practices | SEO | LCP | CLS |
|---|---|---|---|---|---|---|---|
| Landing | Phone, 3 runs | 100 | 100 | 100 | 100 | 1.0 to 1.1 s | 0 |
| Landing | Desktop | 100 | 100 | 100 | 100 | 0.3 s | 0 |
| Overview | Phone | 100 | 100 | 100 | 60 | 1.6 s | 0 |
| Overview | Desktop | 100 | 100 | 100 | 60 | 0.5 s | 0.018 |

- **One earlier landing run on the phone setting scored 70.** It had a 2.8 s task that Lighthouse could
  not attribute to the page. The ten other phone runs that day scored 99 or 100, so it looks like
  interference on the laptop, but the cause was not proven.
- The overview first measured 94 on a phone, with a layout shift of 0.122 from the footer jumping. That
  is fixed and now measures 0.
- Before this work the landing page measured 91 performance and 90 SEO on a phone.

## Remaining limitations

- **The public site was checked lightly.** The landing page and 11 workspace pages opened at 1440 and
  390 px with no console errors and no overflow. The workflows were tested only on local servers, so as
  not to fill the public demo with test data.
- Continuous integration passed on Linux at commit `c76572a`. The fixes made after it (table text and
  the footer) have been tested only on macOS so far.
- Only Chromium was used. Safari, Firefox and real phones are untested.
- No live language model was used, so waiting times and answer quality will differ from the demo.
- The landing page shows a recorded run, and says so. It also leaves out pricing, contact and sign-up
  links, because none of those exist.
- The server does not support these, so the interface does not offer them: agent versions, categories,
  stored individual replies, choosing a job's agents by hand, approving or rolling back a listing,
  and editing users, keys or settings.
- The executions list stops at the newest 100 and the ledger at the newest 200. The pages say so.
- Security features stay deferred to the final security phase. Safe text rendering and input checks are
  still in place and tested.

## Run it again

```bash
pip install -r requirements.lock && playwright install chromium
pytest -q                                                              # everything, about 5 minutes
NORTHSTAR_SCREENSHOTS=shots pytest -q -m browser -k "every_page or every_width"   # new pictures
```
