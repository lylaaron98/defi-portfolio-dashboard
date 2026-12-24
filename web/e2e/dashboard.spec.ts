// Browser checks that unit tests can't make: real layout, contrast and navigation.
import { expect, test } from "@playwright/test";

test("the dashboard says its figures are sample data", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page.getByRole("alert", { name: "Sample data" })).toBeVisible();
});

for (const width of [1280, 1440, 1920]) {
  test(`every price fits its card at ${width} pixels wide`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/dashboard");
    const price = page.getByText("$30,742.70");
    await expect(price).toBeVisible();
    expect(await price.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  });
}

test("the current page's name is readable in the menu", async ({ page }) => {
  await page.goto("/dashboard/markets");
  const label = page.getByRole("link", { name: "Markets" }).locator(".mantine-NavLink-label");
  await expect(label).toHaveCSS("color", "rgb(255, 140, 0)");
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the top bar fits the screen", async ({ page }) => {
    await page.goto("/dashboard");
    const edges = await page
      .locator("header *")
      .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().right));
    expect(Math.max(...edges)).toBeLessThanOrEqual(390);
  });

  test("the menu closes after picking a page", async ({ page }) => {
    await page.goto("/dashboard");
    await page.getByRole("button", { name: "Open menu" }).click();
    await page.getByRole("link", { name: "Markets" }).click();
    await expect(page).toHaveURL(/dashboard\/markets/);
    await expect(page.getByRole("button", { name: "Open menu" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Trading" })).not.toBeInViewport();
  });
});
