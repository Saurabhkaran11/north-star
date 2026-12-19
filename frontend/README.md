# North Star frontend

The Next.js interface for North Star. It talks to the Python server in the repository root and has no backend of its own. The earlier interface in `web/` still works and is unchanged.

## Run it

You need Node 20.9 or later and the repository's Python environment.

```bash
# 1. The Python server with sample agents, from the repository root. No keys needed.
NORTHSTAR_ALLOWED_ORIGINS=http://localhost:3000 .venv/bin/python scripts/webapp.py --demo

# 2. This app, in a second terminal
cd frontend
npm install
npm run dev
```

Open http://localhost:3000.

## Settings

| Setting | Where | Meaning |
|---|---|---|
| `NORTHSTAR_API_URL` | this app | Address of the Python server. Default `http://127.0.0.1:8200`. Fixed when you run `npm run build`, so build again after changing it. |
| `NORTHSTAR_ALLOWED_ORIGINS` | Python server | Must include this app's address. Without it you can read everything, but starting work is refused with a 403. |

The browser only calls this app. `next.config.ts` passes `/api/*` and `/healthz` on to the Python server. If the server asks for access keys, the app shows a sign-in form and keeps the key in that browser tab only.

## Commands

| Command | Does |
|---|---|
| `npm run dev` | Development server |
| `npm run build`, `npm start` | Production build and server |
| `npm run typecheck`, `npm run lint` | Static checks |
| `npm run test:e2e` | Playwright tests against the real Python server in demo mode. Starts everything itself on ports 3200, 8390 and 8391. Run `npx playwright install chromium` once. Stop `npm run dev` first, as Next allows one per folder. |

## Where things are

| Folder | Holds |
|---|---|
| `app/` | Routes only. `(marketing)` is public, `(application)` is the workspace. |
| `features/` | One folder per page or tool |
| `components/` | Shared pieces: `ui` (shadcn on Base UI), `layout`, `shared`, `tables`, `charts` |
| `lib/api/` | The API client. Every request goes through `request()` in `client.ts`. |
| `hooks/use-north-star.ts` | Every server query and mutation |
| `stores/workspace.ts` | Preferences, drafts and the current runs |
| `types/api.ts` | Types for what the Python server returns |

What was migrated and what was not: [docs/NEXTJS_MIGRATION_AUDIT.md](../docs/NEXTJS_MIGRATION_AUDIT.md).
