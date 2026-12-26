/** Picks what goes where on the front page, by counting outlets and signs in the words. No AI, and nothing about what a price did next. */
import type { Side } from "@/features/dashboard/lib/navigation";
import { type Area, areaOf, areasOf, SECTIONS } from "./areas";
import { isCoin, isCompany } from "./names";
import { storiesIn, type Story } from "./stories";
import type { Release } from "./types";

const HOUR = 3_600_000;
/** Older than this, a story isn't front page news. */
const RECENT = 24 * HOUR;
/** Officials write less often. */
const SAID = 10 * 24 * HOUR;
const TILES = 3;
const IN_A_SECTION = 3;
const LEADERS = 3;
const REPORTED = 5;

/** How much a reason says. A broad one, such as Markets, says nothing. docs/what-moves-markets.md is behind the order. */
const WEIGHT: Record<string, number> = {
  "Interest rates": 3,
  Inflation: 3,
  Jobs: 3,
  "Price move": 2.5,
  Results: 2.5,
  "Trade policy": 2.5,
  "Central banks": 2,
  Deals: 2,
  Growth: 2,
  "Oil and gas": 2,
  Leadership: 2,
  "Medical approvals": 2,
  "Rules and lawsuits": 1.5,
  "Hacks and outages": 1.5,
  "Money flows": 1.5,
  Listings: 1.5,
  "Analyst view": 1.5,
  Options: 1,
  Metals: 1,
  Payouts: 1,
};
const REASONS = 2;
/** These write news about money all day. Others post features and advice too. */
const WIRES = new Set([
  "Reuters",
  "Bloomberg",
  "Wall Street Journal",
  "Financial Times",
  "CNBC",
  "Associated Press",
  "Nikkei Asia",
  "MarketWatch",
]);
/** Advice, opinion and life stories, rather than something that happened. */
const FEATURE =
  /\?|^(?:how|why|what|if|even as|while|here(?:’|')s|meet|opinion|in \d{4}|\d+ (?:ways|things|reasons|best))\b|\b(?:you|your|I|my|opinion|podcast|newsletter)\b|\bhere(?:’|')s (?:what|why|how)\b/im;
const IMPORTANT = 4.5;

/** Everyone who has it, once each. */
export const outletsOf = ({ lead, others }: Story): number =>
  new Set([lead, ...others].map(({ by, publisher }) => by ?? publisher)).size;

/** How much what it says matters, whenever it came out. */
export function weightOf(story: Story): number {
  const { kind, publisher, title, topic, why = [] } = story.lead;
  const reasons = why
    .map((each) => WEIGHT[each] ?? 0)
    .sort((a, b) => b - a)
    .slice(0, REASONS)
    .reduce((sum, each) => sum + each, 0);
  const named = why.some((each) => each.startsWith("$") || isCompany(each) || isCoin(each));
  return (
    4 * (outletsOf(story) - 1) +
    reasons +
    (named ? 1 : 0) +
    (kind === "official" && (topic === "Fed" || topic === "Economy") ? 3 : 0) +
    (WIRES.has(publisher) ? 2 : 0) -
    (FEATURE.test(`${title}\n${story.lead.story?.title ?? ""}`) ? 3 : 0)
  );
}

export const isImportant = (story: Story) => weightOf(story) >= IMPORTANT;

/** The picture to show, and whose it is when that isn't the story's own writer. */
export function pictureOf({ lead, others }: Story): { address: string; from?: string } | null {
  if (lead.picture) return { address: lead.picture };
  const other = others.find(({ picture }) => picture);
  return other?.picture ? { address: other.picture, from: other.publisher } : null;
}

/** A page's title often ends with whose it is, which the front page says anyway. */
const withoutName = (title: string, publisher: string) => {
  const at = Math.max(...[" | ", " - ", " – ", " — "].map((mark) => title.lastIndexOf(mark)));
  const end = title.slice(at + 3).toLowerCase();
  const name = publisher.toLowerCase().replace(/^the /, "");
  return at > 0 && end.includes(name) && end.length < name.length + 12 ? title.slice(0, at) : title;
};

/** A post can be several sentences. The front page has room for the title of what it links to, or the first one. */
export function headlineOf({ publisher, story, title }: Release): string {
  if (story?.title) return withoutName(story.title, publisher);
  const [line] = title.split("\n");
  if (line.length <= 140) return line;
  const end = line.search(/(?<=[^.\s]{3}[.!?]["”’]?)\s+(?=["“‘]?\p{Lu})/u);
  return end > 30 ? line.slice(0, end) : line;
}

export interface FrontPage {
  lead: Story | null;
  tiles: Story[];
  sections: { area: Area; stories: Story[] }[];
  /** In their own words, and one from each. */
  leaders: Release[];
  /** The stories most outlets have, or none on a day when they all write about different things. */
  reported: Story[];
  /** The names and kinds of news that came up most, for such a day. */
  mentioned: { name: string; count: number }[];
}

interface Asked {
  side: Side;
  /** Samples have no times. */
  now?: number;
  /** Everything after this has been loaded. */
  since: number;
  /** The same for officials, which goes further back. */
  saidSince: number;
}

/** `releases` are newest first. Every story is in one place only, beside the two lists on the side. */
export function frontPage(releases: Release[], { side, now, since, saidSince }: Asked): FrontPage {
  const after = (time: number, from: number) => (each: Release) =>
    !now || (each.at ?? 0) >= Math.max(from, now - time);
  const recent = releases.filter(after(RECENT, since));
  // At a quiet time the latest there is has to do
  const stories = storiesIn(recent.length ? recent : releases.slice(0, 30));
  const age = ({ lead }: Story) => (now && lead.at ? (now - lead.at) / HOUR : 0);
  // On the crypto side, news about crypto itself comes before what only touches it
  const fits = ({ lead }: Story) => (side === "crypto" && areasOf(lead).includes("crypto") ? 2 : 0);
  const score = new Map(
    stories.map((each) => [each, weightOf(each) + fits(each) - age(each) * 0.2]),
  );
  const ranked = [...stories].sort((a, b) => (score.get(b) ?? 0) - (score.get(a) ?? 0));

  const used = new Set<Story>();
  const take = (from: Story[], most: number) => {
    const taken = from.filter((each) => !used.has(each)).slice(0, most);
    taken.forEach((each) => used.add(each));
    return taken;
  };
  // A picture fills the top of the page, so one with a picture goes first when it's close
  const top = [...ranked].sort(
    (a, b) =>
      (score.get(b) ?? 0) +
      (pictureOf(b) ? 1.5 : 0) -
      (score.get(a) ?? 0) -
      (pictureOf(a) ? 1.5 : 0),
  );
  const [lead = null] = take(top, 1);
  // Three about one thing would look like one story
  const seen = new Set<string>();
  const varied = top.filter((each) => {
    const about = each.lead.why?.[0] ?? each.lead.id;
    if (each === lead || seen.has(about)) return false;
    seen.add(about);
    return true;
  });
  const tiles = take(varied, TILES);
  const sections = SECTIONS[side]
    .map((area) => ({
      area,
      stories: [
        ...take(
          ranked.filter(({ lead: each }) => areaOf(each) === area),
          IN_A_SECTION,
        ),
      ],
    }))
    .map((section) => ({
      ...section,
      stories: [
        ...section.stories,
        ...take(
          ranked.filter(({ lead: each }) => areasOf(each).includes(section.area)),
          IN_A_SECTION - section.stories.length,
        ),
      ],
    }))
    .filter((section) => section.stories.length);

  const said = new Map<string, { release: Release; score: number }>();
  for (const release of releases) {
    const { at, desk, followed, kind, publisher } = release;
    if (kind !== "social" || release.app || !(desk === "officials" || (followed && !desk)))
      continue;
    if (!after(SAID, saidSince)(release)) continue;
    const old = now && at ? (now - at) / HOUR : 0;
    const worth = weightOf({ lead: release, others: [] }) - old * 0.03;
    if (worth > (said.get(publisher)?.score ?? -Infinity))
      said.set(publisher, { release, score: worth });
  }
  const leaders = [...said.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, LEADERS)
    .map(({ release }) => release);

  const counted = new Map<string, number>();
  for (const { lead: each } of stories)
    for (const name of each.why ?? [])
      if (name in WEIGHT || isCompany(name) || isCoin(name) || name.startsWith("$"))
        counted.set(name, (counted.get(name) ?? 0) + 1);

  return {
    lead,
    tiles,
    sections,
    leaders,
    reported: stories
      .filter((each) => outletsOf(each) > 1)
      .sort((a, b) => outletsOf(b) - outletsOf(a) || (score.get(b) ?? 0) - (score.get(a) ?? 0))
      .slice(0, REPORTED),
    mentioned: [...counted]
      .filter(([, count]) => count > 1)
      .sort((a, b) => b[1] - a[1])
      .slice(0, REPORTED)
      .map(([name, count]) => ({ name, count })),
  };
}
