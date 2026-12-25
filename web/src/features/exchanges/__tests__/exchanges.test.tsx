// SYNTHETIC: every balance and price here is made up
import { GET } from "@/app/api/exchanges/route";
import { renderWithProviders } from "@/test/test-utils";
import { MantineProvider } from "@mantine/core";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ExchangeAccounts } from "../components/exchange-accounts";
import type { Exchanges } from "../lib/exchanges";

const NONE: Exchanges = { accounts: [], possible: ["Fake exchange"] };
const HELD: Exchanges = {
  possible: ["Fake exchange", "Broken exchange"],
  accounts: [
    {
      name: "Fake exchange",
      problem: null,
      held: {
        at: "2028-01-04T15:00:00+00:00",
        coins: [
          { name: "ETH", amount: 1.5, price: 2000 },
          { name: "TINY", amount: 1000, price: 0.0012 },
          { name: "ODD", amount: 7, price: null },
        ],
        cash: [{ name: "", currency: "SGD", amount: 20.5 }],
        split: [{ name: "Staking", currency: "SGD", amount: 9.1 }],
      },
    },
    { name: "Broken exchange", problem: "This key can do more than read.", held: null },
  ],
};
const engine = vi.fn<typeof fetch>();

beforeEach(() => {
  engine.mockReset().mockImplementation(async () => Response.json(HELD));
  vi.stubGlobal("fetch", engine);
  vi.stubEnv("REAL_PRICES", "on");
  vi.stubEnv("VERCEL", undefined);
  vi.stubEnv("ENGINE_PORT", undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const open = () =>
  renderWithProviders(
    <MantineProvider>
      <ExchangeAccounts />
    </MantineProvider>,
  );
const ask = (host = "localhost:3000") =>
  GET(new Request("http://localhost:3000/api/exchanges", { headers: { host } }));

it("shows what's held, and leaves a coin with no price out of the total", async () => {
  open();
  const table = await screen.findByRole("table", { name: "Coins in your Fake exchange" });
  expect(within(table).getByRole("row", { name: /ETH/ })).toHaveTextContent("$3,000.00");
  expect(within(table).getByRole("row", { name: /TINY/ })).toHaveTextContent("$0.0012");
  const odd = within(table).getByRole("row", { name: /ODD/ });
  expect(within(odd).getAllByText("No price")).toHaveLength(2);
  expect(screen.getByText("Coins").nextElementSibling).toHaveTextContent("$3,001.20");
  expect(screen.getByText("Leaves out 1 coin with no price")).toBeInTheDocument();
  expect(screen.getByText("Cash, SGD").nextElementSibling).toHaveTextContent("20.50 SGD");
  expect(screen.getByText("Staking: 9.10 SGD")).toBeInTheDocument();
});

it("says why one exchange failed beside the one that worked", async () => {
  open();
  const failed = await screen.findByRole("region", { name: "In your Broken exchange" });
  expect(within(failed).getByRole("alert")).toHaveTextContent("This key can do more than read.");
  expect(within(failed).queryByRole("table")).not.toBeInTheDocument();
});

it("says how to add one when there's no key", async () => {
  engine.mockImplementation(async () => Response.json(NONE));
  open();
  expect(await screen.findByText(/docs\/exchanges\.md/)).toHaveTextContent("Fake exchange");
});

it("shows a failure as one, and asks again when told to", async () => {
  engine.mockResolvedValueOnce(Response.json({ problem: "It’s away." }, { status: 503 }));
  open();
  expect(await screen.findByRole("alert")).toHaveTextContent("It’s away.");
  await userEvent.click(screen.getByRole("button", { name: "Refresh exchanges" }));
  expect(await screen.findByText("Staking: 9.10 SGD")).toBeInTheDocument();
});

it("passes balances on to the owner's computer, and never keeps them", async () => {
  const answer = await ask();
  expect(await answer.json()).toEqual(HELD);
  expect(answer.headers.get("cache-control")).toBe("no-store");
  expect(engine.mock.calls[0][0]).toBe("http://127.0.0.1:8765/exchanges");
});

it("never asks for balances anywhere else", async () => {
  expect((await ask("192.168.1.5:3000")).status).toBe(403);
  vi.stubEnv("VERCEL", "1");
  expect((await ask()).status).toBe(403);
  vi.stubEnv("VERCEL", undefined);
  vi.stubEnv("REAL_PRICES", undefined);
  expect((await ask()).status).toBe(403);
  expect(engine).not.toHaveBeenCalled();
});

it("says so when the engine isn't running or sends something else", async () => {
  engine.mockRejectedValueOnce(new TypeError("fetch failed"));
  expect((await ask()).status).toBe(503);
  engine.mockResolvedValueOnce(Response.json({ odd: 1 }));
  expect((await ask()).status).toBe(503);
});
