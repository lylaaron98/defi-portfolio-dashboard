/**
 * Tells news about money from everything else outlets post: markets, the economy, companies, central banks,
 * crypto, and the politics and conflicts that move prices. It only looks at words and at the section of the
 * outlet's own site, so nothing is sent anywhere and it's sometimes wrong. docs/news.md says how often.
 */
import type { Side } from "@/features/dashboard/lib/navigation";
import { COINS, COMPANIES, LINKED, namesIn } from "./names";
import type { Desk } from "./outlets";
import { matcher } from "./words";

const CRYPTO = matcher(
  `
    crypto(?:currency|currencies)?|bitcoin|btc|ether|ethereum|eth|solana|xrp|zcash|zec|dogecoin|stablecoins?|blockchain|defi|coinbase|binance|tokeni[sz]ed|tokeni[sz]ation
  `,
  "giu",
);

/** One of these is enough by itself from a business outlet. Others need a second sign. */
const SURE = [
  // Markets
  matcher(
    `
    (?:stock|bond|equity|equities|debt|credit|currency|housing|property|oil|commodity|financial|prediction|bull|bear|emerging|jobs|labou?r|job|money|capital|global|crypto|perps?) ?-?markets?
    stocks|equities|share ?holders?|share (?:price|sale|buyback)s?|shares (?:rise|fall|jump|surge|slump|slide|soar|sink|drop|gain|tumble|plunge|climb|hit|of)
    (?:stock|shares?) (?:rises?|falls?|jumps?|surges?|slumps?|slides?|soars?|sinks?|drops?|gains?|tumbles?|plunges?|climbs?|split|pick|exchange|index)
    s&p(?: 500)?|nasdaq|dow jones|nikkei 225|ftse(?: 100)?|russell 2000|stoxx|hang seng|kospi|wall street|wall st
    bull market|bear market|sell-?off|investors?|investments?|investing|hedge funds?|private equity|private credit|venture capital|mutual funds?|index funds?|etfs?|ipos?|goes? public|going public|dividends?|buybacks?|earnings|short[- ]sellers?|market (?:value|cap)
    (?:treasury|bond|gilt)s? yields?|treasuries|gilts|bonds|bondholders?|yen|yuan|renminbi|sterling|stronger dollar|weaker dollar|the dollar|basis points?|perps
    commodit(?:y|ies)|crude|brent|opec\\+?|barrels?|oil (?:price|supply|supplies|tanker|demand|producer|export|shock)s?|natural gas|lng|copper|lithium|nickel|rare earths?|bullion|gold (?:prices?|heads|rises|falls|slips|gains|climbs|hits)|hormuz|oil tankers?
  `,
    "giu",
  ),
  // The economy and who runs it
  matcher(
    `
    econom(?:y|ies|ics?|ists?)|inflation|deflation|stagflation|recession|gdp|consumer prices|cost of living|unemployment|jobless|payrolls|jobs (?:numbers|report|data)|layoffs?|laid off|job cuts|wages?
    interest rates?|rate[ -](?:hike|cut|rise|increase|decision)s?|central banks?|federal reserve|the fed|fed(?:’|')s|fomc|bank of (?:england|japan|korea|canada)|ecb|pboc|warsh|powell|lagarde
    tariffs?|trade (?:war|escalation|deal|talks|deficit|surplus|barriers?|defen[cs]es?|policy)|export (?:control|curb|ban)s?|chip (?:control|export|curb|ban|bill)s?|sanctions?|protectionis[mt]|supply chains?|imports?|exports?
    treasury (?:secretary|department)|bessent|budget deficit|national debt|tax(?:es)? (?:cut|rise|hike|credit|appeal|plan|bill)s?|corporate tax|wealth tax|fiscal|austerity|imf|world bank|sec chair|cftc|antitrust|ftc|debanking
  `,
    "giu",
  ),
  // Companies
  matcher(
    `
    takeovers?|merger|mergers|acquisitions?|acquires?|acquiring|buyout|bankruptcy|insolvency|chapter 11|startups?|start-ups?|valuations?|valued at|valuing|series [a-f]|raises \\$|revenues?|profits?|profitab(?:le|ility)|quarterly|sales (?:rise|fall|drop|slump|jump|growth)|turnaround|fintech|finance (?:chief|director|minister)s?|main lender|funding rounds?|market returns?|fuel supply|force majeure|data cent(?:er|re)s?
    banks?|bankers?|banking|lenders?|insurers?|mortgages?|home ?buyers|housing (?:price|crisis|starts|stocks)s?|home (?:prices|sales)|real estate|retailers?|automakers?|carmakers?|chip ?makers?|semiconductors?|airlines?
  `,
    "giu",
  ),
  CRYPTO,
];

/** Signs of business, but not enough alone. */
const MAYBE = matcher(
  `
  (?:multi)?(?:billion|trillion|million)s?|[$€£¥]\\d[\\d,.]*(?:bn|m|tn|k|b)?|\\d[\\d,.]*bn|\\d+(?:\\.\\d+)?%|percent
  ceos?|cfo|chief executive|chairman|founders?|cofounders?|co-founders?|executives?|boss(?:es)?|board|compan(?:y|ies)|firms?|business(?:es)?|corporate|corporations?|industry|industries|enterprise|manufactur(?:er|ers|ing)|factor(?:y|ies)|suppliers?|consumers?|customers?|shoppers|brand|brands
  stock|stocks?|shares?|stake|fund|funds|funding|funded|financ(?:e|es|ing|ial)|loans?|debt|savings|pensions?|retirement|401\\(k\\)|budget|taxes|tax|irs|costs?|prices?|pricing|sales|sells?|selling|sold|spending|deals?|offers?|bids?|buys?|buying|bought|trade|traders?|trading|market|markets|rates?|subsid(?:y|ies)|fees?|fares?
  oil|gas|energy|electricity|power|nuclear|solar|renewables|mining|miners?|shipping|tankers?|ships?|chips?|ai|a\\.i\\.|artificial intelligence|robotaxis?|evs?|batter(?:y|ies)|drugmakers?|fda|glp-1|weight-loss drug
  regulators?|regulations?|lawsuit|commerce department|commerce secretary|lutnick|treasury|congress|white house|strike|union|unions|workers|hiring|jobs|workforce|economic
`,
  "giu",
);

/** Family, food, sport and the like. News about money rarely says these, so it then needs more than one sign. */
const LIFE = matcher(
  `
  recipes?|cook(?:ing|s)?|chef|restaurants?|brunch|dinner|dessert|cocktails?|wine|christmas|thanksgiving|gifts?|holiday (?:season|movies?|travel)|halloween
  (?:mom|dad|husband|wife|nann(?:y|ies)|friends|friendship|teens?|children|kids|parents|lobster|identity crisis)
  my (?:mom|mother|dad|father|husband|wife|sister|brother|son|daughter|parents|kids?|best friend|friends?|boyfriend|girlfriend|family|partner|in-laws)|i(?:’|')?(?:m| am| was| moved| left| quit| tried| ordered| spent| took| visited| married| pay| never| thought| grew| lived)|marriage|married|dating|divorce|wedding|parenting|grandparents?|toddlers?
  movies?|films?|actor|actress|album|singer|rapper|novels?|books? of|tv show|season \\d|streaming now|box office|celebrit(?:y|ies)|gift guide|dinosaur|fossil|podcast episodes?|puzzles?|crossword|quiz|alphadots|obituar(?:y|ies)|dies at|died
  nfl|nba|mlb|nhl|ncaa|quarterback|qb|touchdown|playoffs?|premier league|champions league|europa league|world cup|olympics?|tennis|golf|cricket|test match|boxing day test|baseball|basketball|football(?:er|ers)?|soccer|coach|athletes?|college sports|super bowl
  workouts?|gym|fitness|sleep|skincare|dermatologists?|wellness|horoscope|dog|dogs|cats?|chimp(?:anzee)?|whales?|astronauts?|archaeologists?|vacation|hotels?|cruise|bedroom|wardrobe|outfit|sweaters?
  killed|murder|shooting|shooter|stabbing|convicted of|rape[ds]?|earthquake|flood(?:s|ing)?|wildfires?|storms?
`,
  "giu",
);

const SECTION =
  /\/(?:business(?:day)?|econom(?:y|ics|ic-policy)|markets?|finance|money|personal-finance|investing|companies|crypto|dealbook|energy|your-money)(?:\/|$)/;
const OTHER_SECTION =
  /\/(?:sports?|football|food|travel|style|lifestyle|lifeandstyle|arts|books|movies|music|tv-and-radio|film|culture|entertainment|obituaries|wellness|health|science|recipes|cooking|well|games|commentisfree|real-estate\/luxury)(?:\/|$)/;

const count = (text: string, list: RegExp) => new Set(text.toLowerCase().match(list) ?? []).size;

/** A share named by its symbol, such as $ABC or (NYSE: ABC). This is how any company at all is found. */
const SYMBOL =
  /(?<![\p{L}\p{N}$])\$([A-Z]{1,5})(?![\p{L}\p{N}])|\((?:NYSE|NASDAQ|Nasdaq): ?([A-Z]{1,5})\)/gu;
const COIN_SYMBOLS = new Set("BTC ETH SOL XRP DOGE ZEC ADA BNB USDC USDT HYPE".split(" "));

const WENT =
  "(?:ris(?:e|es|ing)|rose|fall(?:s|ing)?|fell|jump(?:s|ed|ing)?|surg(?:e|es|ed|ing)|slump(?:s|ed|ing)?|slid(?:e|es|ing)?|soar(?:s|ed|ing)?|s[iau]nk(?:s|ing)?|drop(?:s|ped|ping)?|gain(?:s|ed|ing)?|tumbl(?:e|es|ed|ing)|plung(?:e|es|ed|ing)|climb(?:s|ed|ing)?|rall(?:y|ies|ied|ying)|slip(?:s|ped|ping)?|spik(?:e|es|ed|ing)|crash(?:es|ed|ing)?|rebound(?:s|ed|ing)?|down|up)";
const PRICED =
  "(?:stocks?|shares?|futures|prices?|yields?|oil|crude|gold|silver|copper|bitcoin|btc|ether|ethereum|xrp|solana|dollar|yen|euro|nasdaq|dow|s&p(?: 500)?|index)";
/** Between the two, only words such as "are sharply": "bitcoin developers drop a plan" isn't a price. */
const THEN =
  "(?:(?:are|is|was|were|be|have|has|had|could|may|might|will|to|just|also|still|already|price|prices|shares|stock|futures|\\p{L}+ly) ){0,3}";
/** Something with a price that went up or down. */
const MOVE = matcher(`
  ${PRICED} ${THEN}${WENT}
  ${WENT} (?:by |as much as |more than |about |nearly |almost |over )?\\d[\\d.,]*(?:%| ?percent| per ?cent)(?=[^.!?\\n]{0,60}${PRICED})
  ${WENT} (?:to |at )?(?:an? )?(?:new )?(?:record|all-time|52-week|\\p{L}+-year) (?:high|low)s?
  ${PRICED}[^.!?\\n]{0,40} (?:record|all-time|52-week|\\p{L}+-year) (?:high|low|close)s?
  short squeeze|circuit breakers?|(?:stock|share|market|price|oil|bitcoin|crypto) (?:rout|rally|sell-?off|crash|plunge|slump|surge|slide)
`);
const OPTIONS = matcher(`
  (?:call|put|stock|share|equity|zero-day|0dte|bullish|bearish) options?|options (?:trad(?:e|es|er|ers|ing)|market|activity|flow|contracts?|volume|expir(?:y|ation)|bets?|desk|prices?)|puts and calls|calls and puts|implied volatility|vix|open interest|strike price|covered calls?|0dte|gamma squeeze|options clearing
`);

/** The figures and decisions that move shares and crypto alike. */
const RATES = matcher(
  "interest[- ]rates?|rate[ -](?:hike|cut|rise|increase|decision)s?|central banks?|federal reserve|the fed|fed(?:’|')s|fed (?:chair|official|governor|minutes|rate)s?|fomc|warsh|ecb|bank of (?:england|japan)|treasury yields?",
);
const INFLATION = matcher("inflation|deflation|stagflation|consumer prices|cpi|pce");
const JOBS = matcher(
  "payrolls|jobs (?:numbers|report|data)|unemployment|jobless(?: claims)?|labou?r market|job market",
);
const GROWTH = matcher("recession|gdp");

/** Why a post was picked, for what isn't a name. Only what its own words say. */
const TOPICS: [string, RegExp][] = [
  ["Price move", MOVE],
  ["Options", OPTIONS],
  ["Interest rates", RATES],
  ["Inflation", INFLATION],
  ["Jobs", JOBS],
  [
    "Results",
    matcher("earnings|profits?|revenues?|quarterly|sales (?:rise|fall|drop|slump|jump|growth)"),
  ],
  ["Listings", matcher("ipos?|goes? public|going public|public offering|stock debut|market debut")],
  [
    "Deals",
    matcher(
      "takeovers?|mergers?|acquisitions?|acquires?|acquiring|buyout|to buy|funding rounds?|raises \\$",
    ),
  ],
  [
    "Trade rules",
    matcher("tariffs?|trade (?:war|deal|talks|truce)|export (?:control|curb|ban)s?|sanctions?"),
  ],
  ["Oil and gas", matcher("oil|crude|opec|natural gas|lng|hormuz")],
  ["Metals", matcher("gold|silver|copper|lithium|nickel|rare earths?|bullion")],
  ["Growth", GROWTH],
];
const MOST_REASONS = 3;
/** For when nothing closer fits, one for each list in `SURE`. */
const BROAD = ["Markets", "Economy", "Companies", "Crypto"];

/** Plainly about shares or their market, even beside a coin's name. */
const ABOUT_SHARES = matcher(
  "stocks?|shares|shareholders?|etfs?|ipos?|nasdaq|nyse|s&p(?: 500)?|dow jones|wall street|earnings",
);

export interface Said {
  text: string;
  /** The title of the page it links to, and where that is. */
  title?: string;
  link?: string;
}

export interface Reading {
  money: boolean;
  /** Which side of the site it belongs on, or nothing when it says neither. */
  sides?: Side[];
  why: string[];
}

const BOTH: Side[] = ["crypto", "stocks"];

/** `money` is for an outlet that writes about little else, so its posts count unless they look like something else. */
export function readPost(
  { text, title = "", link = "" }: Said,
  desk: Desk = "business",
  money = false,
): Reading {
  const all = `${text}\n${title}`;
  const path = link.replace(/^https?:\/\/[^/]+/, "").replace(/[?#].*$/, "");
  const symbols = [...new Set([...all.matchAll(SYMBOL)].map(([, one, other]) => one ?? other))];
  const life = count(all, LIFE) + (OTHER_SECTION.test(path) ? 1 : 0);
  // Two different words from one list say a little more than one does
  const sure = SURE.reduce((sum, list) => {
    const found = count(all, list);
    return sum + (found > 1 ? 3 : found * 2);
  }, 0);
  const known = COMPANIES.test(all);
  const moved = MOVE.test(all);
  const options = OPTIONS.test(all);
  const section = SECTION.test(path);
  const signs =
    sure +
    (symbols.length || options ? 2 : 0) +
    (known ? 1 : 0) +
    (moved ? 1 : 0) +
    count(all, MAYBE) +
    (section ? 2 : 0);
  const firm = sure > 0 || known || moved || options || symbols.length > 0 || section;
  const least = (desk === "business" ? 2 : 3) + (firm ? 0 : 1);
  const counts = money ? signs > life * 2 : signs >= least + life * 2;
  return counts
    ? { money: true, sides: sidesOf(all, symbols), why: reasons(all, symbols) }
    : { money: false, why: [] };
}

function sidesOf(all: string, symbols: string[]): Side[] {
  const coin =
    count(all, CRYPTO) > 0 || COINS.test(all) || symbols.some((each) => COIN_SYMBOLS.has(each));
  if ([RATES, INFLATION, JOBS, GROWTH, LINKED].some((list) => list.test(all))) return BOTH;
  if (!coin) return ["stocks"];
  const shares =
    COMPANIES.test(all) ||
    ABOUT_SHARES.test(all) ||
    symbols.some((each) => !COIN_SYMBOLS.has(each));
  return shares ? BOTH : ["crypto"];
}

function reasons(all: string, symbols: string[]): string[] {
  const names = namesIn(all).slice(0, 2);
  const others = names.length ? [] : symbols.slice(0, 2).map((each) => `$${each}`);
  const topics = TOPICS.flatMap(([name, list]) => (list.test(all) ? [name] : []));
  const close = [...names, ...others, ...topics].slice(0, MOST_REASONS);
  return close.length ? close : BROAD.filter((_, at) => count(all, SURE[at])).slice(0, 1);
}
