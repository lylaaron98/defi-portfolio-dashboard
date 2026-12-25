// SYNTHETIC: every pool, price and trade here is made up
import PoolsRoute from "@/app/dashboard/liquidity-pools/page";
import SwapRoute from "@/app/dashboard/swap/page";
import { renderWithProviders } from "@/test/test-utils";
import { MantineProvider } from "@mantine/core";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
const host = vi.hoisted(() => ({ name: "localhost:3000" }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: host.name }) }));

const pool = (id: string, second: string, fee: number, price: number) => ({
  id,
  tokens: ["ETH", second],
  exchange: "Made-up exchange",
  type: "concentrated liquidity",
  fee,
  first: "2028-01-03T00:05:00+00:00",
  last: "2028-01-05T23:50:00+00:00",
  days: [
    { day: "2028-01-03", price: price - 10, volume: 1_500_000, trades: 900 },
    { day: "2028-01-05", price, volume: 2_000_000, trades: 1234 },
  ],
});
const stored = {
  credits: ["A made-up record keeper"],
  pools: [pool("one", "USDC", 0.05, 101.5), pool("two", "USDT", 0.3, 102.25)],
};

const engine = vi.fn();
const show = async () =>
  renderWithProviders(<MantineProvider>{await PoolsRoute()}</MantineProvider>);

beforeEach(() => {
  host.name = "localhost:3000";
  vi.stubEnv("REAL_PRICES", "on");
  vi.stubEnv("VERCEL", "");
  vi.stubGlobal("fetch", engine);
  engine.mockReset().mockImplementation(async () => Response.json(stored));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("shows real pools with their source, fee, type and length of history", async () => {
  await show();
  expect(screen.getByText(/Figures from A made-up record keeper\./)).toBeInTheDocument();
  expect(screen.queryByText("Sample data")).not.toBeInTheDocument();
  expect(screen.getByText("$101.50")).toBeInTheDocument();
  // 0.05% and 0.3% of $2,000,000
  expect(screen.getByText("$1K")).toBeInTheDocument();
  expect(screen.getByText("$6K")).toBeInTheDocument();
  expect(screen.getByText("Concentrated liquidity")).toBeInTheDocument();
  expect(screen.getByText("3 days")).toBeInTheDocument();
  expect(screen.getByText("3 Jan 2028 to 5 Jan 2028")).toBeInTheDocument();
  expect(document.body.textContent).not.toMatch(/NaN|Infinity|undefined/);
  await userEvent.click(screen.getByRole("button", { name: "ETH / USDT" }));
  expect(screen.getByRole("heading", { name: /ETH \/ USDT, last 2 days/ })).toBeInTheDocument();
});

it.each([
  [
    "what the engine says",
    () => Response.json({ problem: "Nothing yet." }, { status: 503 }),
    "Nothing yet.",
  ],
  ["an answer it can't use", () => Response.json({ pools: [{}] }), /engine isn’t answering/],
  ["no answer", () => Promise.reject(new Error("refused")), /engine isn’t answering/],
])("shows %s as a problem, never samples", async (_, answer, problem) => {
  engine.mockImplementation(async () => answer());
  await show();
  expect(screen.getByRole("alert")).toHaveTextContent(problem);
  expect(screen.queryByText("Sample data")).not.toBeInTheDocument();
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
});

it("shows samples anywhere else, without asking the engine", async () => {
  host.name = "example.com";
  await show();
  expect(screen.getByText("Sample data")).toBeInTheDocument();
  host.name = "localhost:3000";
  vi.stubEnv("VERCEL", "1");
  renderWithProviders(<MantineProvider>{await SwapRoute()}</MantineProvider>);
  expect(engine).not.toHaveBeenCalled();
});
