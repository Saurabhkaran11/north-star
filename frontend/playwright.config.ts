import { createHash } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";

/** The tests drive the real Python server in its offline demo mode: no keys, no network, throwaway data.
    Needs the repository's virtual environment; set NORTHSTAR_PYTHON to use another interpreter. */
const python = process.env.NORTHSTAR_PYTHON ?? ".venv/bin/python";
const app = "http://localhost:3200";
const hash = (key: string) => createHash("sha256").update(key).digest("hex");
const server = (port: number, gateway: number, env: Record<string, string> = {}) => ({
  command: `${python} scripts/webapp.py --demo`,
  cwd: "..",
  url: `http://127.0.0.1:${port}/healthz`,
  reuseExistingServer: false,
  env: { NORTHSTAR_WEB_PORT: String(port), NORTHSTAR_GATEWAY_PORT: String(gateway), NORTHSTAR_ALLOWED_ORIGINS: app, NORTHSTAR_RATE_PER_MINUTE: "1000", NORTHSTAR_API_KEYS: "", ...env },
});

export default defineConfig({
  testDir: "tests/e2e",
  workers: 1, // the tests share one server and its records
  timeout: 60_000,
  expect: { timeout: 20_000 },
  retries: 0,
  reporter: "list",
  use: { baseURL: app, trace: "retain-on-failure", reducedMotion: "reduce" },
  projects: [{ name: "chromium", use: devices["Desktop Chrome"] }],
  webServer: [
    server(8390, 8394),
    server(8391, 8395, { NORTHSTAR_API_KEYS: `vera:viewer:${hash("viewer-test-key")},olu:operator:${hash("operator-test-key")}` }),
    { command: "npx next dev -p 3200", url: `${app}/pricing`, reuseExistingServer: false, timeout: 120_000, env: { NORTHSTAR_API_URL: "http://127.0.0.1:8390" } },
  ],
});
