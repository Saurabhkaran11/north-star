import { expect, type Page, test } from "@playwright/test";

/** Runs the Inspector on one of the server's own sample agents and waits for the scorecard. */
async function evaluate(page: Page, sample: string) {
  await page.goto("/inspector");
  await page.getByRole("button", { name: new RegExp(sample) }).click();
  await page.getByRole("button", { name: "Run evaluation" }).click();
  await expect(page.getByText("Why this score:")).toBeVisible();
}
async function planJob(page: Page) {
  await page.goto("/broker");
  await page.getByRole("button", { name: "A pop-up shop launch" }).click();
  await page.getByRole("button", { name: "Plan this job" }).click();
  await expect(page).toHaveURL(/\/broker\/jobs\/x_/);
  await expect(page.getByRole("heading", { name: "Approve this plan?" })).toBeVisible();
}

test("the Inspector validates, scores, and the record shows up everywhere", async ({ page }) => {
  await page.goto("/inspector");
  await page.getByRole("button", { name: "Run evaluation" }).click();
  await expect(page.getByRole("textbox", { name: "Agent address" })).toHaveAttribute("aria-invalid", "true");

  await evaluate(page, "Shop Namer");
  await expect(page.getByText("Worked as claimed").first()).toBeVisible();
  await page.reload();
  await expect(page.getByText("Why this score:")).toBeVisible(); // the run survives a reload

  await evaluate(page, "Flyer Writer");
  await page.goto("/inspector?tab=compare");
  await expect(page.getByText(/The later evaluation scored/)).toBeVisible();

  await page.goto("/agents");
  await page.getByRole("checkbox", { name: "Compare Shop Namer" }).click();
  await page.getByRole("checkbox", { name: "Compare Flyer Writer" }).click();
  await page.getByRole("link", { name: "Compare 2 agents" }).click();
  await expect(page.getByRole("region", { name: "Comparison" }).getByText("Best").first()).toBeVisible();
  await page.getByRole("region", { name: "Comparison" }).getByRole("link", { name: "Shop Namer" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Shop Namer" })).toBeVisible();
  await expect(page.getByText("Evaluation history")).toBeVisible();
});

test("a plan is approved, delivered, and gets a receipt", async ({ page }) => {
  await planJob(page);
  await page.getByRole("button", { name: /^Approve, up to/ }).click();
  await expect(page.getByRole("heading", { name: "Result", exact: true })).toBeVisible();
  await expect(page.getByRole("group", { name: "How the job is split and combined" })).toContainText("Shop Namer");
  await expect(page.getByText("Credits for work delivered")).toBeVisible();
  await page.goto("/broker?tab=receipts");
  await expect(page.getByRole("link", { name: "Open this job" }).first()).toBeVisible();
});

test("a plan can be rejected, and another cancelled", async ({ page }) => {
  await planJob(page);
  await page.getByRole("button", { name: "Reject plan" }).click();
  await expect(page.getByText("Plan rejected", { exact: true }).first()).toBeVisible();

  await planJob(page);
  await page.getByRole("button", { name: "Cancel job" }).click();
  await page.getByRole("button", { name: "Cancel the job" }).click();
  await expect(page.getByText("Cancelled", { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "Use as a new job" }).click();
  await expect(page.getByRole("textbox", { name: "What you need" })).not.toHaveValue("");
});

test("the Listing Doctor shows before, after and each claim", async ({ page }) => {
  await page.goto("/listing-doctor");
  await page.getByRole("button", { name: "An over-sold listing" }).click();
  await page.getByRole("button", { name: "Rewrite my listing" }).click();
  await expect(page.getByRole("heading", { name: "Before", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "After", exact: true })).toBeVisible();
  await page.goto("/listing-doctor?tab=history");
  await page.getByRole("button", { name: /Open the rewrite/ }).first().click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: "After", exact: true })).toBeVisible();
});

test("marketplace filters narrow the list and can be cleared", async ({ page }) => {
  await page.goto("/marketplace");
  await expect(page.getByRole("article")).toHaveCount(3);
  await page.getByRole("spinbutton", { name: /Max price/ }).fill("10");
  await expect(page.getByRole("article")).toHaveCount(1);
  await page.getByRole("searchbox", { name: "Search" }).fill("nothing like this");
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page.getByRole("article")).toHaveCount(3);
});

test("a saved suite can be reused", async ({ page }) => {
  await page.goto("/inspector");
  await page.getByRole("button", { name: /Shop Namer/ }).click();
  await page.getByRole("button", { name: "Save as suite" }).click();
  await page.getByRole("textbox", { name: "Suite name" }).fill("Naming");
  await page.getByRole("button", { name: "Save suite" }).click();
  await page.getByRole("link", { name: "Saved suites" }).click();
  await page.getByRole("button", { name: "Use", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Agent address" })).toHaveValue("");
  await expect(page.getByRole("textbox", { name: "Test message" })).not.toHaveValue("");
});

test("links from the earlier interface still open", async ({ page }) => {
  await page.goto("/app#/marketplace");
  await expect(page).toHaveURL(/\/marketplace$/);
  await page.goto("/#/admin/ledger");
  await expect(page).toHaveURL(/\/administration\?tab=ledger$/);
});

test("an administrator sees dead letters, the ledger and the settings in use", async ({ page }) => {
  await page.goto("/administration");
  await expect(page.getByRole("heading", { name: "Dead letters" })).toBeVisible();
  await page.goto("/administration?tab=ledger");
  await expect(page.getByText("no money moves")).toBeVisible();
  await page.goto("/administration?tab=settings");
  await expect(page.getByText("NORTHSTAR_MAX_BUDGET")).toBeVisible();
});
