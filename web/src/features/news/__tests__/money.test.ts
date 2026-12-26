// SYNTHETIC: every post here is made up
import { readPost } from "../lib/money";

const shows = (text: string, desk: "business" | "world" = "business", more = {}, money = false) =>
  readPost({ text, ...more }, desk, money).money;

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

const about = (text: string) => readPost({ text });

it.each([
  ["Acme Widgets shares jump 12% after it raises its forecast", ["Price move"]],
  ["Little Example Corp (NYSE: LEC) halts trading", ["$LEC"]],
  ["$ABCD to report results on Thursday", ["$ABCD"]],
  ["Options traders brace for a volatile week as the VIX climbs", ["Options"]],
])("finds a share it doesn't know by name: %s", (text, why) => {
  expect(about(text)).toMatchObject({ money: true, sides: ["stocks"] });
  expect(about(text).why).toEqual(expect.arrayContaining(why));
});

it.each([
  ["Bitcoin falls below a made-up price", ["crypto"]],
  ["Hackers drain a stablecoin exchange", ["crypto"]],
  ["$SOL validators vote on an upgrade that investors want", ["crypto"]],
  ["Apple shares fall after profits miss", ["stocks"]],
  ["Coinbase shares rise as trading picks up", ["crypto", "stocks"]],
  ["Bitcoin ETFs see record outflows", ["crypto", "stocks"]],
  ["The Fed raises interest rates", ["crypto", "stocks"]],
  ["Inflation slows for a third month as prices ease", ["crypto", "stocks"]],
])("puts it on the right side: %s", (text, sides) => {
  expect(about(text).sides).toEqual(sides);
});

it("says which shares a person's words are about, and that a price moved only when it says so", () => {
  expect(about("Elon Musk says the factory will hire more workers next quarter").why).toEqual([
    "Tesla",
    "SpaceX",
  ]);
  expect(about("Nvidia shares fell 4% on export controls").why).toEqual([
    "Nvidia",
    "Price move",
    "Trade rules",
  ]);
  expect(about("Bitcoin developers drop a plan for the blockchain").why).toEqual(["Bitcoin"]);
});

it("gives a broad reason when nothing closer fits, and none for what isn't picked", () => {
  expect(about("Hedge funds have a quiet week").why).toEqual(["Markets"]);
  expect(about("A soup recipe for a cold evening")).toEqual({ money: false, why: [] });
});
