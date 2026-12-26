// SYNTHETIC: every post here is made up
import { aboutMoney } from "../lib/money";

const shows = (text: string, desk: "business" | "world" = "business", more = {}, money = false) =>
  aboutMoney({ text, ...more }, desk, money);

it.each([
  "Made-up Bank shares fall after profits miss",
  "Central bank holds interest rates for a third month",
  "Oil prices climb as tankers avoid the strait",
  "Congress passes chip export controls",
  "Made-up Motors to acquire a battery maker for $4bn",
  "Bitcoin slips below its price of a week ago",
  "Unemployment rises as payrolls shrink",
  "Gold heads for a weekly dip on rate-hike bets",
])("takes this for financial news, from any outlet: %s", (text) => {
  expect(shows(text)).toBe(true);
  expect(shows(`${text}, officials say`, "world")).toBe(shows(text, "world"));
});

it.each([
  "Quarterback out for the season with a knee injury",
  "Five soup recipes for a cold evening",
  "Actor who played a detective dies at 90",
  "I moved to a farm with my husband and never looked back",
  "Earthquake shakes a small island",
  "Mayor opens a new library",
])("leaves this out, from any outlet: %s", (text) => {
  expect(shows(text)).toBe(false);
  expect(shows(text, "world")).toBe(false);
});

it("wants more than a company's name", () => {
  expect(shows("Apple picks a new colour for its logo")).toBe(false);
  expect(shows("Apple raises prices as chip costs climb")).toBe(true);
});

it("goes by the page's title and its section too", () => {
  expect(shows("Here’s what changed", "world")).toBe(false);
  expect(
    shows("Here’s what changed", "world", {
      title: "Inflation slows as rents fall and the economy cools",
    }),
  ).toBe(true);
  expect(
    shows("What the merger means for shoppers", "world", {
      link: "https://example.com/business/a?b=/sport/",
    }),
  ).toBe(true);
  expect(
    shows("A stock that won’t boil over", "business", { link: "https://example.com/food/a" }),
  ).toBe(false);
});

it("needs only one sign from an outlet that writes about little else", () => {
  expect(shows("Which funds did best?", "business", {}, true)).toBe(true);
  expect(shows("Which funds did best?")).toBe(false);
  expect(shows("My dad and my sister won’t share a cake recipe", "business", {}, true)).toBe(false);
});

it("doesn't find a word inside another one", () => {
  expect(shows("Ethics of a goldfish named Bitcoiner", "world")).toBe(false);
});
