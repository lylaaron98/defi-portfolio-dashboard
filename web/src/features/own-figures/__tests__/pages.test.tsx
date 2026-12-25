// SYNTHETIC: every holding and trade here is made up
import PortfolioRoute from "@/app/dashboard/portfolio/page";
import SettingsRoute from "@/app/dashboard/settings/page";
import TradingRoute from "@/app/dashboard/trading/page";
import { renderWithProviders } from "@/test/test-utils";
import { MantineProvider } from "@mantine/core";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { KEY, ownBook } from "../lib/figures";

vi.mock("next/navigation", async () => ({
  ...(await import("@/test/search-params")),
  useRouter: () => ({ refresh: vi.fn() }),
}));

vi.mock("@/server/exchange-rates", () => import("@/test/rates"));

const show = (page: ReactNode) => renderWithProviders(<MantineProvider>{page}</MantineProvider>);
const click = async (name: string | RegExp) =>
  userEvent.click(await screen.findByRole("button", { name }));
const fill = async (name: RegExp, text: string) =>
  userEvent.type(await screen.findByRole("textbox", { name }), text);
const upload = async (name: string, text: string) => {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  const file = new File([text], name);
  // jsdom's files can't be read this way yet
  file.arrayBuffer = async () => new TextEncoder().encode(text).buffer as ArrayBuffer;
  await userEvent.upload(input, file, { applyAccept: false });
};

beforeEach(() => {
  document.cookie = "account-in-use=real";
});
afterEach(() => {
  document.cookie = "account-in-use=; max-age=0";
  ownBook.removeAll();
  vi.unstubAllGlobals();
});

it("shows a holding once it's typed in, then changes and removes it", async () => {
  show(await PortfolioRoute());
  expect(screen.getByText("No holdings yet")).toBeInTheDocument();
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  await click("Add your own");
  await click("Save");
  expect(await screen.findAllByText("This is missing")).toHaveLength(3);
  expect(screen.getByRole("textbox", { name: /^Name/ })).toHaveFocus();

  await fill(/^Name/, "TESTCOIN");
  await userEvent.click(
    within(screen.getByRole("dialog")).getByRole("combobox", { name: /^Kind/ }),
  );
  // The page behind has the same choice in its own list, further up
  const choices = await screen.findAllByRole("option", { name: "Coins", hidden: true });
  await userEvent.click(choices[choices.length - 1]);
  await fill(/^Amount/, "2");
  await fill(/^Price each/, "1,500");
  await fill(/^Paid each/, "1000");
  await click("Save");

  await userEvent.click(await screen.findByRole("link", { name: "Holdings" }));
  const table = await screen.findByRole("table", { name: "Holdings" });
  expect(within(table).getAllByRole("row")).toHaveLength(2);
  expect(within(table).getByText("S$4,500.00")).toBeInTheDocument();
  expect(within(table).getByText("+S$1,500.00")).toBeInTheDocument();
  expect(screen.queryByText("Sample data")).not.toBeInTheDocument();

  await click("Change TESTCOIN");
  expect(await screen.findByRole("textbox", { name: /^Amount/ })).toHaveValue("2");
  await click("Remove");
  await click("Yes, remove it");
  expect(await screen.findByText("No holdings yet")).toBeInTheDocument();
});

it("shows an uploaded file's lines and problems before saving any of them", async () => {
  show(await TradingRoute({ searchParams: Promise.resolve({}) }));
  await click("Add your own");
  await userEvent.click(await screen.findByRole("radio", { name: "Upload a file" }));
  const head =
    "Simulation,Date,What was traded,Bought at in US dollars,Sold at in US dollars,Shares";
  await upload("trades.csv", `${head}\nMine,3/4/2025,TEST,10,12,5\nMine,3/4/2025,TEST,ten,12,5\n`);

  await click("3 Apr 2025");
  expect(
    await screen.findByText(/Line 3: Bought at in US dollars has to be a number/),
  ).toBeVisible();
  expect(localStorage.getItem(KEY)).toBeNull();
  await click("Add 1 trade, leave out 1");

  await userEvent.click(screen.getByRole("link", { name: "Trades" }));
  expect(await screen.findByRole("table", { name: "Trades by Mine" })).toHaveTextContent("+$10.00");
  expect(screen.getByText("Too few trades to judge")).toBeInTheDocument();
  expect(screen.queryByText("Sample data")).not.toBeInTheDocument();
  expect(screen.queryByText("Wide gap")).not.toBeInTheDocument();
  expect(document.body.textContent).not.toMatch(/NaN|Infinity|undefined/);
});

it("says a new simulation can't run by itself yet", async () => {
  show(await TradingRoute({ searchParams: Promise.resolve({}) }));
  await click("Add your own");
  await fill(/^Simulation/, "Mine");
  await click("Save");
  expect(await screen.findByText("Add its trades to see how it did.")).toBeInTheDocument();
  expect(screen.getByText(/the app can’t run a simulation by itself yet/)).toBeInTheDocument();
});

it("explains what AI needs when there's no key", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ ready: "elsewhere" }));
  show(await PortfolioRoute());
  await click("Add your own");
  await userEvent.click(await screen.findByRole("radio", { name: "Use AI" }));
  expect(await screen.findByText("AI isn’t set up here")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Read it" })).not.toBeInTheDocument();
});

it("shows what AI read, and saves it only once it's agreed to", async () => {
  const rows = [{ name: "TEST", place: "Coins", amount: "3", price: "", paid: "", note: "" }];
  vi.stubGlobal("fetch", async (_: string, asked?: RequestInit) =>
    Response.json(asked ? { rows } : { ready: "yes" }),
  );
  show(await PortfolioRoute());
  await click("Add your own");
  await userEvent.click(await screen.findByRole("radio", { name: "Use AI" }));
  await fill(/^Your holdings/, "3 TEST");
  await click("Read it");
  expect(await screen.findByText(/AI can misread things/)).toBeInTheDocument();
  expect(localStorage.getItem(KEY)).toBeNull();
  await click("Add 1 holding");
  expect(await screen.findByText(/Leaves out 1 holding/)).toBeInTheDocument();
});

it("shows neither samples nor a guess when saved figures can't be read", async () => {
  localStorage.setItem(KEY, "damaged");
  show(await PortfolioRoute());
  expect(screen.getByText("Your saved figures can’t be read")).toBeInTheDocument();
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
});

it("brings a backup back from Settings, and removes everything only when sure", async () => {
  show(await SettingsRoute({ searchParams: Promise.resolve({}) }));
  await upload(
    "backup.json",
    JSON.stringify({
      version: 1,
      holdings: [
        { id: "a", name: "TEST", place: "Cash", amount: 5, price: 1, paid: null, note: "" },
      ],
      simulations: [],
      trades: [],
      totals: { "2026-01-05": 5 },
    }),
  );
  await click("Bring it back");
  expect(screen.getByText("Your backup is back.")).toBeInTheDocument();
  await click("Remove everything");
  expect(localStorage.getItem(KEY)).not.toBeNull();
  await click("Yes, remove everything");
  expect(localStorage.getItem(KEY)).toBeNull();
});
