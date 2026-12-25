/*
 * What can be added, and how each part of it is read. The form, the templates, the upload and the AI
 * all go through this one list, so the same words are accepted, and refused, everywhere.
 */
import { CODES, CURRENCIES, type Currency } from "@/features/money/lib/currencies";
import { type Place, PLACES } from "@/features/portfolio/lib/holdings";

export interface OwnHolding {
  name: string;
  place: Place;
  amount: number;
  /** What its price is in. */
  currency: Currency;
  price: number | null;
  /** What each one cost. */
  paid: number | null;
  /** The day the price or balance was right, or empty when that isn't known. */
  asOf: string;
  /** Who holds it, such as a broker or a bank. */
  account: string;
  note: string;
}

export interface OwnSimulation {
  name: string;
  market: string;
  start: number | null;
  rule: string;
}

export interface OwnTrade {
  /** The name of the simulation it belongs to. */
  simulation: string;
  day: string;
  boughtAt: string;
  soldAt: string;
  name: string;
  bought: number;
  sold: number;
  shares: number;
  fees: number;
  note: string;
}

export interface Kinds {
  holdings: OwnHolding;
  simulations: OwnSimulation;
  trades: OwnTrade;
}
export type Kind = keyof Kinds;
export const KINDS: Kind[] = ["holdings", "simulations", "trades"];

/** Which way round 3/12/2026 goes. Excel rewrites dates in the computer's own style. */
export type DayOrder = "day first" | "month first";

export type Texts = Record<string, string>;
type Value = string | number | null;
type Answer = { value: Value } | { problem: string };

export interface Field {
  key: string;
  /** Its name on the form, and its column in the template. */
  label: string;
  /** What its column was called in earlier templates. */
  before?: string;
  hint?: string;
  required?: boolean;
  input: "text" | "long" | "number" | "date" | "time" | "choice";
  choices?: readonly string[];
  examples: string[];
  read: (text: string, order?: DayOrder) => Answer;
}

const no = (problem: string): Answer => ({ problem });

const words =
  (longest: number) =>
  (text: string): Answer =>
    text.length > longest ? no(`has to be ${longest} letters or fewer`) : { value: text };

/** Refuses anything it could misread. "1,5" is 1.5 in some countries, so it isn't guessed at. */
function number(least: "above nothing" | "nothing or more") {
  return (text: string): Answer => {
    const plain = text
      .replace(/[\s\u00a0]/g, "")
      .replace("−", "-")
      .replace(/^(US)?\$|USD$/gi, "");
    if (!/^-?(\d+|\d{1,3}(,\d{3})+)?(\.\d+)?(e[+-]?\d+)?$/i.test(plain) || !/\d/.test(plain)) {
      return no("has to be a number, such as 1234.50");
    }
    const value = Number(plain.replaceAll(",", ""));
    if (!Number.isFinite(value) || Math.abs(value) > 1e15) return no("is too big");
    if (value < 0) return no("can’t be below zero");
    if (value === 0 && least === "above nothing") return no("has to be more than zero");
    return { value };
  };
}

const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const NUMBERED = /^(\d{1,2})[/.\- ](\d{1,2})[/.\- ](\d{4}|\d{2})$/;

function dayFrom(year: number, month: number, day: number): Answer {
  const full = year < 100 ? 2000 + year : year;
  const date = new Date(Date.UTC(full, month - 1, day));
  // A date that doesn't exist, such as 30 February, rolls over into the next month
  return full >= 1970 && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? { value: date.toISOString().slice(0, 10) }
    : no("isn’t a real date");
}

function date(text: string, order?: DayOrder): Answer {
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(text);
  if (iso) return dayFrom(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const named = /^(\d{1,2})[\s-]([a-z]{3})[a-z]*[\s-](\d{4}|\d{2})$/i.exec(text);
  if (named && MONTHS.includes(named[2].toLowerCase())) {
    return dayFrom(Number(named[3]), MONTHS.indexOf(named[2].toLowerCase()) + 1, Number(named[1]));
  }
  const numbered = NUMBERED.exec(text);
  if (!numbered) return no("has to be a date, such as 2026-01-31");
  if (!order) return no("could be two different dates");
  const [first, second, year] = numbered.slice(1).map(Number);
  return order === "day first" ? dayFrom(year, second, first) : dayFrom(year, first, second);
}

/** Works out which way round a file's dates go, or null when nothing in it settles that. */
export function orderOf(days: string[]): DayOrder | null | "none" {
  const numbered = days.flatMap((day) => {
    const found = NUMBERED.exec(day.trim());
    return found ? [[Number(found[1]), Number(found[2])]] : [];
  });
  if (!numbered.length) return "none";
  if (numbered.some(([first]) => first > 12)) return "day first";
  if (numbered.some(([, second]) => second > 12)) return "month first";
  return null;
}

function time(text: string): Answer {
  const found = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap]m)?$/i.exec(text);
  const half = found?.[3]?.toLowerCase();
  const hour = Number(found?.[1]);
  const minute = Number(found?.[2]);
  if (!found || minute > 59 || hour > 23 || (half && (hour < 1 || hour > 12))) {
    return no("has to be a time, such as 09:45");
  }
  const full = half ? (hour % 12) + (half === "pm" ? 12 : 0) : hour;
  return { value: `${String(full).padStart(2, "0")}:${found[2]}` };
}

const ALSO: Record<string, Place> = {
  coin: "Coins",
  crypto: "Coins",
  share: "Shares and options",
  shares: "Shares and options",
  stock: "Shares and options",
  stocks: "Shares and options",
  etf: "Shares and options",
  etfs: "Shares and options",
  option: "Shares and options",
  options: "Shares and options",
  vault: "Vaults",
  pool: "Pools",
  loan: "Loans",
};

function place(text: string): Answer {
  const asked = text.toLowerCase();
  const found = PLACES.find((each) => each.toLowerCase() === asked) ?? ALSO[asked];
  return found ? { value: found } : no(`has to be one of: ${PLACES.join(", ")}`);
}

const CURRENCY_WORDS: Record<string, Currency> = {
  S$: "SGD",
  US$: "USD",
  RMB: "CNY",
  ...Object.fromEntries(CODES.map((code) => [CURRENCIES[code].name.toUpperCase(), code])),
};

function currency(text: string): Answer {
  const asked = text.toUpperCase();
  const found = CODES.find((code) => code === asked) ?? CURRENCY_WORDS[asked];
  return found ? { value: found } : no(`has to be one of: ${CODES.join(", ")}`);
}

export const FIELDS: Record<Kind, Field[]> = {
  holdings: [
    {
      key: "name",
      label: "Name",
      hint: "Such as QQQ, ETH or Savings",
      required: true,
      input: "text",
      examples: ["Example: QQQ", "Example: ETH"],
      read: words(80),
    },
    {
      key: "place",
      label: "Kind",
      hint: "ETFs go under shares. A loan is what you owe, and is taken off your total",
      required: true,
      input: "choice",
      choices: PLACES,
      examples: ["Shares and options", "Coins"],
      read: place,
    },
    {
      key: "amount",
      label: "Amount",
      hint: "For options, count the shares: 2 contracts are usually 200",
      required: true,
      input: "number",
      examples: ["10", "0.5"],
      read: number("above nothing"),
    },
    {
      key: "currency",
      label: "Currency",
      hint: "What its price is in. Coins are usually in USD. Left empty, it counts as USD",
      input: "choice",
      choices: CODES,
      examples: ["USD", "USD"],
      read: currency,
    },
    {
      key: "price",
      label: "Price each",
      before: "Price each in US dollars",
      hint: "In that currency. Leave it empty for cash. A loan in the same currency is 1. Anything else with no price stays out of your total",
      input: "number",
      examples: ["100.50", "2000"],
      read: number("nothing or more"),
    },
    {
      key: "paid",
      label: "Paid each",
      before: "Paid each in US dollars",
      hint: "In that currency. Shows what you’ve gained or lost",
      input: "number",
      examples: ["90", ""],
      read: number("nothing or more"),
    },
    {
      key: "asOf",
      label: "As of",
      hint: "The day of this price or balance. The page tells you when it’s getting old",
      input: "date",
      examples: ["2026-01-31", "2026-01-31"],
      read: date,
    },
    {
      key: "account",
      label: "Where it’s held",
      hint: "Such as a broker, bank or wallet",
      input: "text",
      examples: ["Example broker", "Example wallet"],
      read: words(80),
    },
    {
      key: "note",
      label: "Note",
      input: "text",
      examples: ["Delete these two example lines", ""],
      read: words(200),
    },
  ],
  simulations: [
    {
      key: "name",
      label: "Simulation",
      hint: "A name for it. Its trades use the same name",
      required: true,
      input: "text",
      examples: ["Example: Morning rule"],
      read: words(80),
    },
    {
      key: "market",
      label: "What it trades",
      hint: "Such as QQQ shares or SPY options",
      input: "text",
      examples: ["QQQ shares"],
      read: words(80),
    },
    {
      key: "start",
      label: "Starting money in US dollars",
      hint: "Shows the profit as a percentage",
      input: "number",
      examples: ["10000"],
      read: number("above nothing"),
    },
    {
      key: "rule",
      label: "How it trades",
      hint: "The rule in your own words",
      input: "long",
      examples: ["Delete this example line"],
      read: words(2000),
    },
  ],
  trades: [
    {
      key: "simulation",
      label: "Simulation",
      hint: "Which one it belongs to. A new name starts a new simulation",
      required: true,
      input: "text",
      examples: ["Example: Morning rule"],
      read: words(80),
    },
    {
      key: "day",
      label: "Date",
      required: true,
      input: "date",
      examples: ["2026-01-31"],
      read: date,
    },
    {
      key: "name",
      label: "What was traded",
      hint: "Such as QQQ, or QQQ 110 call",
      required: true,
      input: "text",
      examples: ["QQQ"],
      read: words(80),
    },
    {
      key: "bought",
      label: "Bought at in US dollars",
      hint: "The price of one share",
      required: true,
      input: "number",
      examples: ["100"],
      read: number("nothing or more"),
    },
    {
      key: "sold",
      label: "Sold at in US dollars",
      hint: "This works for a short trade too",
      required: true,
      input: "number",
      examples: ["101.50"],
      read: number("nothing or more"),
    },
    {
      key: "shares",
      label: "Shares",
      hint: "For options, count the shares: 1 contract is usually 100",
      required: true,
      input: "number",
      examples: ["10"],
      read: number("above nothing"),
    },
    {
      key: "fees",
      label: "Fees in US dollars",
      hint: "For the whole trade. Left empty, it counts as none",
      input: "number",
      examples: ["2"],
      read: number("nothing or more"),
    },
    {
      key: "boughtAt",
      label: "Time bought",
      hint: "New York time",
      input: "time",
      examples: ["09:45"],
      read: time,
    },
    {
      key: "soldAt",
      label: "Time sold",
      hint: "New York time",
      input: "time",
      examples: ["10:30"],
      read: time,
    },
    {
      key: "note",
      label: "Note",
      input: "text",
      examples: ["Delete this example line"],
      read: words(200),
    },
  ],
};

export const dateFields = (kind: Kind) => FIELDS[kind].filter(({ input }) => input === "date");

/** What an empty box means. */
const emptyOf = ({ key, input }: Field): Value =>
  key === "fees" ? 0 : key === "currency" ? "USD" : input === "number" ? null : "";

export type ReadRow<K extends Kind> =
  | { value: Kinds[K]; problems?: undefined }
  | { value?: undefined; problems: Texts };

/** Reads one filled-in form or line. Every problem is named, not only the first. */
export function readRow<K extends Kind>(kind: K, texts: Texts, order?: DayOrder): ReadRow<K> {
  const problems: Texts = {};
  const value: Record<string, Value> = {};
  for (const field of FIELDS[kind]) {
    const text = (texts[field.key] ?? "").trim();
    if (!text) {
      if (field.required) problems[field.key] = "is missing";
      value[field.key] = emptyOf(field);
      continue;
    }
    const answer = field.read(text, order);
    if ("problem" in answer) problems[field.key] = answer.problem;
    else value[field.key] = answer.value;
  }
  // A day ahead is allowed, because it's already tomorrow somewhere
  // A dollar of cash is always worth a dollar
  if (kind === "holdings" && value.place === "Cash") value.price ??= 1;
  for (const { key } of dateFields(kind)) {
    const day = value[key];
    if (typeof day === "string" && Date.parse(day) > Date.now() + 86_400_000) {
      problems[key] = "is in the future";
    }
  }
  return Object.keys(problems).length ? { problems } : { value: value as unknown as Kinds[K] };
}

/** The other way round, to fill the form in again. */
export function textsOf<K extends Kind>(kind: K, value: Kinds[K]): Texts {
  const values = value as unknown as Record<string, Value>;
  return Object.fromEntries(FIELDS[kind].map(({ key }) => [key, String(values[key] ?? "")]));
}

/** Whether something saved earlier still is what it should be. */
export function isKind<K extends Kind>(kind: K, saved: unknown): saved is Kinds[K] {
  if (typeof saved !== "object" || saved === null) return false;
  const values = saved as Record<string, unknown>;
  return FIELDS[kind].every((field) => {
    const value = values[field.key];
    if (value === emptyOf(field)) return !field.required;
    if (typeof value !== (field.input === "number" ? "number" : "string")) return false;
    const answer = field.read(String(value));
    return "value" in answer && answer.value === value;
  });
}
