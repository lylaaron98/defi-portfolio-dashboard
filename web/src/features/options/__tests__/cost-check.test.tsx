// SYNTHETIC: every price and fee here is made up
import { sampleOptions } from "@/server/page-data/samples/options";
import { MantineProvider } from "@mantine/core";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { OptionsPage } from "../components/options-page";
import { TypedCost } from "../components/typed-cost";

const user = userEvent.setup();
const panel = (name: RegExp) => within(screen.getByRole("region", { name }));
const type = async (box: ReturnType<typeof panel>, label: string, value: string) =>
  user.type(await box.findByRole("textbox", { name: label }), value);
const fill = async (values: Record<string, string>) => {
  for (const [label, value] of Object.entries(values)) await type(panel(/Check any/), label, value);
};
const PRICES = { "Share price": "100", Strike: "100", Ask: "2.6", "Days until it expires": "30" };

beforeEach(() => localStorage.clear());

it("works out typed prices, with fees once they're added", async () => {
  render(<TypedCost />, { wrapper: MantineProvider });
  const box = panel(/Check any/);
  await fill(PRICES);
  expect(box.getByText(/Fill in every box/)).toBeInTheDocument();
  await fill({ Bid: "2.40" });
  expect(box.getByText("Total before fees").nextSibling).toHaveTextContent("$20.00");
  expect(box.getByText(/7\.7% of the \$260\.00/)).toBeInTheDocument();
  await user.click(box.getByRole("button", { name: /Add your broker/ }));
  await type(box, "Commission", "1.5");
  expect(box.getByText("Total cost").nextSibling).toHaveTextContent("$23.00");
  expect(box.getByRole("table", { name: /break even/ })).toHaveTextContent("$102.63");
  expect(JSON.parse(localStorage.getItem("option-fees")!)).toMatchObject({ commission: 1.5 });
  await type(box, "Exchange and clearing", "0.05");
  expect(box.getByText("Total cost").nextSibling).toHaveTextContent("$23.10");
  await user.click(box.getByRole("button", { name: "Remove fees" }));
  expect(box.getByText("Total before fees")).toBeInTheDocument();
});

it("says when nobody would buy it, or the prices disagree", async () => {
  render(<TypedCost />, { wrapper: MantineProvider });
  await fill({ ...PRICES, Bid: "0" });
  expect(screen.getByText(/Nobody is offering to buy/)).toBeInTheDocument();
  await fill({ Bid: "3" });
  expect(screen.getByText(/bid is above the ask/)).toBeInTheDocument();
});

it("follows the contract picked, and how many", async () => {
  const chains = sampleOptions();
  render(<OptionsPage chains={chains} source={null} />, { wrapper: MantineProvider });
  const picked = chains[0].expiries[1].contracts[0];
  await user.click(screen.getByRole("button", { name: `$${picked.strike}.00` }));
  const box = panel(/costs to trade/);
  const gap = (count: number) => `$${((picked.ask - picked.bid) * 100 * count).toFixed(2)}`;
  expect(box.getByText("Gap between bid and ask").nextSibling).toHaveTextContent(gap(1));
  const count = box.getByRole("textbox", { name: "Contracts" });
  await user.clear(count);
  await user.type(count, "2");
  expect(box.getByText("Gap between bid and ask").nextSibling).toHaveTextContent(gap(2));
  await user.clear(count);
  await user.type(count, "3");
  expect(box.getByText("Gap between bid and ask").nextSibling).toHaveTextContent(gap(3));
});
