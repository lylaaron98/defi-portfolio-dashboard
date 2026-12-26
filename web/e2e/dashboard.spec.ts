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
  ["markets", "Markets"],
  ["markets?tab=compare", "Markets"],
  ["markets?tab=history", "Markets"],
  ["options?tab=strategies", "Options"],
  ["options?tab=volatility", "Options"],
  ["options?tab=cost", "Options"],
  ["trading", "Trading"],
  ["trading?tab=compare", "Trading"],
  ["trading?tab=trades", "Trading"],
  ["replay", "Replay"],
  ["replay?tab=record", "Replay"],
  ["price-data", "Price data"],
  ["price-data?tab=gaps", "Price data"],
  ["price-data?tab=odd", "Price data"],
  ["price-data?tab=stored", "Price data"],
  ["options", "Options"],
  ["futures", "Futures"],
  ["signals", "Signals"],
  ["signals?tab=monitors", "Signals"],
  ["signals?monitor=new", "New monitor"],
  ["news", "News"],
  ["news?tab=calendar", "News"],
  ["news?tab=sources", "News"],
  ["portfolio", "Portfolio"],
  ["portfolio?tab=holdings", "Portfolio"],
  ["portfolio?tab=risk", "Portfolio"],
  ["portfolio?tab=history", "Portfolio"],
  ["loans", "Loans"],
  ["vaults", "Vaults"],
  ["liquidity-pools", "Liquidity pools"],
  ["swap", "Swap"],
  ["settings", "Settings"],
];

for (const [path, name] of PAGES) {
  test(`${path} fits every screen and draws the same twice`, async ({ page }) => {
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

test("a page's tabs have their own addresses, and the back button returns to the last", async ({
  page,
}) => {
  await page.goto("/dashboard/options");
  const tab = (name: string) =>
    page.getByRole("navigation", { name: "Options pages" }).getByRole("link", { name });
  await page.getByRole("radio", { name: "SPY" }).locator("..").click();
  await tab("Strategies").click();
  await expect(page).toHaveURL(/options\?tab=strategies/);
  await expect(page.getByRole("heading", { name: "SPY strategies" })).toBeVisible();
  await page.getByText("Iron condor").click();
  await tab("Volatility").click();
  await page.goBack();
  await expect(tab("Strategies")).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { name: /^Iron condor until/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "QQQ strategies" })).toBeVisible();
  await page.getByRole("combobox", { name: "Search pages" }).fill("compare");
  await page.getByRole("option", { name: "Markets: Compare" }).click();
  await expect(page).toHaveURL(/markets\?tab=compare/);
  await expect(page.getByRole("heading", { name: "QQQ against SPY" })).toBeVisible();
});

for (const path of ["portfolio", "trading", "wallet", "loans", "vaults", "liquidity-pools"]) {
  test(`the real account's ${path} page fits every screen`, async ({ page, baseURL }) => {
    await page.context().addCookies([{ name: "account-in-use", value: "real", url: baseURL! }]);
    await page.goto(`/dashboard/${path}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("radio", { name: "Real", exact: true })).toBeChecked();
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
        .toBe(width);
    }
  });
}

test("the account switch changes every page, and a demo reset leaves the real one", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const use = (name: string) =>
    page.getByRole("radiogroup", { name: "Account in use" }).getByText(name).click();
  const amountOf = async (text: string) => {
    await page.getByRole("textbox", { name: /^Amount/ }).fill(text);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
  };

  const tab = (name: string) =>
    page.getByRole("navigation", { name: "Portfolio pages" }).getByRole("link", { name }).click();

  await page.goto("/dashboard/portfolio");
  await use("Real");
  await expect(page.getByText("No holdings yet")).toBeVisible();
  await page.getByRole("button", { name: "Add your own" }).click();
  await page.getByRole("textbox", { name: /^Name/ }).fill("MINE");
  await page.getByRole("combobox", { name: /^Kind/ }).click();
  await page.getByRole("option", { name: "Cash" }).click();
  await page.getByRole("textbox", { name: /^Price each/ }).fill("1");
  await amountOf("77");
  await tab("Holdings");
  await expect(page.getByRole("button", { name: "Change MINE" })).toBeVisible();

  await use("Demo");
  await expect(page.getByText("Sample data", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Change MINE" })).toBeHidden();
  await tab("Overview");
  const total = page
    .getByText("Total in Singapore dollars", { exact: true })
    .locator("xpath=following-sibling::*[1]");
  const start = await total.textContent();
  await tab("Holdings");
  await page.getByRole("button", { name: "Change US dollars" }).click();
  await amountOf("5");
  await tab("Overview");
  await expect(total).not.toHaveText(start!);
  await page.reload();
  await expect(page.getByRole("button", { name: "Reset demo" })).toBeEnabled();
  await expect(total).not.toHaveText(start!);

  // A page fetched ahead for the other account isn't shown
  const menu = page.locator("aside");
  await menu.getByRole("link", { name: "Crypto" }).click();
  await menu.getByRole("link", { name: "Loans" }).click();
  await expect(page.getByRole("heading", { name: "All loans" })).toBeVisible();
  await use("Real");
  await expect(page.getByText("No loans here yet")).toBeVisible();
  await menu.getByRole("link", { name: "Portfolio" }).click();
  await tab("Holdings");
  await expect(page.getByRole("button", { name: "Change MINE" })).toBeVisible();
  await use("Demo");
  await tab("Overview");
  await page.getByRole("button", { name: "Reset demo" }).click();
  await page.getByRole("button", { name: "Yes, reset the demo" }).click();
  await expect(total).toHaveText(start!);
  await use("Real");
  await tab("Holdings");
  await expect(page.getByRole("button", { name: "Change MINE" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("a trade opens the day it was made on", async ({ page }) => {
  await page.goto("/dashboard/trading?tab=trades");
  await page
    .getByRole("link", { name: /^Replay \d/ })
    .first()
    .click();
  await expect(page).toHaveURL(/replay\?symbol=SPY&day=2025/);
  await expect(page.getByRole("heading", { level: 2, name: /^SPY on .* 2025$/ })).toBeVisible();
});

test("nothing asks a wallet for anything", async ({ page }) => {
  // SYNTHETIC: a stand-in for a wallet extension, which only counts what it's asked
  await page.addInitScript(() => {
    const asked: string[] = [];
    Object.assign(window, {
      asked,
      ethereum: {
        on: () => {},
        removeListener: () => {},
        request: async ({ method }: { method: string }) => void asked.push(method),
      },
    });
  });
  await page.goto("/dashboard/wallet", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { level: 1, name: "Wallet" })).toBeVisible();
  await expect(page.getByRole("button", { name: /connect/i })).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { asked: string[] }).asked)).toEqual([]);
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

test.describe("the candle chart on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("zooms with two fingers, and fills the screen when turned sideways", async ({ page }) => {
    test.skip(test.info().project.name !== "chromium", "Only Chromium can pretend to be touched");
    await page.goto("/dashboard/markets");
    const chart = page.getByRole("slider", { name: "QQQ price" });
    await expect(chart.locator("canvas").first()).toBeVisible();
    const inView = page.getByText(/^In view/);
    const before = await inView.textContent();
    await chart.evaluate((el) => el.scrollIntoView({ block: "center" }));
    const box = (await chart.boundingBox())!;
    const [x, y] = [box.x + 140, box.y + 120];
    const touch = await page.context().newCDPSession(page);
    const fingers = (type: "touchStart" | "touchMove", apart: number) =>
      touch.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: [
          { x: x - apart, y, id: 0 },
          { x: x + apart, y, id: 1 },
        ],
      });
    await fingers("touchStart", 20);
    for (let apart = 30; apart <= 90; apart += 10) await fingers("touchMove", apart);
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(inView).not.toHaveText(before!);

    const full = page.getByRole("dialog", { name: "QQQ chart, full screen" });
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(full).toBeVisible();
    expect(await full.boundingBox()).toMatchObject({ x: 0, y: 0, width: 844, height: 390 });
    expect((await chart.boundingBox())!.height).toBeGreaterThan(200);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(full).toBeHidden();
  });

  test("marks a strategy, and draws a line that a finger can move", async ({ page }) => {
    test.skip(test.info().project.name !== "chromium", "Only Chromium can pretend to be touched");
    await page.goto("/dashboard/markets");
    const chart = page.getByRole("slider", { name: "QQQ price" });
    await expect(chart.locator("canvas").first()).toBeVisible();
    await page.getByRole("button", { name: "Strategies" }).tap();
    await page.getByRole("button", { name: /^MACD crossover/ }).tap();
    await expect(page.getByText(/signals on this chart/)).toBeVisible();

    await page.getByRole("button", { name: "Draw" }).tap();
    const tools = page.getByRole("group", { name: "Drawing tools" });
    await tools.getByText("Line", { exact: true }).tap();
    await chart.evaluate((el) => el.scrollIntoView({ block: "center" }));
    const box = (await chart.boundingBox())!;
    const touch = await page.context().newCDPSession(page);
    const swipe = async (from: [number, number], to: [number, number]) => {
      const at = ([x, y]: [number, number]) => [{ x: box.x + x, y: box.y + y }];
      await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(from) });
      for (const part of [0.3, 0.6, 1]) {
        const now = [0, 1].map((side) => from[side] + (to[side] - from[side]) * part);
        await touch.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: at(now as [number, number]),
        });
      }
      await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };
    const saved = () =>
      page.evaluate(() => JSON.parse(localStorage.getItem("chart-drawings") ?? "{}").QQQ ?? []);
    await swipe([60, 60], [180, 140]);
    await expect.poll(async () => (await saved()).length).toBe(1);
    const [before] = await saved();
    expect(before.places[1].time).toBeGreaterThan(before.places[0].time);
    expect(before.places[1].price).toBeLessThan(before.places[0].price);

    // The end that was just drawn, taken higher. The start stays where it was
    await swipe([180, 140], [200, 40]);
    await expect
      .poll(async () => (await saved())[0].places[1].price)
      .toBeGreaterThan(before.places[1].price);
    expect((await saved())[0].places[0]).toEqual(before.places[0]);

    await tools.getByRole("button", { name: "Delete" }).tap();
    await expect.poll(saved).toEqual([]);
  });
});
