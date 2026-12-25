// Browser checks that unit tests can't make: real layout, contrast and navigation.
import { expect, test } from "@playwright/test";

for (const width of [320, 390, 768, 1280, 1440, 1920]) {
  test(`the wallet says it's sample data and fits ${width} pixels`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/dashboard");
    await expect(page.getByText("Sample data", { exact: true })).toBeVisible();
    const price = page.getByText("$30,742.70");
    await expect(price).toBeVisible();
    expect(await price.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

test("the balance bars show each part's share", async ({ page }) => {
  await page.goto("/dashboard");
  const bar = page.getByRole("progressbar", { name: "Crypto share of total" });
  const share = () =>
    bar.evaluate((el) => el.getBoundingClientRect().width / el.parentElement!.clientWidth);
  await expect.poll(share).toBeCloseTo(22056.33 / 122057.05, 2);
});

test("the marker glides to the page you pick", async ({ page }) => {
  await page.goto("/dashboard");
  const menu = page.locator("aside");
  await menu.getByRole("link", { name: "Vaults" }).click();
  await expect(page).toHaveURL(/dashboard\/vaults/);
  const distance = () =>
    menu.evaluate((el) => {
      const marker = el.querySelector("[class*=marker]")!.getBoundingClientRect();
      const link = el.querySelector("[aria-current=page]")!.getBoundingClientRect();
      return Math.abs(marker.top - link.top) + Math.abs(marker.bottom - link.bottom);
    });
  await expect.poll(distance).toBeLessThan(1);
});

test("the menu narrows, moves to the bottom, and stays there after a reload", async ({ page }) => {
  await page.goto("/dashboard");
  const sidebar = page.locator("aside");
  const dock = page.getByRole("navigation", { name: "Main" }).last();
  await page.getByRole("button", { name: "Narrow the menu" }).click();
  await expect.poll(async () => (await sidebar.boundingBox())!.width).toBe(85);
  // The switch's highlight covers the whole of its icon's button
  const uncovered = () =>
    sidebar.getByRole("group", { name: "Crypto or stocks" }).evaluate((el) => {
      const { width, height } = getComputedStyle(el, "::before");
      const side = el.querySelector("a")!;
      return (
        Math.abs(parseFloat(width) - side.offsetWidth) +
        Math.abs(parseFloat(height) - side.offsetHeight)
      );
    });
  await expect.poll(uncovered).toBeLessThan(1);
  const icon = sidebar.getByRole("link", { name: "Portfolio" });
  expect((await icon.boundingBox())!.width).toBeLessThan(60);
  await icon.click();
  await expect(page).toHaveURL(/dashboard\/portfolio/);
  await page.getByRole("button", { name: "Use bottom menu" }).click();
  await expect(sidebar).toBeHidden();
  await expect(dock.getByRole("link", { name: "Portfolio" })).toBeVisible();
  await page.reload();
  await expect(sidebar).toBeHidden();
  await dock.getByRole("button", { name: "More" }).click();
  await page.getByRole("button", { name: "Use side menu" }).click();
  await expect(sidebar).toBeVisible();
});

test("the switch changes the menu, and a page on both sides keeps it", async ({ page }) => {
  await page.goto("/dashboard");
  const menu = page.locator("aside");
  const pill = () =>
    menu
      .getByRole("group", { name: "Crypto or stocks" })
      .evaluate((el) => new DOMMatrix(getComputedStyle(el, "::before").transform).e);
  expect(await pill()).toBe(0);
  await expect(menu.getByRole("link", { name: "Options", exact: true })).toBeHidden();
  await menu.getByRole("link", { name: "Stocks" }).click();
  await expect(page).toHaveURL(/dashboard\/markets/);
  await expect(menu.getByRole("link", { name: "Options", exact: true })).toBeVisible();
  await expect(menu.getByRole("link", { name: "Vaults", exact: true })).toBeHidden();
  await expect.poll(pill).toBeGreaterThan(50);
  await menu.getByRole("link", { name: "News" }).click();
  await expect(page).toHaveURL(/dashboard\/news/);
  for (const side of ["Stocks", "Crypto"]) {
    if (side === "Crypto") {
      await menu.getByRole("link", { name: side }).click();
      await expect(page).toHaveURL(/dashboard\/wallet/);
      await menu.getByRole("link", { name: "News" }).click();
      await expect(page).toHaveURL(/dashboard\/news/);
    }
    await page.reload();
    await expect(menu.locator("[aria-current=true]")).toHaveText(side);
  }
});

test("nothing moves for people who ask for less motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/dashboard");
  await expect(page.getByText("$30,742.70")).toBeVisible();
  const moving = () => page.evaluate(() => document.getAnimations().length);
  expect(await moving()).toBe(0);
  await page.getByRole("switch", { name: "Dark theme" }).click();
  expect(await moving()).toBe(0);
  await expect(page.locator("html")).toHaveAttribute("data-mantine-color-scheme", "light");
});

test("the switch turns the page light, and it opens light next time", async ({ page }) => {
  const background = () =>
    page.evaluate(() => getComputedStyle(document.body).backgroundColor.match(/\d+/g)!.map(Number));
  await page.goto("/dashboard");
  const control = page.getByRole("switch", { name: "Dark theme" });
  await expect(control).toBeChecked();
  expect(Math.max(...(await background()))).toBeLessThan(40);
  await control.click();
  await expect(control).not.toBeChecked();
  await expect.poll(async () => Math.min(...(await background()))).toBeGreaterThan(200);
  // The moving light tidies up after itself
  await expect(page.locator("html")).not.toHaveAttribute("data-turning");
  await page.reload({ waitUntil: "commit" });
  await page.locator("header").waitFor();
  expect(Math.min(...(await background()))).toBeGreaterThan(200);
  await expect(control).not.toBeChecked();
});

test("two quick presses of the switch end where they began", async ({ page }) => {
  await page.goto("/dashboard");
  const control = page.getByRole("switch", { name: "Dark theme" });
  await control.press("Space");
  await control.press("Space");
  await expect(control).toBeChecked();
  await expect(page.locator("html")).not.toHaveAttribute("data-turning");
  await expect(page.locator("html")).toHaveAttribute("data-mantine-color-scheme", "dark");
});

test("the top bar has room for the switch on the narrowest phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/dashboard");
  const search = (await page.getByRole("combobox", { name: "Search pages" }).boundingBox())!;
  const control = (await page.getByRole("switch").boundingBox())!;
  expect(search.width).toBeGreaterThan(120);
  expect(search.x + search.width).toBeLessThan(control.x);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("every page can be reached from the dock", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page.locator("aside")).toBeHidden();
    await page.getByRole("link", { name: "Stocks" }).click();
    await expect(page).toHaveURL(/dashboard\/markets/);
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("link", { name: "Replay" }).click();
    await expect(page).toHaveURL(/dashboard\/replay/);
    await expect(page.getByRole("dialog")).toBeHidden();
    await page.getByRole("link", { name: "Crypto" }).click();
    await expect(page).toHaveURL(/dashboard\/wallet/);
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("link", { name: "Loans" }).click();
    await expect(page).toHaveURL(/dashboard\/loans/);
  });

  test("the dock doesn't cover the end of the page", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page.getByText("$30,742.70")).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const dock = await page.getByRole("navigation", { name: "Main" }).boundingBox();
    const last = await page.locator("main section").last().boundingBox();
    expect(last!.y + last!.height).toBeLessThanOrEqual(dock!.y);
  });
});

const PAGES = [
  ["trading", "Trading"],
  ["replay", "Replay"],
  ["price-data", "Price data"],
  ["options", "Options"],
  ["futures", "Futures"],
  ["news", "News"],
  ["portfolio", "Portfolio"],
  ["loans", "Loans"],
  ["vaults", "Vaults"],
  ["liquidity-pools", "Liquidity pools"],
  ["swap", "Swap"],
  ["settings", "Settings"],
];

for (const [path, name] of PAGES) {
  test(`${name} fits every screen and draws the same twice`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`/dashboard/${path}`);
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
    for (const width of [320, 390, 768, 1000, 1280, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
        .toBe(width);
      // A table wider than its panel would hide its last columns
      const hidden = () =>
        page.evaluate(() =>
          [...document.querySelectorAll("main table")]
            .filter(({ parentElement: frame }) => frame!.scrollWidth > frame!.clientWidth + 1)
            .map((table) => `${table.getAttribute("aria-label")} at ${innerWidth}`),
        );
      await expect.poll(hidden).toEqual([]);
    }
    expect(errors).toEqual([]);
  });
}

test("a trade opens the day it was made on", async ({ page }) => {
  await page.goto("/dashboard/trading");
  await page
    .getByRole("link", { name: /^Replay \d/ })
    .first()
    .click();
  await expect(page).toHaveURL(/replay\?symbol=SPY&day=2025/);
  await expect(page.getByRole("heading", { level: 2, name: /^SPY on .* 2025$/ })).toBeVisible();
});

test("a wallet connects, comes back after a reload, and disconnects", async ({ page }) => {
  // SYNTHETIC: a stand-in for a wallet extension. It only gives out a made-up address
  await page.addInitScript(() => {
    const account = `0x${"12".repeat(20)}`;
    Object.assign(window, {
      ethereum: {
        on: () => {},
        removeListener: () => {},
        request: async ({ method }: { method: string }) => {
          if (method === "eth_requestAccounts" || method === "eth_accounts") return [account];
          if (method === "eth_chainId") return "0x1";
          if (method === "wallet_requestPermissions" || method === "wallet_getPermissions") {
            return [{ caveats: [{ type: "restrictReturnedAccounts", value: [account] }] }];
          }
          return null;
        },
      },
    });
  });
  await page.goto("/dashboard/trading");
  const header = page.locator("header");
  await header.getByRole("button", { name: "Connect Wallet" }).click();
  await expect(header.getByRole("button", { name: "0x1212...1212" })).toBeVisible();
  await page.reload();
  await header.getByRole("button", { name: "0x1212...1212" }).click();
  await expect(header.getByRole("button", { name: "Connect Wallet" })).toBeVisible();
  await page.reload();
  await expect(header.getByRole("button", { name: "Connect Wallet" })).toBeVisible();
});

test("the wallet code waits until it's needed", async ({ page }) => {
  // How much code the page has fetched, unpacked
  const code = () =>
    page.evaluate(() =>
      (performance.getEntriesByType("resource") as PerformanceResourceTiming[])
        .filter(({ name }) => name.endsWith(".js"))
        .reduce((sum, { decodedBodySize }) => sum + decodedBodySize, 0),
    );
  await page.goto("/dashboard/trading", { waitUntil: "networkidle" });
  const before = await code();
  await page.locator("header").getByRole("button", { name: "Connect Wallet" }).click();
  await expect.poll(code).toBeGreaterThan(before + 300_000);
});

test("the server draws the wallet's real totals", async ({ request }) => {
  expect(await (await request.get("/dashboard")).text()).toContain("$122,057.05");
});

for (const width of [390, 1440]) {
  test(`nothing jumps when the prices arrive at ${width} pixels`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.route("**/api/prices*", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 500));
      await route.continue();
    });
    await page.goto("/dashboard/markets");
    await expect(page.getByText("Sample data", { exact: true })).toBeVisible();
    const moved = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          let sum = 0;
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries())
              sum += (entry as unknown as { value: number }).value;
          }).observe({ type: "layout-shift", buffered: true });
          setTimeout(() => resolve(sum), 500);
        }),
    );
    expect(moved).toBeLessThan(0.01);
  });
}
