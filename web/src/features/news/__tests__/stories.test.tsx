// SYNTHETIC: every headline, company and time here is made up
import { MantineProvider } from "@mantine/core";
import { render, screen, within } from "@testing-library/react";
import { FeedPanel } from "../components/feed-panel";
import { sameStory, storiesIn } from "../lib/stories";
import type { Release } from "../lib/types";
import { START } from "../lib/views";

const NOW = Date.UTC(2028, 0, 4, 19);
const item = (publisher: string, title: string, minute = 0, more: Partial<Release> = {}) =>
  ({
    id: `${publisher}/${title}`,
    kind: "site",
    title,
    summary: "",
    publisher,
    at: NOW + minute * 60_000,
    day: "2028-01-04",
    published: "14:00",
    link: "https://example.com/a",
    ...more,
  }) as Release;

it.each([
  [
    "Madeup Corp to Buy Sample Ltd for $4 Billion",
    "Madeup Corp agrees to buy Sample Ltd in $4bn deal",
  ],
  ["U.S. Extends Pretend Truce With Atlantis", "US and Atlantis agree to extend pretend truce"],
  ["Madeup’s chief quits after Sample inquiry", "Madeup chief quits over Sample inquiry"],
])("puts %j with %j", (one, other) => {
  expect(sameStory(item("A", one), item("B", other))).toBe(true);
});

it.each([
  ["Madeup shares rise after earnings report", "Sample shares rise after earnings report"],
  ["Pretend consumer prices rose 2.7% in May", "Pretend consumer prices rose 3.1% in May"],
  ["Madeup Widget Sales Rise in Atlantis", "Madeup Widget Sales Fall in Atlantis"],
  ["Pretend widget maker $AAA wins big order", "Pretend widget maker $BBB wins big order"],
  ["Madeup Corp opens Atlantis office", "Madeup Corp names a finance chief"],
])("keeps %j apart from %j", (one, other) => {
  expect(sameStory(item("A", one), item("B", other))).toBe(false);
});

const TITLE = "Madeup Corp agrees to buy Sample Ltd";

it("keeps the same words apart when they're 13 hours apart, or have no time", () => {
  expect(sameStory(item("A", TITLE), item("B", TITLE, 13 * 60))).toBe(false);
  expect(sameStory(item("A", TITLE), item("B", TITLE, 0, { at: undefined }))).toBe(false);
});

it("leads with whoever was first, and never groups one publisher with itself", () => {
  const [first, second, again] = [
    item("A", TITLE),
    item("B", TITLE, 4),
    item("A", `${TITLE} now`, 9),
  ];
  expect(storiesIn([again, second, first])).toEqual([
    { lead: again, others: [] },
    { lead: first, others: [second] },
  ]);
});

const post = item("Someone", TITLE, -3, { kind: "social", by: "@synthetic.example" });

it("never leads with a post when a publisher has the story", () => {
  const site = item("A", TITLE);
  expect(storiesIn([site, post])).toEqual([{ lead: site, others: [post] }]);
});

const feed = (releases: Release[], paused = false) => (
  <MantineProvider>
    <FeedPanel
      look={START}
      now={NOW}
      onLook={() => {}}
      past={null}
      paused={paused}
      releases={releases}
      title="SYNTHETIC feed"
    />
  </MantineProvider>
);

it("shows one story from two sites once, with who had it first", () => {
  render(feed([item("B", TITLE, 4), item("A", TITLE), post]));
  expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(1);
  expect(
    screen.getByText("Also from Someone and 1 more, which had it 3 min earlier"),
  ).toBeVisible();
  const list = screen.getByRole("list", { name: "The same story elsewhere", hidden: true });
  expect(list).toHaveTextContent("Someone, 3 min earlier. Not confirmed");
  expect(within(list).getAllByRole("link", { hidden: true })).toHaveLength(2);
  expect(list).toHaveTextContent("B, 4 min later");
});

it("doesn't count a repeat as new", () => {
  const site = item("A", TITLE);
  const { rerender } = render(feed([site], true));
  rerender(feed([item("B", TITLE, 4), site], true));
  expect(screen.queryByRole("button", { name: /^Show/ })).toBeNull();
  rerender(feed([item("B", "Another pretend headline", 5), item("B", TITLE, 4), site], true));
  expect(screen.getByRole("button", { name: "Show 1 new item" })).toBeVisible();
});

it("counts a publisher confirming a post as new", () => {
  const { rerender } = render(feed([post], true));
  rerender(feed([item("A", TITLE), post], true));
  expect(screen.getByRole("button", { name: "Show 1 new item" })).toBeVisible();
});
