// SYNTHETIC: every holding and trade here is made up
import { FIELDS, isKind, KINDS, orderOf, readRow, textsOf } from "../lib/fields";
import { cellsOf, readTemplate, templateOf, textOf } from "../lib/files";

const holding = (more = {}) => ({ name: "TEST", place: "Coins", amount: "2", ...more });
const trade = (more = {}) => ({
  simulation: "Test",
  day: "2026-01-05",
  name: "TEST",
  bought: "10",
  sold: "11",
  shares: "5",
  ...more,
});
const amountOf = (amount: string) => {
  const { value, problems } = readRow("holdings", holding({ amount }));
  return value ? value.amount : problems.amount;
};

describe("numbers", () => {
  it.each([
    ["1,234.50", 1234.5],
    ["US$ 12", 12],
    ["$1,000,000", 1_000_000],
    [".5", 0.5],
    ["1.5E-05", 0.000015],
  ])("reads %s", (text, value) => expect(amountOf(text)).toBe(value));

  it.each(["1,5", "1.234,50", "12 or so", "1,23,456", "$", "0", "-3", "1e999"])(
    "refuses %s instead of guessing",
    (text) => expect(amountOf(text)).toEqual(expect.any(String)),
  );

  it("tells an empty price from a price of nothing", () => {
    expect(readRow("holdings", holding()).value?.price).toBeNull();
    expect(readRow("holdings", holding({ price: "0" })).value?.price).toBe(0);
  });
});

describe("dates and times", () => {
  const dayOf = (day: string, order?: "day first" | "month first") => {
    const { value, problems } = readRow("trades", trade({ day }), order);
    return value ? value.day : problems.day;
  };

  it("reads the ways Excel writes them", () => {
    expect(dayOf("2026-1-5")).toBe("2026-01-05");
    expect(dayOf("5-Jan-26")).toBe("2026-01-05");
    expect(dayOf("5/1/2026", "day first")).toBe("2026-01-05");
    expect(dayOf("5/1/2026", "month first")).toBe("2026-05-01");
  });

  it("refuses one that's unclear, not real or still to come", () => {
    expect(dayOf("5/1/2026")).toMatch(/two different dates/);
    expect(dayOf("2026-02-30")).toMatch(/real date/);
    expect(dayOf("2099-01-01")).toMatch(/future/);
  });

  it("settles a whole file's order from one clear date", () => {
    expect(orderOf(["5/1/2026", "25/1/2026"])).toBe("day first");
    expect(orderOf(["5/1/2026", "1/25/2026"])).toBe("month first");
    expect(orderOf(["5/1/2026"])).toBeNull();
    expect(orderOf(["2026-01-05"])).toBe("none");
  });

  it("reads times with and without am and pm", () => {
    const at = (boughtAt: string) => readRow("trades", trade({ boughtAt })).value?.boughtAt;
    expect([at("9:45"), at("9:45:00 AM"), at("12:05 am"), at("3:30 PM")]).toEqual([
      "09:45",
      "09:45",
      "00:05",
      "15:30",
    ]);
    expect(at("25:00")).toBeUndefined();
  });
});

it("names every problem in a line", () => {
  expect(Object.keys(readRow("holdings", {}).problems!)).toEqual(["name", "place", "amount"]);
});

it("takes everyday names for a kind of holding", () => {
  expect(readRow("holdings", holding({ place: "ETF" })).value?.place).toBe("Shares and options");
});

describe.each(KINDS)("the %s template", (kind) => {
  it("is read back as itself, and its example lines are skipped", () => {
    expect(readTemplate(templateOf(kind))).toEqual({
      kind,
      rows: [],
      examples: FIELDS[kind][0].examples.length,
    });
  });

  it("has examples that would be accepted, and that survive being saved", () => {
    const texts = Object.fromEntries(FIELDS[kind].map(({ key, examples }) => [key, examples[0]]));
    const { value } = readRow(kind, texts);
    expect(isKind(kind, JSON.parse(JSON.stringify(value)))).toBe(true);
    expect(readRow(kind, textsOf(kind, value!)).value).toEqual(value);
  });
});

describe("files", () => {
  it("keeps commas, quotes and new lines inside a cell", () => {
    expect(cellsOf('a,"b, ""c""\nd"\r\ne,f', ",")).toEqual([
      ["a", 'b, "c"\nd'],
      ["e", "f"],
    ]);
  });

  it("reads columns in any order, with semicolons, and keeps the line numbers", () => {
    const file = "Amount;Kind;Name;Colour\n2;Coins;ONE;red\n;;;\n3;Cash;TWO;blue\n";
    expect(readTemplate(file)).toMatchObject({
      kind: "holdings",
      rows: [
        { line: 2, texts: { name: "ONE", amount: "2" } },
        { line: 4, texts: { name: "TWO", place: "Cash" } },
      ],
    });
  });

  it("turns away a file that isn't a template", () => {
    expect(readTemplate("Ticker,Quantity\nX,1").problem).toMatch(/headings/);
    expect(readTemplate("").problem).toMatch(/headings/);
  });

  it("explains what to do with a workbook, and reads Excel's older letters", async () => {
    const file = (bytes: number[]) =>
      ({ size: bytes.length, arrayBuffer: async () => new Uint8Array(bytes).buffer }) as File;
    expect(await textOf(file([0x50, 0x4b, 3, 4]))).toHaveProperty("problem");
    expect(await textOf(file([0x63, 0x61, 0x66, 0xe9]))).toEqual({ text: "café" });
  });
});

describe("currencies", () => {
  it.each([
    ["sgd", "SGD"],
    ["S$", "SGD"],
    ["Euros", "EUR"],
    ["", "USD"],
  ])("reads %s as %s", (currency, code) =>
    expect(readRow("holdings", holding({ currency })).value?.currency).toBe(code),
  );

  it("refuses one that has no rate", () =>
    expect(readRow("holdings", holding({ currency: "XYZ" })).problems?.currency).toMatch(/SGD/));

  it("still reads the template from before there were currencies", () => {
    const file = readTemplate(
      "Name,Kind,Amount,Price each in US dollars,Paid each in US dollars,Note\nTEST,Coins,2,5,4,\n",
    );
    if (file.problem !== undefined) throw new Error(file.problem);
    expect(readRow("holdings", file.rows[0].texts).value).toMatchObject({
      currency: "USD",
      price: 5,
      paid: 4,
      asOf: "",
    });
  });

  it("counts cash as itself, but never guesses what anything else is worth", () => {
    const priceOf = (place: string) => readRow("holdings", holding({ place })).value?.price;
    expect(priceOf("Cash")).toBe(1);
    expect(priceOf("Coins")).toBeNull();
    expect(priceOf("Loans")).toBeNull();
  });

  it("refuses a price from a day still to come", () =>
    expect(readRow("holdings", holding({ asOf: "2099-01-01" })).problems?.asOf).toMatch(/future/));
});
