// SYNTHETIC: every company and date here is made up
import { renderWithProviders } from "@/test/test-utils";
import { MantineProvider } from "@mantine/core";
import { fireEvent, screen, within } from "@testing-library/react";
import { CalendarPanel, type Connection } from "../components/calendar-panel";
import type { CalendarEvent } from "../lib/types";

const report: CalendarEvent = {
  id: "report",
  title: "SYNTHETIC report",
  topic: "Economy",
  day: "2028-01-12",
  time: "08:30",
};
const later = { ...report, id: "later", title: "SYNTHETIC later", day: "2028-02-10" };
const company = (symbol: string, day: string): CalendarEvent => ({
  id: `earnings-${symbol}-${day}`,
  title: `${symbol} earnings`,
  about: `Made-up ${symbol}, Q4 2027`,
  topic: "Earnings",
  day,
  time: null,
  when: "after the US market closes",
});
const site = vi.fn<(address: string) => Promise<Response>>();
const show = (connection: Connection | null) =>
  renderWithProviders(
    <MantineProvider>
      <CalendarPanel connection={connection} events={[report, later]} real today="2028-01-10" />
    </MantineProvider>,
  );
const list = () => screen.getByRole("table", { name: "Due this month" });

beforeEach(() => {
  vi.stubGlobal("fetch", site);
  site.mockReset().mockImplementation(async (address) =>
    Response.json({
      source: "made-up",
      events: address.endsWith("2028-01")
        ? ["AAA", "BBB", "CCC"].map((symbol) => company(symbol, "2028-01-12"))
        : [],
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

it("adds companies to the month being looked at, after the day's other events", async () => {
  show({ source: "made-up", since: 1 });
  const day = await screen.findByRole("button", {
    name: "12 Jan 2028, SYNTHETIC report, AAA earnings, 2 more",
  });
  fireEvent.click(day);
  expect(within(list()).getAllByRole("row")).toHaveLength(5);
  expect(list()).toHaveTextContent("Made-up AAA, Q4 2027");
  expect(list()).toHaveTextContent("Wed 12 Jan, after the US market closes, in 2 days");
  fireEvent.click(screen.getByRole("radio", { name: "Earnings" }));
  expect(within(list()).getAllByRole("row")).toHaveLength(4);
  // The next month can still be reached when nothing else is on this topic
  fireEvent.click(screen.getByRole("button", { name: "Month after" }));
  expect(await screen.findByText("Nothing due on this topic.")).toBeInTheDocument();
  expect(site.mock.calls.map(([address]) => address)).toEqual([
    "/api/prices/earnings?month=2028-01",
    "/api/prices/earnings?month=2028-02",
  ]);
});

it("asks for nothing until a source is connected, and says where to do that", () => {
  show({ source: "made-up", since: null });
  expect(screen.getByRole("link", { name: "Settings" })).toBeInTheDocument();
  expect(list()).toHaveTextContent("SYNTHETIC report");
  expect(site).not.toHaveBeenCalled();
});

it("keeps the other events when earnings can't be read, and says why", async () => {
  site.mockResolvedValue(Response.json({ problem: "It’s away." }, { status: 503 }));
  show({ source: "made-up", since: 1 });
  expect(await screen.findByRole("alert")).toHaveTextContent("It’s away.");
  expect(list()).toHaveTextContent("SYNTHETIC report");
});
