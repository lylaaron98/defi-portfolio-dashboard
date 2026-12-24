import { DashboardOverview } from "@/features/dashboard/components/dashboard-overview";
import { DashboardShell } from "@/features/dashboard/components/dashboard-shell";
import { renderWithProviders } from "@/test/test-utils";
import { MantineProvider } from "@mantine/core";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

// SYNTHETIC: every figure on the page comes from the app's own made-up sample
let pathname = "/dashboard";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));
vi.mock("@/features/wallet/hooks/useWallet", () => ({ useWallet: () => ({}) }));
vi.mock("@/features/wallet/components/ConnectWalletButton", () => ({
  ConnectWalletButton: () => <button>Connect Wallet</button>,
}));

const dollars = (text: string | null) => Number(text?.replace(/[$,]/g, ""));

describe("DashboardOverview", () => {
  it("labels its figures as sample data and claims nothing is live", async () => {
    renderWithProviders(
      <MantineProvider>
        <DashboardOverview />
      </MantineProvider>,
    );
    expect(await screen.findByText("Sample data", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.queryByText(/live/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/%/)).not.toBeInTheDocument();
  });

  it("offers no buttons, because nothing on it can act yet", async () => {
    renderWithProviders(
      <MantineProvider>
        <DashboardOverview />
      </MantineProvider>,
    );
    await screen.findByText("Sample data", {}, { timeout: 3000 });
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("shows a crypto total that matches the coins under it", async () => {
    renderWithProviders(
      <MantineProvider>
        <DashboardOverview />
      </MantineProvider>,
    );
    const total = (await screen.findByText("Crypto", {}, { timeout: 3000 })).nextElementSibling;
    const coins = ["$2,833.52", "$9,222.81", "$10,000.00"].map((value) =>
      dollars(screen.getByText(value).textContent),
    );
    expect(dollars(total!.textContent)).toBeCloseTo(
      coins.reduce((sum, value) => sum + value, 0),
      2,
    );
  });
});

describe("DashboardShell", () => {
  const renderShell = () =>
    renderWithProviders(
      <MantineProvider>
        <DashboardShell>content</DashboardShell>
      </MantineProvider>,
    );

  it("closes the phone menu after a page is picked", async () => {
    renderShell();
    await userEvent.click(screen.getByRole("button", { name: "Open menu" }));
    expect(screen.getByRole("button", { name: "Close menu" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "Markets" }));
    expect(screen.getByRole("button", { name: "Open menu" })).toBeInTheDocument();
  });

  it.each([
    ["/dashboard/markets", "Markets"],
    ["/dashboard", "Wallet"],
  ])("marks the current page at %s", (path, name) => {
    pathname = path;
    renderShell();
    expect(screen.getByRole("link", { current: "page" })).toHaveTextContent(name);
  });

  it("gives every control a name", () => {
    renderShell();
    for (const control of [...screen.getAllByRole("button"), ...screen.getAllByRole("link")]) {
      expect(control).toHaveAccessibleName();
    }
  });
});
