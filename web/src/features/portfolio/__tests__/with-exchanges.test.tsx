// SYNTHETIC: every holding, balance, price and exchange rate here is made up
import PortfolioRoute from "@/app/dashboard/portfolio/page";
import type { Exchanges } from "@/features/exchanges/lib/exchanges";
import type { Kinds } from "@/features/own-figures/lib/fields";
import { ownBook, today } from "@/features/own-figures/lib/figures";
import { renderWithProviders } from "@/test/test-utils";
import { MantineProvider } from "@mantine/core";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { headers } from "next/headers";

vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next/navigation", async () => ({
  ...(await import("@/test/search-params")),
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("@/server/exchange-rates", () => import("@/test/rates"));

const HELD: Exchanges = {
  possible: ["Fake app"],
  accounts: [
    {
      name: "Fake app",
      problem: null,
      held: {
        at: new Date().toISOString(),
        coins: [
          { name: "ETH", amount: 2, price: 100 },
          { name: "TINY", amount: 1000, price: 0.0012 },
          { name: "ODD", amount: 7, price: null },
        ],
        cash: [
          { name: "", currency: "SGD", amount: 20 },
          { name: "", currency: "XTS", amount: 5 },
        ],
        split: [{ name: "Staking", currency: "USD", amount: 900 }],
      },
    },
  ],
};
const BROKEN = { name: "Broken app", problem: "This key can do more than read.", held: null };
const answers = vi.fn<typeof fetch>();
const onHost = (host: string) =>
  vi
    .mocked(headers)
    .mockResolvedValue(new Headers({ host, cookie: "account-in-use=real" }) as never);

beforeEach(() => {
  localStorage.clear();
  answers.mockReset().mockImplementation(async () => Response.json(HELD));
  vi.stubGlobal("fetch", answers);
  vi.stubEnv("REAL_PRICES", "on");
  vi.stubEnv("VERCEL", undefined);
  onHost("localhost:3000");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.mocked(headers).mockResolvedValue(new Headers() as never);
});

const open = async (tab = "overview") => {
  window.history.replaceState(null, "", `/?tab=${tab}`);
  return renderWithProviders(<MantineProvider>{await PortfolioRoute()}</MantineProvider>);
};
const figure = (label: string) => screen.getByText(label).nextElementSibling!.textContent;
const total = () => figure("Total in Singapore dollars");
const checks = () => within(screen.getByRole("region", { name: "Worth checking" }));
const typed = (more: Partial<Kinds["holdings"]> = {}): Kinds["holdings"] => ({
  name: "TEST",
  place: "Shares and options",
  amount: 10,
  currency: "USD",
  price: 10,
  paid: null,
  asOf: today(),
  account: "Broker A",
  note: "",
  ...more,
});

it("adds what an exchange holds to what's typed in, and keeps it nowhere", async () => {
  ownBook.add("holdings", [typed()]);
  const before = JSON.stringify(localStorage);
  await open();
  // 100 typed, 200 of ETH and 1.20 of TINY in US dollars at 1.5, then 20 in cash
  expect(await screen.findByText(/^Includes your Fake app, read /)).toBeInTheDocument();
  expect(total()).toBe("S$471.80");
  // The product split repeats money already counted, so it's never added
  expect(screen.queryByText(/Staking/)).not.toBeInTheDocument();
  expect(screen.getByText("Leaves out 2 holdings with no known price")).toBeInTheDocument();
  expect(checks().getByText("XTS cash")).toBeInTheDocument();
  expect(JSON.stringify(localStorage)).toBe(before);
});

it("shows exchange balances on their own, with nothing to change by hand", async () => {
  await open("holdings");
  const table = await screen.findByRole("table", { name: "Holdings" });
  expect(within(table).getByText("$0.0012")).toBeInTheDocument();
  expect(within(table).getAllByText("Automatic")).toHaveLength(5);
  expect(within(table).queryByRole("button", { name: /^Change/ })).not.toBeInTheDocument();
});

it.each([
  ["the same account, spelled another way", { account: "fake", name: "Ether" }, true],
  ["the same coin with no account named", { account: "", name: "eth" }, true],
  ["the same coin somewhere else", { account: "Ledger", name: "ETH" }, false],
  ["another kind of holding there", { account: "Fake app", place: "Vaults" }, false],
  ["one with no price, which isn't counted", { account: "Fake app", price: null }, false],
] as const)("warns about counting twice: %s", async (_, more, warned) => {
  ownBook.add("holdings", [typed({ place: "Coins", ...more })]);
  await open();
  await screen.findByText(/^Includes your Fake app/);
  expect(checks().queryAllByText(/may be counted twice/)).toHaveLength(warned ? 1 : 0);
});

it("says which exchange is missing from the total", async () => {
  ownBook.add("holdings", [typed()]);
  answers.mockImplementation(async () =>
    Response.json({ ...HELD, accounts: [...HELD.accounts, BROKEN] }),
  );
  await open();
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("Not in the total: Broken app");
  expect(alert).toHaveTextContent("This key can do more than read.");
  expect(total()).toBe("S$471.80");
});

it("stops counting an earlier answer once an exchange can't be asked", async () => {
  ownBook.add("holdings", [typed()]);
  await open();
  const again = await screen.findByRole("button", { name: "Refresh exchanges" });
  answers.mockImplementation(async () =>
    Response.json({ problem: "The engine isn’t answering." }, { status: 503 }),
  );
  await userEvent.click(again);
  expect(await screen.findByRole("alert")).toHaveTextContent("The engine isn’t answering.");
  expect(total()).toBe("S$150.00");
  expect(screen.queryByText(/^Includes/)).not.toBeInTheDocument();
});

it("says the total isn't complete while it's reading, and doesn't say there's nothing", async () => {
  answers.mockReturnValue(new Promise(() => {}));
  const { unmount } = await open();
  expect(screen.getByText(/They aren’t in the total yet/)).toBeInTheDocument();
  expect(screen.queryByText("No holdings yet")).not.toBeInTheDocument();
  unmount();

  ownBook.add("holdings", [typed()]);
  await open();
  expect(screen.getByText(/They aren’t in the total yet/)).toBeInTheDocument();
  expect(total()).toBe("S$150.00");
});

it("asks no exchange on the public site", async () => {
  ownBook.add("holdings", [typed()]);
  onHost("example.com");
  await open();
  expect(total()).toBe("S$150.00");
  expect(answers).not.toHaveBeenCalled();
});
