// SYNTHETIC: made-up gaps and odd prices, to show how the report reads
import type {
  Coverage,
  DayState,
  Finding,
  PriceDataReport,
} from "@/features/price-data/lib/stored";
import { lastDays, tradingDays } from "./made-up";

const SHARE_DAYS = tradingDays(30);
const COIN_DAYS = lastDays(30);
const QUIET = "The download finished, and nobody traded it.";
const POOL = "ETH/USDC 0.30%";

type Told = Omit<Finding, "instrument" | "times"> & { times?: number };
const found = ({ times = 1, ...told }: Told): Finding => ({
  ...told,
  instrument: `sample/${told.name}`,
  times,
});

const GAPS = [
  found({
    name: "QQQ",
    day: SHARE_DAYS[17],
    from: "14:31",
    to: "14:52",
    minutes: 21,
    what: "missing, unexplained",
    reason: "The download finished, but this trades in every minute.",
    skip: true,
  }),
  found({
    name: "SPY",
    day: SHARE_DAYS[24],
    from: "09:30",
    to: "10:04",
    minutes: 34,
    what: "missing, not downloaded",
    reason: "The download failed. The source stopped answering.",
    skip: true,
  }),
  found({
    name: "ETH/USDT",
    day: COIN_DAYS[21],
    from: "06:00",
    to: "06:40",
    minutes: 40,
    what: "missing, unexplained",
    reason: "The download finished, but this trades in every minute.",
    skip: true,
  }),
  ...[4, 11, 18, 26].map((index) =>
    found({
      name: POOL,
      day: COIN_DAYS[index],
      from: "02:14",
      to: "05:51",
      minutes: 38 + index,
      times: 9 + (index % 5),
      what: "missing, no trades",
      reason: QUIET,
      skip: false,
    }),
  ),
];

const ODD = [
  found({
    name: "SPY",
    day: SHARE_DAYS[8],
    from: "11:02",
    to: "11:03",
    minutes: 1,
    what: "impossible price",
    reason: "Far from the prices just before and after, which agree with each other.",
    skip: true,
  }),
  found({
    name: "QQQ",
    day: SHARE_DAYS[21],
    from: "14:00",
    to: "14:01",
    minutes: 1,
    what: "worth a look",
    reason: "It moved 1.3%.",
    skip: false,
  }),
  found({
    name: "SPY",
    day: SHARE_DAYS[27],
    from: "16:00",
    to: "16:01",
    minutes: 1,
    what: "worth a look",
    reason: "Trading had just ended, so it may be a trade that was reported late.",
    skip: false,
  }),
];

const EARLY_CLOSE = "2025-12-24";

function latest(name: string, dates: string[], open: number): Coverage["days"] {
  return dates.map((day) => {
    const about = (all: Finding[]) => all.filter((each) => each.name === name && each.day === day);
    const gaps = about(GAPS);
    const early = open === 390 && day === EARLY_CLOSE;
    const expected = early ? 210 : open;
    const state: DayState = [...gaps, ...about(ODD)].some(({ skip }) => skip)
      ? "skipped"
      : gaps.length
        ? "quiet"
        : "complete";
    return {
      day,
      state,
      stored: expected - gaps.reduce((sum, { minutes }) => sum + minutes, 0),
      expected,
      notes: early ? ["Early close at 13:00."] : [],
    };
  });
}

/** How many prices each month would have, with this many a day. */
function monthly(dates: string[], each: number): Coverage["months"] {
  const months = new Map<string, number>();
  for (const day of dates) {
    const month = day.slice(0, 7);
    months.set(month, (months.get(month) ?? 0) + each);
  }
  return [...months].map(([month, prices]) => ({ month, prices }));
}

type About = Pick<Coverage, "name" | "kind" | "zone"> & { contracts?: number };

function covered(about: About, dates: string[], each: number, days: Coverage["days"]): Coverage {
  const months = monthly(dates, each);
  return {
    contracts: 0,
    ...about,
    id: `sample/${about.name}`,
    source: "Made up",
    first: dates[0],
    last: dates[dates.length - 1],
    prices: months.reduce((sum, { prices }) => sum + prices, 0),
    months,
    days,
  };
}

export function samplePriceData(): PriceDataReport {
  const shares = { kind: "Share prices", zone: "New York" } as const;
  const options = { kind: "Option prices", zone: "New York" } as const;
  const coins = { kind: "Crypto prices", zone: "UTC" } as const;
  const year = tradingDays(250);
  const month = tradingDays(21);
  const always = lastDays(365);
  const share = (name: string) => latest(name, SHARE_DAYS, 390);
  const coin = (name: string) => latest(name, COIN_DAYS, 1440);
  return {
    coverage: [
      covered({ name: "QQQ", ...shares }, year, 390, share("QQQ")),
      covered({ name: "SPY", ...shares }, year, 390, share("SPY")),
      covered({ name: "QQQ options", ...options, contracts: 1840 }, month, 38_600, []),
      covered({ name: "SPY options", ...options, contracts: 2115 }, month, 44_200, []),
      covered({ name: "BTC/USDT", ...coins }, always, 1440, coin("BTC/USDT")),
      covered({ name: "ETH/USDT", ...coins }, always, 1440, coin("ETH/USDT")),
      covered({ name: POOL, kind: "Pool prices", zone: "UTC" }, always, 1392, coin(POOL)),
    ],
    gaps: GAPS,
    odd: ODD,
  };
}
