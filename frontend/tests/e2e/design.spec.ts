import { AxeBuilder } from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const PAGES = ["/", "/overview", "/marketplace", "/inspector?tab=method", "/broker", "/analytics", "/developers", "/administration"];
const WIDTHS = [1920, 1440, 1280, 1024, 768, 430, 390, 375];

for (const theme of ["light", "dark"] as const) {
  test(`the approved design is readable in ${theme} and fits every width`, async ({ page }) => {
    test.setTimeout(240_000);
    await page.addInitScript((t) => localStorage.setItem("theme", t), theme);
    await page.emulateMedia({ colorScheme: theme });
    for (const path of PAGES) {
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 844 });
        await page.goto(path); // as it opens at that width, not resized afterwards
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await expect(page.getByRole("status", { name: "Loading" })).toHaveCount(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${path} at ${width}`).toBeLessThanOrEqual(0);
        if (width === 1440 || width === 390) {
          const { violations } = await new AxeBuilder({ page }).analyze();
          expect(violations.map((v) => `${v.id}: ${v.nodes[0].html}`), `${path} at ${width}`).toEqual([]);
        }
      }
    }
  });
}
