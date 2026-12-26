/*
 * Dates that move markets and are announced long ahead, typed in from the official page beside each. They
 * need adding to once a year. What a publisher's own timetable says always wins over these.
 */
import { inNewYork } from "@/features/news/lib/new-york";
import type { CalendarEvent, DueTopic } from "@/features/news/lib/types";
import { DECISIONS } from "@/server/site-news/publishers";

const DAY = 86_400_000;
const DUE_SOON = 100 * DAY;

const added = (day: string, days: number) =>
  new Date(Date.parse(day) + days * DAY).toISOString().slice(0, 10);

/** The moment of a day and time somewhere, such as 14:15 in Europe/Berlin. */
function momentIn(timeZone: string, day: string, time: string) {
  const asUtc = Date.parse(`${day}T${time}:00Z`);
  const there = new Intl.DateTimeFormat("sv-SE", {
    timeZone,
    dateStyle: "short",
    timeStyle: "medium",
  }).format(asUtc);
  return asUtc - (Date.parse(`${there.replace(" ", "T")}Z`) - asUtc);
}

/** One event for each month and day, such as 01-13. */
const each = (
  title: string,
  topic: DueTopic,
  { year = 2027, time, zone, when }: { year?: number; time?: string; zone?: string; when?: string },
  dates: string,
): CalendarEvent[] =>
  dates.split(" ").map((date) => {
    const day = `${year}-${date}`;
    const there = zone && time ? inNewYork(momentIn(zone, day, time)) : null;
    return {
      id: `${title}-${day}`,
      title,
      topic,
      day: there?.day ?? day,
      time: there?.time ?? time ?? null,
      when,
    };
  });

/** The days US markets are shut, as in the engine's `market_hours.py`. A test checks that they match. */
export const CLOSED: Record<string, string> = {
  "2027-01-01": "New Year’s Day",
  "2027-01-18": "Martin Luther King Jr. Day",
  "2027-02-15": "Presidents’ Day",
  "2027-03-26": "Good Friday",
  "2027-05-31": "Memorial Day",
  "2027-06-18": "Juneteenth",
  "2027-07-05": "Independence Day",
  "2027-09-06": "Labor Day",
  "2027-11-25": "Thanksgiving",
  "2027-12-24": "Christmas",
};
export const CLOSES_EARLY = "11-26";

/** The third Friday of each month, or the day before when markets are shut. */
const EXPIRIES = Array.from({ length: 12 }, (_, index): CalendarEvent => {
  const first = `2027-${String(index + 1).padStart(2, "0")}-01`;
  const friday = added(first, ((5 - new Date(first).getUTCDay() + 7) % 7) + 14);
  const day = friday in CLOSED ? added(friday, -1) : friday;
  const title = index % 3 === 2 ? "Options and futures expire" : "Monthly options expire";
  return { id: `expiry-${day}`, title, topic: "Markets", day, time: null };
});

const MORNING = { time: "08:30" };
const MIDDAY_IN_TOKYO = { when: "around midday in Tokyo" };

export const KNOWN: CalendarEvent[] = [
  // Also here for when the engine isn't running
  ...DECISIONS.map(
    (day): CalendarEvent => ({
      id: `decision-${day}`,
      title: "Interest rate decision",
      topic: "Fed",
      day,
      time: "14:00",
    }),
  ),
  // Three weeks after each decision: https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm
  ...["2026-12-09", ...DECISIONS].map((decided): CalendarEvent => {
    const day = added(decided, 21);
    return { id: `minutes-${day}`, title: "Fed meeting minutes", topic: "Fed", day, time: "14:00" };
  }),

  // https://www.bls.gov/schedule/2027/home.htm, with the names its own timetable uses
  ...each(
    "Consumer Price Index",
    "Economy",
    MORNING,
    "01-13 02-11 03-10 04-13 05-12 06-10 07-14 08-11 09-14 10-14 11-10 12-10",
  ),
  ...each(
    "Producer Price Index",
    "Economy",
    MORNING,
    "01-14 02-12 03-12 04-14 05-13 06-11 07-15 08-10 09-10 10-15 11-12 12-15",
  ),
  ...each(
    "Employment Situation",
    "Economy",
    MORNING,
    "01-08 02-05 03-05 04-02 05-07 06-04 07-02 08-06 09-03 10-08 11-05 12-03",
  ),
  ...each(
    "Job Openings and Labor Turnover Survey",
    "Economy",
    { time: "10:00" },
    "01-05 02-02 03-09 03-30 05-04 06-02 06-29 08-03 08-31 10-05 11-02 12-01",
  ),
  ...each("Employment Cost Index", "Economy", MORNING, "01-29 04-30 07-30 10-29"),

  // https://www.bea.gov/news/schedule/next-year
  ...["Economic growth (GDP)", "Personal income and PCE prices"].flatMap((title) =>
    each(
      title,
      "Economy",
      MORNING,
      "01-28 02-25 03-31 04-29 05-27 06-25 07-29 08-25 09-30 10-28 11-24 12-22",
    ),
  ),

  // https://www.census.gov/retail/release_schedule.html
  ...each(
    "Retail sales",
    "Economy",
    MORNING,
    "01-15 02-17 03-16 04-16 05-14 06-16 07-16 08-16 09-16 10-15 11-16 12-15",
  ),

  // https://www.ecb.europa.eu/press/calendars/mgcgc/html/index.en.html
  ...each(
    "European Central Bank rate decision",
    "Economy",
    { time: "14:15", zone: "Europe/Berlin" },
    "02-04 03-18 04-29 06-10 07-22 09-09 10-28 12-16",
  ),
  // https://www.bankofengland.co.uk/news/2026/september/monetary-policy-committee-dates-for-2027
  ...each(
    "Bank of England rate decision",
    "Economy",
    { time: "12:00", zone: "Europe/London" },
    "02-04 03-18 04-29 06-17 07-29 09-16 11-04 12-16",
  ),
  // The second day of each meeting. It gives no time: https://www.boj.or.jp/en/mopo/mpmsche_minu/
  ...each(
    "Bank of Japan rate decision",
    "Economy",
    MIDDAY_IN_TOKYO,
    "01-22 03-18 04-28 06-11 07-22 09-22 10-29 12-17",
  ),

  ...Object.entries(CLOSED).map(
    ([day, name]): CalendarEvent => ({
      id: `closed-${day}`,
      title: `US markets closed, ${name}`,
      topic: "Markets",
      day,
      time: null,
      when: "all day",
    }),
  ),
  ...each("US markets close early", "Markets", { time: "13:00" }, CLOSES_EARLY),
  ...EXPIRIES,
];

/** Something without a time stays until its day is over. */
const moment = ({ day, time }: { day: string; time: string | null }) => `${day} ${time ?? "24:00"}`;

/** What's still to come in the next 100 days: what publishers' own timetables say, and the dates above. */
export function comingUp(told: CalendarEvent[], now: number): CalendarEvent[] {
  const today = inNewYork(now);
  const last = inNewYork(now + DUE_SOON).day;
  const titles = new Set(told.map(({ title }) => title));
  return [...told, ...KNOWN.filter(({ title }) => !titles.has(title))]
    .filter((event) => moment(event) > moment(today) && event.day <= last)
    .sort((a, b) => moment(a).localeCompare(moment(b)));
}
