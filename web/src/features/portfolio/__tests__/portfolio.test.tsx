// SYNTHETIC: every holding, price and exchange rate here is made up
import type { RatesAnswer } from "@/features/money/lib/currencies";
import type { Kinds } from "@/features/own-figures/lib/fields";
import { ownBook, today } from "@/features/own-figures/lib/figures";
import { RATES } from "@/test/rates";
import { renderWithProviders } from "@/test/test-utils";
import { MantineProvider } from "@mantine/core";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RealPortfolio } from "../components/portfolio-page";

const show = (rates: RatesAnswer = { rates: RATES, old: false }, tab = "overview") => {
  window.history.replaceState(null, "", `/?tab=${tab}`);
  return renderWithProviders(
    <MantineProvider>
      <RealPortfolio rates={rates} />
    </MantineProvider>,
  );
};
const NO_RATES: RatesAnswer = { rates: null, problem: "The rates can’t be reached." };
const figure = (label: string) => screen.getByText(label).nextElementSibling!.textContent;
const panel = (name: string) => within(screen.getByRole("region", { name }));

const holding = (more: Partial<Kinds["holdings"]> = {}): Kinds["holdings"] => ({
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

beforeEach(() => {
  localStorage.clear();
  ownBook.add("holdings", [
    holding({ paid: 8 }),
    holding({ account: "Broker B" }),
    holding({ name: "Savings", place: "Cash", amount: 500, price: 1, currency: "SGD" }),
    holding({ name: "Card", place: "Loans", amount: 40, price: 1, currency: "SGD" }),
    holding({ name: "UNPRICED", price: null }),
    holding({ name: "OLD", amount: 1, price: 1, asOf: "2026-01-01" }),
  ]);
});

it("adds everything up in Singapore dollars, and in US dollars when asked", async () => {
  show();
  // 101 + 100 in US dollars at 1.5, and 460 more after the loan
  expect(figure("Total in Singapore dollars")).toBe("S$761.50");
  expect(screen.getByText("Leaves out 1 holding with no known price")).toBeInTheDocument();
  expect(figure("You owe")).toBe("S$40.00");
  expect(figure("Gain on what you paid")).toBe("+S$30.00");
  expect(screen.getByText(/1 US dollar was 1.5000 Singapore dollars on 2 Jan 2026/)).toBeVisible();

  await userEvent.click(screen.getByRole("radio", { name: "USD" }));
  // Each holding is rounded to the cent first, so that the table adds up to it
  expect(figure("Total in US dollars")).toBe("$507.66");
});

it("splits the total by account, and adds up one share held in two", async () => {
  show();
  await userEvent.click(screen.getByRole("radio", { name: "Account" }));
  expect(panel("Where it is").getByText("Broker B").parentElement).toHaveTextContent("S$150.00");
  await userEvent.click(screen.getByRole("link", { name: "Risk" }));
  expect(figure("Your biggest holding")).toBe("TEST, 37.4%");
  expect(screen.getByText(/across 2 accounts/)).toBeInTheDocument();
  expect(figure("A 10% fall")).toBe("−S$30.15");
});

it("points out what has no price or is old, and opens it to be put right", async () => {
  show();
  const checks = panel("Worth checking");
  expect(checks.getByText("No price, so it isn’t in the total")).toBeInTheDocument();
  expect(checks.getByText(/from 1 Jan 2026, \d+ days ago/)).toBeInTheDocument();
  expect(checks.getAllByRole("button")).toHaveLength(2);
  await userEvent.click(checks.getByRole("button", { name: "Update UNPRICED" }));
  expect(await screen.findByRole("textbox", { name: /^Name/ })).toHaveValue("UNPRICED");
});

it("counts only what needs no exchange rate when there isn't one, and says so", () => {
  show(NO_RATES);
  expect(figure("Total in Singapore dollars")).toBe("S$460.00");
  expect(screen.getByRole("status")).toHaveTextContent(/The rates can’t be reached/);
  expect(screen.getByText(/and 3 holdings with no exchange rate/)).toBeInTheDocument();
});

it("doesn't call a total zero when nothing in it can be counted", () => {
  localStorage.clear();
  ownBook.add("holdings", [holding()]);
  show(NO_RATES);
  expect(figure("Total in Singapore dollars")).toBe("Unknown");
});

it("keeps each price in its own currency in the table", () => {
  show(undefined, "holdings");
  const table = screen.getByRole("table", { name: "Holdings" });
  expect(within(table).getAllByText("$10.00")).toHaveLength(2);
  expect(within(table).getByText("S$500.00")).toBeInTheDocument();
});

it("marks an exchange rate that's old", () => {
  show({ rates: RATES, old: true });
  expect(screen.getByText(/This exchange rate is old/)).toBeInTheDocument();
});

it("draws the history in the currency shown", () => {
  vi.useFakeTimers({ now: new Date(2026, 0, 5, 12), toFake: ["Date"] });
  localStorage.clear();
  ownBook.add("holdings", [holding({ asOf: "2026-01-05" })]);
  vi.setSystemTime(new Date(2026, 0, 6, 12));
  ownBook.add("holdings", [holding({ asOf: "2026-01-06", currency: "SGD" })]);
  show(undefined, "history");
  vi.useRealTimers();
  expect(figure("On 6 Jan 2026")).toBe("S$250.00");
  expect(figure("Since 5 Jan 2026")).toBe("+S$100.00");
});
