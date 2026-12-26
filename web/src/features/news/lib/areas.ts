/** What a story is about, in the few kinds the front page and the row of choices use. It only looks at the reasons in `why`. */
import type { Side } from "@/features/dashboard/lib/navigation";
import type { Share } from "@/features/prices/lib/shares";
import { COIN_CODES, isCoin, isCompany, isTech, linkedToCrypto, TICKERS } from "./names";
import type { Release } from "./types";

export const AREAS = ["economy", "tech", "companies", "crypto", "rules", "world"] as const;
export type Area = (typeof AREAS)[number];

export const AREA_NAMES: Record<Area, string> = {
  economy: "Rates and economy",
  tech: "Tech and AI",
  companies: "Companies",
  crypto: "Coins",
  rules: "Rules and hacks",
  world: "World",
};

/** Which ones get a section of their own on each side of the site. */
export const SECTIONS: Record<Side, Area[]> = {
  stocks: ["economy", "tech", "companies"],
  crypto: ["crypto", "economy", "rules"],
};

/** Reasons that aren't a name. Those not here say too little to go by. */
const BY_REASON: Record<string, Area[]> = {
  "Interest rates": ["economy"],
  Inflation: ["economy"],
  Jobs: ["economy"],
  Growth: ["economy"],
  "Central banks": ["economy"],
  "Trade policy": ["economy"],
  "Oil and gas": ["economy"],
  Metals: ["economy"],
  Economy: ["economy"],
  "Rules and lawsuits": ["rules", "companies"],
  "Hacks and outages": ["rules", "companies"],
  Crypto: ["crypto"],
};
for (const reason of [
  "Results",
  "Analyst view",
  "Deals",
  "Listings",
  "Leadership",
  "Medical approvals",
  "Payouts",
  "Companies",
])
  BY_REASON[reason] = ["companies"];

const ABOUT_AI =
  /(?<![\p{L}\p{N}])(?:AI|A\.I\.|artificial intelligence|chip ?makers?|data cent(?:er|re)s?)(?![\p{L}\p{N}])/u;

const areasOfReason = (reason: string): Area[] => {
  if (isCoin(reason)) return ["crypto"];
  if (linkedToCrypto(reason)) return ["crypto", "companies"];
  if (isTech(reason)) return ["tech", "companies"];
  if (isCompany(reason) || reason.startsWith("$")) return ["companies"];
  return BY_REASON[reason] ?? [];
};

const known = new WeakMap<Release, Area[]>();

/** Everything it's about, with what it says first in front. */
export function areasOf(release: Release): Area[] {
  const before = known.get(release);
  if (before) return before;
  const { desk, kind, title, topic, why = [] } = release;
  const found: Area[] =
    topic === "Fed" || topic === "Economy"
      ? ["economy"]
      : topic === "Filings"
        ? ["companies"]
        : why.flatMap(areasOfReason);
  if (ABOUT_AI.test(title)) found.push("tech");
  if (desk === "world") found.push("world");
  if (!found.length)
    found.push(kind === "official" || desk === "officials" ? "economy" : "companies");
  const areas = [...new Set(found)];
  known.set(release, areas);
  return areas;
}

export const areaOf = (release: Release): Area => areasOf(release)[0];

/** What a named share or coin trades under, such as NVDA. A company that isn't listed in the US has nothing. */
export function symbolOf(reason: string): string | undefined {
  if (!reason.startsWith("$")) return TICKERS[reason] ?? COIN_CODES[reason];
  const symbol = reason.slice(1);
  // Two US funds are called the same as these coins, and a post means the coin
  return Object.values(COIN_CODES).find((code) => code === `${symbol}-USD`) ?? symbol;
}

const ENDING =
  /[ ,]+(?:inc|corp|corporation|co|company|ltd|plc|holdings?|group|class [a-c]|adr|sa|nv|ag|trust|etf)\.?$/i;
const names = new Map<string, string>();
/** A company's name the way news writes it. */
function plainName(full: string): string {
  let name = names.get(full);
  if (name === undefined) {
    name = full.trim();
    while (ENDING.test(name)) name = name.replace(ENDING, "");
    names.set(full, name);
  }
  return name;
}

const LISTED = new Set(Object.values(TICKERS));
const LETTER = /[\p{L}\p{N}]/u;
/** The capital letters matter: Gap is a company, and a gap isn't. */
function says(text: string, name: string): boolean {
  if (name.length < 3) return false;
  for (let at = text.indexOf(name); at >= 0; at = text.indexOf(name, at + 1)) {
    const [before, after] = [text[at - 1] ?? "", text[at + name.length] ?? ""];
    if (!LETTER.test(before) && !LETTER.test(after)) return true;
  }
  return false;
}

/** Whether it names one of these shares. The list never leaves the browser. */
export function namesOneOf(shares: Share[], { title, story, summary, why = [] }: Release): boolean {
  if (!shares.length) return false;
  const said = new Set(why.map(symbolOf));
  const text = `${title}\n${story?.title ?? ""}\n${summary}`;
  return shares.some(
    ({ symbol, name }) =>
      said.has(symbol) ||
      text.includes(`$${symbol}`) ||
      // The feed knows these companies better than a plain comparison does
      (!LISTED.has(symbol) && says(text, plainName(name))),
  );
}
