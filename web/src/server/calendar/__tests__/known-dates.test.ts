import { readFileSync } from "node:fs";
import path from "node:path";
import { CLOSED, CLOSES_EARLY, comingUp, KNOWN } from "../known-dates";

const on = (day: string) => KNOWN.filter((event) => event.day === day);
const find = (title: string, day: string) => on(day).find((event) => event.title === title);

it("has the same closed and short days as the engine", () => {
  const file = path.resolve(process.cwd(), "../engine/src/trade_engine/market_hours.py");
  const [closed, early] = [...readFileSync(file, "utf8").matchAll(/^ {4}2027: "([^"]+)"/gm)];
  expect(Object.keys(CLOSED).map((day) => day.slice(5))).toEqual(closed[1].split(" "));
  expect(CLOSES_EARLY).toBe(early[1]);
});

it("gives each event its own id and a real weekday", () => {
  expect(new Set(KNOWN.map(({ id }) => id)).size).toBe(KNOWN.length);
  for (const { day } of KNOWN) expect([0, 6]).not.toContain(new Date(day).getUTCDay());
});

it("turns European times into New York's, also when only one has changed its clocks", () => {
  expect(find("European Central Bank rate decision", "2027-02-04")?.time).toBe("08:15");
  expect(find("European Central Bank rate decision", "2027-03-18")?.time).toBe("09:15");
  expect(find("Bank of England rate decision", "2027-02-04")?.time).toBe("07:00");
  expect(find("Bank of England rate decision", "2027-03-18")?.time).toBe("08:00");
});

it("moves options expiry to the day before when the third Friday is a holiday", () => {
  expect(find("Monthly options expire", "2027-01-15")).toBeDefined();
  expect(find("Options and futures expire", "2027-06-17")).toBeDefined();
  expect(on("2027-06-18").map(({ title }) => title)).toEqual(["US markets closed, Juneteenth"]);
});

it("keeps what's still to come, and something without a time until its day is over", () => {
  const evening = Date.parse("2027-01-18T23:30:00-05:00");
  const coming = comingUp([], evening);
  expect(coming[0].title).toBe("US markets closed, Martin Luther King Jr. Day");
  expect(coming.at(-1)!.day <= "2027-04-29").toBe(true);
  expect(comingUp([], evening + 3_600_000)[0].day).toBe("2027-01-22");
});

it("lets a publisher's own timetable win over the dates typed in here", () => {
  const moved = {
    id: "moved",
    title: "Consumer Price Index",
    topic: "Economy" as const,
    day: "2027-01-20",
    time: "08:30",
  };
  const coming = comingUp([moved], Date.parse("2027-01-04T12:00:00Z"));
  expect(coming.filter(({ title }) => title === moved.title)).toEqual([moved]);
  expect(coming.some(({ title }) => title === "Producer Price Index")).toBe(true);
});
