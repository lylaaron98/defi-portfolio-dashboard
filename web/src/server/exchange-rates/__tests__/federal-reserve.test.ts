// SYNTHETIC: the layout is the real page's, and every rate is made up
import { CODES, convert, CURRENCIES } from "@/features/money/lib/currencies";
import { ratesFrom } from "../federal-reserve";

const STARRED = ["EUR", "GBP", "AUD", "NZD"];
const row = (country: string, rates: string[]) =>
  `<tr>\n<th id="r1" headers="a1"> ${country}   </th>\n<td headers="a2">UNIT  </td>\n` +
  `${rates.map((rate) => `<td headers="a3 a1 r1">      ${rate}</td>`).join("\n")}\n</tr>`;

const page = ({
  released = "January 5, 2026",
  days = ["Dec. 31", "Jan. 2"],
  sgd = ["1.2500", "1.5000"],
  skip = "",
} = {}) => `
<div class="dates">Release Date: ${released}    </div>
<table class="statistics"><thead><tr><th>COUNTRY</th><th>CURRENCY</th>
${days.map((day) => `<th id="a3">      ${day} </th>`).join("")}</tr></thead>
${CODES.filter((code) => CURRENCIES[code].fed && code !== skip)
  .map((code) =>
    row(
      `${STARRED.includes(code) ? "*" : " "}${CURRENCIES[code].fed}`,
      code === "SGD" ? sgd : STARRED.includes(code) ? ["2.0000", "2.0000"] : ["4.0000", "4.0000"],
    ),
  )
  .join("\n")}
</table>`;

it("reads the latest day, and turns round the ones given in dollars", () => {
  const { day, perDollar } = ratesFrom(page());
  expect(day).toBe("2026-01-02");
  expect(perDollar).toMatchObject({ USD: 1, SGD: 1.5, EUR: 0.5, HKD: 4 });
});

it("goes back a day when the latest is a holiday, into the year before", () => {
  const { day, perDollar } = ratesFrom(page({ sgd: ["1.2500", "ND"] }));
  expect(day).toBe("2025-12-31");
  expect(perDollar.SGD).toBe(1.25);
});

it("converts between two currencies through the US dollar", () => {
  const rates = ratesFrom(page());
  expect(convert(300, "SGD", "EUR", rates)).toBeCloseTo(100);
  expect(convert(300, "SGD", "SGD", rates)).toBe(300);
});

it.each([
  ["is another page", "<html>Down for maintenance</html>"],
  ["has no table", "Release Date: January 5, 2026"],
  ["has lost a currency", page({ skip: "SGD" })],
  ["has a rate of nothing", page({ sgd: ["0", "0"] })],
  ["has a date it can't read", page({ days: ["Wed", "Thu"] })],
])("refuses a page that %s", (_, text) => {
  expect(() => ratesFrom(text)).toThrow();
});
