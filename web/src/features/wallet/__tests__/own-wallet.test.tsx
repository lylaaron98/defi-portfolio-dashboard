// SYNTHETIC: every address and amount here is made up
import { WalletForVisitor } from "@/server/own-wallet";
import { renderWithProviders } from "@/test/test-utils";
import { MantineProvider } from "@mantine/core";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { headers } from "next/headers";
import { OwnWallet } from "../components/own-wallet";
import { looksSecret, type Wallet } from "../lib/wallet";

vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));

vi.mock("next/navigation", async () => ({
  ...(await import("@/test/search-params")),
  useRouter: () => ({ refresh: vi.fn() }),
}));

const ADDRESS = `0x${"a".repeat(40)}`;
const EMPTY: Wallet = { ready: true, wallets: [], holdings: null };
const HELD: Wallet = {
  ready: true,
  wallets: [{ name: "Main", address: ADDRESS, value: 3000.01 }],
  holdings: {
    source: "Fake node",
    pricesFrom: "Fake prices",
    block: 1234567,
    at: "2028-01-04T15:00:00+00:00",
    lookedFor: ["ETH", "SAMPLE", "USDC"],
    coins: [
      { name: "ETH", address: null, amount: 1.5, price: 2000.005, value: 3000.01 },
      { name: "SAMPLE", address: `0x${"c".repeat(40)}`, amount: 7, price: null, value: null },
    ],
  },
};

let content: Wallet;
let problem: string | null;
const sent: [string | undefined, unknown][] = [];

beforeEach(() => {
  content = EMPTY;
  problem = null;
  sent.length = 0;
  vi.stubEnv("VERCEL", undefined);
  vi.stubGlobal("fetch", async (address: string, init?: RequestInit) => {
    if (address === "/api/exchanges") return Response.json({ accounts: [], possible: ["Fake"] });
    if (problem) return Response.json({ problem }, { status: 503 });
    if (!init?.method) return Response.json(content);
    sent.push([init.method, JSON.parse(String(init.body))]);
    content = init.method === "POST" ? HELD : EMPTY;
    return Response.json({ saved: true });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const open = () =>
  renderWithProviders(
    <MantineProvider>
      <OwnWallet />
    </MantineProvider>,
  );

it("asks for an address first, with no samples, then shows its real balances", async () => {
  open();
  expect(await screen.findByText("Show your own wallet")).toBeInTheDocument();
  expect(screen.queryByText("Sample data")).not.toBeInTheDocument();
  await userEvent.type(screen.getByRole("textbox", { name: "Public address" }), ADDRESS);
  await userEvent.click(screen.getByRole("button", { name: "Add address" }));
  const table = await screen.findByRole("table", { name: "Balances" });
  expect(sent).toEqual([["POST", { name: "", address: ADDRESS }]]);
  expect(within(table).getByRole("row", { name: /ETH/ })).toHaveTextContent("$3,000.01");
  expect(screen.queryByText("Sample data")).not.toBeInTheDocument();
  expect(screen.queryByText("Accounts and Cards")).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: /Check on Etherscan/ })).toHaveAttribute(
    "href",
    `https://etherscan.io/address/${ADDRESS}`,
  );
});

it("says no price, not zero, and leaves that coin out of the total", async () => {
  content = HELD;
  open();
  const row = await screen.findByRole("row", { name: /SAMPLE/ });
  expect(within(row).getAllByText("No price")).toHaveLength(2);
  expect(row).not.toHaveTextContent("$");
  expect(screen.getByText("Now").nextElementSibling).toHaveTextContent("$3,000.01");
  expect(screen.getByText("Leaves out 1 coin with no price")).toBeInTheDocument();
});

it("shows no total at all when nothing held has a price", async () => {
  content = { ...HELD, holdings: { ...HELD.holdings!, coins: [HELD.holdings!.coins[1]] } };
  open();
  await screen.findByRole("row", { name: /SAMPLE/ });
  expect(screen.getByText("Now").nextElementSibling).toHaveTextContent("No price");
});

it("shows a failure as one, with no samples in its place", async () => {
  problem = "The node is away.";
  open();
  expect(await screen.findByRole("alert")).toHaveTextContent("The node is away.");
  expect(screen.queryByText("Sample data")).not.toBeInTheDocument();
  expect(document.body).not.toHaveTextContent("$");
  problem = null;
  content = HELD;
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("table", { name: "Balances" })).toBeInTheDocument();
});

it("removes an address only after asking", async () => {
  content = HELD;
  open();
  await userEvent.click(await screen.findByRole("button", { name: "Remove Main" }));
  expect(sent).toEqual([]);
  await userEvent.click(screen.getByRole("button", { name: "Yes, remove Main" }));
  expect(await screen.findByText("Show your own wallet")).toBeInTheDocument();
  expect(sent).toEqual([["DELETE", { address: ADDRESS }]]);
});

it("never sends a private key or recovery phrase, and clears it from the box", async () => {
  open();
  const box = await screen.findByRole("textbox", { name: "Public address" });
  await userEvent.type(box, "f".repeat(64));
  await userEvent.click(screen.getByRole("button", { name: "Add address" }));
  expect(screen.getByRole("alert")).toHaveTextContent(/private key or recovery phrase/);
  expect(box).toHaveValue("");
  expect(sent).toEqual([]);
  expect(looksSecret(Array(12).fill("word").join("  "))).toBe(true);
  expect(looksSecret(ADDRESS)).toBe(false);
});

it("asks for a private folder before it takes an address", async () => {
  content = { ...EMPTY, ready: false };
  open();
  expect(await screen.findByText(/PRIVATE_DIR/)).toBeInTheDocument();
  expect(screen.queryByRole("textbox", { name: "Public address" })).not.toBeInTheDocument();
});

it("opens on the owner's computer with everything it needs", async () => {
  content = HELD;
  vi.stubEnv("REAL_PRICES", "on");
  vi.mocked(headers).mockResolvedValue(new Headers({ host: "localhost:3000" }) as never);
  // Without the tests' own providers, so a missing one shows
  render(<MantineProvider>{await WalletForVisitor()}</MantineProvider>);
  expect(await screen.findByRole("table", { name: "Balances" })).toBeInTheDocument();
  expect(await screen.findByRole("region", { name: "On exchanges" })).toBeInTheDocument();
  vi.mocked(headers).mockResolvedValue(new Headers() as never);
});

it.each([
  ["demo", /Every figure is made up/],
  ["real", /only show when you run the app on your own computer/],
])("asks for no address on the public site in the %s account", async (account, says) => {
  vi.stubGlobal("fetch", () => expect.fail("It asked for real balances."));
  vi.mocked(headers).mockResolvedValueOnce(
    new Headers({ cookie: `account-in-use=${account}` }) as never,
  );
  renderWithProviders(<MantineProvider>{await WalletForVisitor()}</MantineProvider>);
  expect(screen.getByText(says)).toBeInTheDocument();
  expect(screen.queryByRole("textbox", { name: "Public address" })).not.toBeInTheDocument();
});
