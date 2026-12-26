import type { Account, Role } from "@/features/accounts/lib/access";
import { DashboardOverview } from "@/features/dashboard/components/dashboard-overview";
import { DashboardShell } from "@/features/dashboard/components/dashboard-shell";
import { ExchangeForm } from "@/features/dashboard/components/exchange-form";
import { setMenuPlace } from "@/features/dashboard/lib/menu-place";
import { renderWithProviders } from "@/test/test-utils";
import { MantineProvider } from "@mantine/core";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

// SYNTHETIC: every figure on the page comes from the app's own made-up sample
let pathname = "/dashboard";
const push = vi.fn();
vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  useRouter: () => ({ push }),
}));

const dollars = (text: string | null) => Number(text?.replace(/[$,]/g, ""));

describe("DashboardOverview", () => {
  const renderOverview = async () => {
    renderWithProviders(
      <MantineProvider>
        <DashboardOverview />
      </MantineProvider>,
    );
    await screen.findByText("Sample data");
  };

  it("labels its figures as sample data and claims nothing is live", async () => {
    await renderOverview();
    expect(screen.getByText(/Every figure is made up/)).toBeInTheDocument();
    expect(screen.queryByText(/\blive\b/i)).not.toBeInTheDocument();
  });

  it("shows totals that match the figures under them", async () => {
    await renderOverview();
    const shown = (label: string) =>
      dollars(screen.getByText(label).nextElementSibling!.textContent);
    // Each figure counts up on its own, so wait until all three have settled
    await waitFor(
      () => {
        expect(shown("Crypto")).toBe(22056.33);
        expect(shown("Fiat")).toBe(100000.72);
        expect(shown("Total Balance")).toBe(122057.05);
      },
      { timeout: 3000 },
    );
    const coins = ["$2,833.52", "$9,222.81", "$10,000.00"].map((value) =>
      dollars(screen.getByText(value).textContent),
    );
    expect(coins.reduce((sum, value) => sum + value, 0)).toBeCloseTo(shown("Crypto"), 2);
    expect(shown("Crypto") + shown("Fiat")).toBeCloseTo(shown("Total Balance"), 2);
  });

  it("says nothing was added when a payment method is asked for", async () => {
    await renderOverview();
    await userEvent.click(screen.getByRole("button", { name: "Add Payment Method" }));
    expect(screen.getByText(/Nothing was added/)).toBeInTheDocument();
  });
});

describe("ExchangeForm", () => {
  const renderForm = () =>
    renderWithProviders(
      <MantineProvider>
        <ExchangeForm />
      </MantineProvider>,
    );

  it("works out what you'd get after the fee", async () => {
    renderForm();
    // (100 - 2.99) / 1889.01
    expect(screen.getByText("0.05135 ETH")).toBeInTheDocument();
    const amount = screen.getByRole("textbox", { name: "Amount" });
    await userEvent.clear(amount);
    await userEvent.type(amount, "2");
    expect(screen.getByText("0 ETH")).toBeInTheDocument();
  });

  it("says nothing was bought", async () => {
    renderForm();
    expect(screen.getByRole("status")).toHaveTextContent("It can’t buy or sell.");
    await userEvent.click(screen.getByRole("button", { name: "Buy" }));
    expect(screen.getByRole("status")).toHaveTextContent("Nothing was bought.");
  });
});

describe("DashboardShell", () => {
  const renderShell = (account: Account | null = null) =>
    renderWithProviders(
      <MantineProvider>
        <DashboardShell account={account}>content</DashboardShell>
      </MantineProvider>,
    );

  afterEach(() => act(() => setMenuPlace("open")));

  it.each([
    ["/dashboard/markets", "Markets"],
    ["/dashboard", "Wallet"],
  ])("marks the current page at %s in both menus", (path, name) => {
    pathname = path;
    renderShell();
    const current = screen.getAllByRole("link", { current: "page" });
    expect(current.map((link) => link.textContent)).toEqual([name, name]);
  });

  it("narrows, opens and moves the menu, and remembers its place", async () => {
    renderShell();
    await userEvent.click(screen.getByRole("button", { name: "Narrow the menu" }));
    expect(localStorage.getItem("menu-place")).toBe("rail");
    await userEvent.click(screen.getByRole("button", { name: "Open the menu" }));
    expect(localStorage.getItem("menu-place")).toBe("open");
    await userEvent.click(screen.getByRole("button", { name: "Use bottom menu" }));
    expect(localStorage.getItem("menu-place")).toBe("dock");
    expect(document.documentElement.dataset.menu).toBe("dock");
  });

  it.each([
    ["/dashboard/wallet", 5],
    ["/dashboard/markets", 6],
  ])("reaches its side's pages from the dock at %s", async (path, behindMore) => {
    pathname = path;
    renderShell();
    const dock = screen.getAllByRole("navigation", { name: "Main" }).at(-1)!;
    // The two sides of the switch, then four pages
    expect(within(dock).getAllByRole("link")).toHaveLength(6);
    await userEvent.click(within(dock).getByRole("button", { name: "More" }));
    const more = await screen.findByRole("dialog");
    expect(await within(more).findAllByRole("link")).toHaveLength(behindMore);
  });

  it.each([
    ["/dashboard/vaults", "Crypto", "Loans", "Options"],
    ["/dashboard/options", "Stocks", "Replay", "Wallet"],
    ["/dashboard/futures", "Stocks", "Futures", "Swap"],
  ])("shows only the pages on one side at %s", (path, side, shown, hidden) => {
    pathname = path;
    renderShell();
    const menu = screen.getAllByRole("navigation", { name: "Main" })[0];
    for (const name of [shown, "Portfolio", "News", "Settings"]) {
      expect(within(menu).getByRole("link", { name })).toBeInTheDocument();
    }
    expect(within(menu).queryByRole("link", { name: hidden })).not.toBeInTheDocument();
    for (const control of screen.getAllByRole("group", { name: "Crypto or stocks" })) {
      expect(within(control).getByRole("link", { current: true })).toHaveTextContent(side);
    }
  });

  it("opens each side on its first page", () => {
    renderShell();
    const [control] = screen.getAllByRole("group", { name: "Crypto or stocks" });
    const links = within(control).getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/dashboard/wallet",
      "/dashboard/markets",
    ]);
  });

  it.each([
    ["/dashboard/swap", "Crypto"],
    ["/dashboard/replay", "Stocks"],
  ])("keeps the side you came from at %s on a page both sides have", (path, side) => {
    pathname = path;
    renderShell().unmount();
    pathname = "/dashboard/news";
    renderShell();
    const [control] = screen.getAllByRole("group", { name: "Crypto or stocks" });
    expect(within(control).getByRole("link", { current: true })).toHaveTextContent(side);
  });

  it("changes side without leaving News, which has different news on each", async () => {
    pathname = "/dashboard/replay";
    renderShell().unmount();
    pathname = "/dashboard/news";
    renderShell();
    const [control] = screen.getAllByRole("group", { name: "Crypto or stocks" });
    const links = within(control).getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual([pathname, pathname]);
    await userEvent.click(links[0]);
    expect(within(control).getByRole("link", { current: true })).toHaveTextContent("Crypto");
    const [menu] = screen.getAllByRole("navigation", { name: "Main" });
    expect(within(menu).getByRole("link", { name: "Wallet" })).toBeInTheDocument();
    await userEvent.click(links[1]);
    expect(within(control).getByRole("link", { current: true })).toHaveTextContent("Stocks");
  });

  it("opens a page from the search box", async () => {
    renderShell();
    await userEvent.type(screen.getByRole("combobox", { name: "Search pages" }), "vau");
    await userEvent.click(await screen.findByRole("option", { name: "Vaults" }));
    expect(push).toHaveBeenCalledWith("/dashboard/vaults");
  });

  const someone = (role: Role): Account => ({
    id: "1",
    name: "Sample Person",
    email: "sample@example.com",
    role,
  });

  it("offers a viewer only the pages they can open, even from a page on the other side", () => {
    pathname = "/dashboard/vaults";
    renderShell().unmount();
    pathname = "/dashboard/news";
    renderShell(someone("viewer"));
    const [menu] = screen.getAllByRole("navigation", { name: "Main" });
    expect(
      within(menu)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual(["Markets", "Options", "Futures", "News", "Settings"]);
    expect(screen.queryByRole("group", { name: "Crypto or stocks" })).not.toBeInTheDocument();
  });

  it("offers Accounts to an admin alone", () => {
    pathname = "/dashboard/news";
    for (const [role, links] of [
      ["admin", 1],
      ["member", 0],
    ] as const) {
      const { unmount } = renderShell(someone(role));
      // The dock keeps it behind More, so only the side menu shows it
      expect(screen.queryAllByRole("link", { name: "Accounts" }).length).toBe(links);
      unmount();
    }
  });

  it("gives every control a name", () => {
    renderShell(someone("admin"));
    for (const control of [...screen.getAllByRole("button"), ...screen.getAllByRole("link")]) {
      expect(control).toHaveAccessibleName();
    }
  });
});
