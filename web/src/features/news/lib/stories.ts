/** Puts repeats of one story together, by comparing words, amounts, shares and times. No AI. */
import type { Release } from "./types";

/** Further apart than this, two headlines are two stories. */
const APART = 12 * 3_600_000;
/** How many words two headlines have to share, and how much of the shorter one that has to be. */
const SHARED = 3;
const ENOUGH = 0.6;
/** How many of those have to say what it's about. "Shares fall today" could be any company. */
const TELLING = 2;

const SMALL = new Set(
  "a an and are as at be been but by for from had has have he her his how in into is it its of on or she than that the their they this to was were what when which who why will with".split(
    " ",
  ),
);
const COMMON = new Set(
  "after ahead amid announce before billion business cent company day deal down earning expect first high investor last low market million month more new news over per percent plan quarter rate record report result revenue sale say share stock today trade trader trillion up us week year".split(
    " ",
  ),
);
const RISING = new Set("beat climb gain higher jump raise rally rise rose soar surge".split(" "));
const FALLING = new Set("cut drop fall fell lose lower miss plunge sink slide slump".split(" "));

interface Words {
  all: Set<string>;
  amounts: Set<string>;
  symbols: Set<string>;
  rising: boolean;
  falling: boolean;
}

const read = new WeakMap<Release, Words>();

/** So "rises" and "rise" count as one word. */
const plain = (word: string) => (word.length > 3 && /[^s]s$/.test(word) ? word.slice(0, -1) : word);

function wordsOf(release: Release): Words {
  const known = read.get(release);
  if (known) return known;
  const text = release.title
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/(\d),(?=\d{3})/g, "$1")
    .replace(/[’']s\b/g, "")
    .replace(/\bu\.s\./gi, "us");
  const found = (text.toLowerCase().match(/\d+(?:\.\d+)?|\p{L}[\p{L}\d]*/gu) ?? [])
    .filter((word) => !SMALL.has(word))
    .map(plain);
  const all = new Set(found);
  const words = {
    all,
    amounts: new Set(found.filter((word) => /^\d/.test(word))),
    symbols: new Set(text.match(/\$[A-Z]{1,5}\b/g) ?? []),
    rising: found.some((word) => RISING.has(word)),
    falling: found.some((word) => FALLING.has(word)),
  };
  read.set(release, words);
  return words;
}

const differ = (one: Set<string>, other: Set<string>) =>
  one.size > 0 && other.size > 0 && ![...one].some((each) => other.has(each));

/** When it isn't sure, it says no: a repeat shown twice is better than a story that's hidden. */
export function sameStory(one: Release, other: Release): boolean {
  if (!one.at || !other.at || Math.abs(one.at - other.at) > APART) return false;
  const [a, b] = [wordsOf(one), wordsOf(other)];
  if (differ(a.amounts, b.amounts) || differ(a.symbols, b.symbols)) return false;
  if (
    (a.rising && !a.falling && b.falling && !b.rising) ||
    (b.rising && !b.falling && a.falling && !a.rising)
  )
    return false;
  const shared = [...a.all].filter((word) => b.all.has(word));
  return (
    shared.length >= SHARED &&
    shared.length >= ENOUGH * Math.min(a.all.size, b.all.size) &&
    shared.filter((word) => !COMMON.has(word) && !/^\d/.test(word)).length >= TELLING
  );
}

export interface Story {
  /** The one that's shown. Never a post when a publisher has it too. */
  lead: Release;
  /** Everyone else who has it, earliest first. */
  others: Release[];
}

const RANK = { official: 0, site: 0, social: 1 };
const writer = ({ publisher, by }: Release) => by ?? publisher;

/** `releases` are newest first, and so are the stories. */
export function storiesIn(releases: Release[]): Story[] {
  const groups: Release[][] = [];
  let near = 0;
  for (const release of [...releases].reverse()) {
    // Going forward in time, a group that's too old for this one is too old for the rest
    while (near < groups.length && (release.at ?? 0) - (groups[near][0].at ?? 0) > APART) near += 1;
    // One publisher's second headline is an update, so it stays separate
    let group: Release[] | undefined;
    for (let at = near; at < groups.length && !group; at += 1) {
      const each = groups[at];
      if (sameStory(each[0], release) && !each.some((had) => writer(had) === writer(release)))
        group = each;
    }
    if (group) group.push(release);
    else groups.push([release]);
  }
  const leads = new Map(
    groups.map((group) => {
      const lead = group.reduce((best, each) => (RANK[each.kind] < RANK[best.kind] ? each : best));
      return [lead, group.filter((each) => each !== lead)];
    }),
  );
  return releases.flatMap((release) => {
    const others = leads.get(release);
    return others ? [{ lead: release, others }] : [];
  });
}

/** Such as "4 min later". */
export function apart(from: number, to: number): string {
  const minutes = Math.round(Math.abs(to - from) / 60_000);
  if (minutes < 1) return "at the same time";
  const long = minutes < 60 ? `${minutes} min` : `${Math.round(minutes / 60)} h`;
  return `${long} ${to < from ? "earlier" : "later"}`;
}
