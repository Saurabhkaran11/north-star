# Approved design: audit and implementation plan

Written on 18 December 2026 against `main` at `9642ca0`, before any code was changed.

**What "approved design" means here.** The brief came as text: colour tokens, rules and acceptance
criteria. No picture, Figma link or mockup was in the brief or in this repository. The text is therefore
the reference, and "compare with the approved design" means comparing with those written rules.

## 1. Which frontend is served

| | `web/` | `frontend/` |
|---|---|---|
| What it is | Plain HTML, CSS and JavaScript modules, no build | Next.js 16, Tailwind 4, TypeScript |
| In production | **Yes.** `vercel.json` sends every path to `api/index.py`, which serves `web/` | **No.** Nothing in the deployment builds or serves it |
| Locally | `scripts/webapp.py` | `npm run dev`, beside the Python server |
| Pages | Landing, and a workspace under `/app#/…` | Landing, pricing, documentation, and a workspace with real routes |

Both call the same Python API. Restyling only `frontend/` would change nothing a visitor sees, so both
are restyled and `web/` comes first. Which one to keep is a product decision this work does not make.

## 2. Two design systems, one look

Each frontend has one file of tokens, `web/assets/base.css` and `frontend/app/globals.css`. They hold
the same values under different names, copied by hand, with nothing to stop them drifting apart.

## 3. Root causes of the blue look

1. **The tokens.** `--primary`, `--link`, `--focus`, `--info-*` and `--measured` are all electric blue.
   `--ai-*` is violet. Page, borders and text are blue-grey, so even neutral areas look blue.
2. **The dark surface is navy**, and it covers the sidebar, landing hero, run canvas, code and footer.
3. **Colours written outside the tokens**, about 55 in `web/`: the run canvas and code blocks in
   `base.css`, the sidebar and toasts in `app.css`, the hero in `landing.css`, and two icons.
   `frontend/` has 5: the icon and three landing page buttons.
4. **Token names say "navy"**, so a new value would make the name wrong.

## 4. Pages that do not follow the brief

Every page inherits the blue tokens. Beyond colour:

| Where | Problem |
|---|---|
| Landing, both | Navy hero, very large heading, decorative star trails with an entrance animation |
| Run canvas, code blocks | Own hardcoded navy palette |
| Charts | Blue and violet series |
| Tests | 1920 and 430 px are not covered; pictures in dark mode exist for two pages only |

## 5. What is reused

All components, layouts, routes, requests and state. The work is token values, token names, the
hardcoded colours, the landing hero, and tests. No API, agent or storage code changes.

## 6. Risks

| Risk | How it is handled |
|---|---|
| White text on champagne `#B89A63` is 2.7:1 and fails WCAG AA | Primary buttons use charcoal text, 6.4:1 |
| The suggested secondary text `#77776F` is 4.2:1 on the page background and fails AA | Darkened to `#66665F` |
| Champagne is too pale for links and focus rings on white | Darker steps of the same hue: `#6F5628` and `#8A6D38` |
| Measured and model-judged marks were told apart partly by blue and violet | Charcoal and champagne; the hatching and labels stay |
| Another session works in `frontend/` | Own branch and working copy; visual classes only, no logic |

## 7. Not supported by the server, so not shown

Agent categories, agent versions, API key management, editing users or settings, stored cost over time,
approving or rolling back listings, and live streaming. Pages that touch these say so instead.

## 8. Plan

1. One warm-neutral token set in both frontends, with a test that keeps them equal and checks contrast.
2. Landing pages.
3. Marketplace, agents and Inspector; Listing Doctor and Broker; monitoring and analytics; developer
   portal and administration: remove remaining hardcoded colours and review each page by eye.
4. Widths 1920 to 375 px, both themes, axe, and pictures of every page.

---

# Implementation report

## Design tokens
The values live in `web/assets/base.css` and `frontend/app/globals.css`; `tests/test_design.py` keeps
them equal, checks WCAG AA contrast in both themes, and fails if a blue or violet colour returns.

| Role | Light | Dark |
|---|---|---|
| Page / surface / secondary | `#F7F6F2` / `#FFFFFF` / `#F0EFEA` | `#20221F` / `#2B2D29` / `#353732` |
| Text / secondary text | `#242522` / `#66665F` | `#F2F0EA` / `#B5B2A7` |
| Border / control edge | `#E5E3DC` / `#8C897E` | `#3F413B` / `#8F8D83` |
| Primary action (charcoal text) | `#B89A63` | `#C6AA76` |
| Link / focus | `#6F5628` / `#8A6D38` | `#DCC596` |
| Measured / judged (hatched) | `#4B4D47` / `#9C7F48` | `#C9C6BA` / `#C6AA76` |
| Success / warning / error | `#25845B` / `#B77925` / `#B94A48` | `#45A67B` / `#D29A4A` / `#C9605C` |

## Pages restyled
Every page of both frontends: landing, pricing and documentation (Next.js), overview, marketplace,
agents, comparison, Inspector, Listing Doctor, Broker and job pages, executions, analytics, developer
portal and administration. No API, agent or storage code changed.

## Before and after
| Before | After |
|---|---|
| ![before](screenshots/transformation/landing-desktop.webp) | ![after](screenshots/approved/landing-desktop.webp) |
| ![before](screenshots/transformation/overview-desktop.webp) | ![after](screenshots/approved/overview-desktop.webp) |
| ![before](screenshots/transformation/broker-job-desktop.webp) | ![after](screenshots/approved/broker-job-desktop.webp) |

All live-app pages, desktop and phone, light and dark: `docs/screenshots/approved/`. Next.js samples:
`docs/screenshots/approved/nextjs/`.

## Results (macOS, Chromium)
- 221 server and design tests, 84 browser tests, 12 Next.js end-to-end tests: all passed
- Next.js lint, type check and production build: passed
- axe (WCAG 2.2 A and AA): no violations in the tested pages, light and dark
- Widths 1920 to 375 px: no page scrolls sideways (live app also 320 px)
- Lighthouse, local live-app landing page: 100 in all four categories, phone and desktop; workspace
  99 to 100 performance, SEO 60 because it asks search engines not to list it

## Remaining limitations
- No mockup was provided, so the result is checked against the written rules only
- Not tested with a screen reader, Safari, Firefox or real phones
- Two frontends still exist; choosing one is open
