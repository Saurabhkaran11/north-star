import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

const PAGES = ["/", "/pricing", "/documentation", "/overview", "/marketplace", "/agents", "/agents/compare", "/inspector", "/inspector?tab=history", "/inspector?tab=compare", "/inspector?tab=suites", "/inspector?tab=method", "/listing-doctor", "/listing-doctor?tab=history", "/broker", "/broker?tab=receipts", "/broker?tab=executions", "/analytics", "/developers", "/administration", "/administration?tab=registry", "/administration?tab=executions", "/administration?tab=access", "/administration?tab=audit"];

test("every page loads cleanly, fits a phone, and passes axe", async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 375, height: 800 });
  const problems: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") problems.push(`${page.url()} ${m.text()}`); });
  page.on("pageerror", (e) => problems.push(`${page.url()} ${e.message}`));
  for (const path of PAGES) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("status", { name: "Loading" })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${path} scrolls sideways`).toBeLessThanOrEqual(0);
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes[0].html}`), path).toEqual([]);
  }
  expect(problems).toEqual([]);
});

test("sidebar, mobile menu and command palette all navigate", async ({ page }) => {
  await page.goto("/overview");
  for (const name of ["Marketplace", "Agents", "Inspector", "Listing Doctor", "Broker", "Analytics", "Developers", "Administration", "Overview"]) {
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
  }
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("combobox").fill("scoring method");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/tab=method/);

  await page.setViewportSize({ width: 375, height: 800 });
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("dialog").getByRole("link", { name: "Analytics" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Analytics" })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("landing page leads into the workspace, and unknown pages say so", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Open the workspace" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  expect((await page.goto("/nope"))?.status()).toBe(404);
  await page.goto("/broker/jobs/x_missing");
  await expect(page.getByRole("heading", { level: 1, name: "Job not found" })).toBeVisible();
});

/** Sends this page's API calls to a second server, one that requires access keys. */
const useKeyedServer = (page: Page) => page.route(/\/(api\/|healthz)/, async (route) => {
  const { pathname, search } = new URL(route.request().url());
  await route.fulfill({ response: await route.fetch({ url: `http://127.0.0.1:8391${pathname}${search}` }) });
});

test("an access key is asked for, checked, and limits what a viewer sees", async ({ page }) => {
  await useKeyedServer(page);
  await page.goto("/overview");
  await page.getByLabel("Access key").fill("wrong-key");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("That key was not accepted.")).toBeVisible();
  await page.getByLabel("Access key").fill("viewer-test-key");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Administration" })).toHaveCount(0);
  await page.goto("/administration");
  await expect(page.getByText("Administrators only")).toBeVisible();
  await page.goto("/broker");
  await expect(page.getByRole("button", { name: "Plan this job" })).toBeDisabled();
});
