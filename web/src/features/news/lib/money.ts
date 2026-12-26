/**
 * Tells news about money from everything else outlets post: markets, the economy, companies, central banks,
 * crypto, and the politics and conflicts that move prices. It only looks at words and at the section of the
 * outlet's own site, so nothing is sent anywhere and it's sometimes wrong. docs/news.md says how often.
 */
import type { Desk } from "./outlets";

const words = (list: string, flags = "iu") =>
  new RegExp(
    `(?<![\\p{L}\\p{N}])(?:${list
      .trim()
      .split(/\s*\n\s*/)
      .join("|")})(?![\\p{L}\\p{N}])`,
    flags,
  );

/** One of these is enough by itself from a business outlet. Others need a second sign. */
const SURE = [
  // Markets
  words(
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
  words(
    `
    econom(?:y|ies|ics?|ists?)|inflation|deflation|stagflation|recession|gdp|consumer prices|cost of living|unemployment|jobless|payrolls|jobs (?:numbers|report|data)|layoffs?|laid off|job cuts|wages?
    interest rates?|rate[ -](?:hike|cut|rise|increase|decision)s?|central banks?|federal reserve|the fed|fed(?:’|')s|fomc|bank of (?:england|japan|korea|canada)|ecb|pboc|warsh|powell|lagarde
    tariffs?|trade (?:war|escalation|deal|talks|deficit|surplus|barriers?|defen[cs]es?|policy)|export (?:control|curb|ban)s?|chip (?:control|export|curb|ban|bill)s?|sanctions?|protectionis[mt]|supply chains?|imports?|exports?
    treasury (?:secretary|department)|bessent|budget deficit|national debt|tax(?:es)? (?:cut|rise|hike|credit|appeal|plan|bill)s?|corporate tax|wealth tax|fiscal|austerity|imf|world bank|sec chair|cftc|antitrust|ftc|debanking
  `,
    "giu",
  ),
  // Companies
  words(
    `
    takeovers?|merger|mergers|acquisitions?|acquires?|acquiring|buyout|bankruptcy|insolvency|chapter 11|startups?|start-ups?|valuations?|valued at|valuing|series [a-f]|raises \\$|revenues?|profits?|profitab(?:le|ility)|quarterly|sales (?:rise|fall|drop|slump|jump|growth)|turnaround|fintech|finance (?:chief|director|minister)s?|main lender|funding rounds?|market returns?|fuel supply|force majeure|data cent(?:er|re)s?
    banks?|bankers?|banking|lenders?|insurers?|mortgages?|home ?buyers|housing (?:price|crisis|starts|stocks)s?|home (?:prices|sales)|real estate|retailers?|automakers?|carmakers?|chip ?makers?|semiconductors?|airlines?
  `,
    "giu",
  ),
  // Crypto
  words(
    `
    crypto(?:currency|currencies)?|bitcoin|btc|ether|ethereum|eth|solana|xrp|zcash|zec|dogecoin|stablecoins?|blockchain|defi|coinbase|binance|tokeni[sz]ed|tokeni[sz]ation
  `,
    "giu",
  ),
];

/** Companies whose news moves prices. A name isn't always about its business, so it needs something more. */
const COMPANIES = words(`
  nvidia|apple|microsoft|alphabet|google|amazon|aws|meta|tesla|spacex|openai|anthropic|broadcom|amd|intel|tsmc|samsung|oracle|dell|ibm|qualcomm|arm holdings|asml|sk hynix|micron|coreweave|palantir|salesforce|adobe|netflix|disney|paramount|warner bros|comcast|spotify|uber|lyft|doordash|airbnb|robinhood|paypal|stripe|block inc|visa inc|mastercard|x money
  berkshire|buffett|jpmorgan|jamie dimon|goldman(?: sachs)?|morgan stanley|citigroup|citi|bank of america|wells fargo|blackrock|blackstone|hsbc|barclays|ubs|deutsche bank|softbank|berkshire hathaway
  toyota|honda|nissan|volkswagen|bmw|mercedes|ford|gm|general motors|stellantis|byd|hyundai|rivian|waymo|cybercab|boeing|airbus|lockheed|exxon|chevron|shell plc|bp|aramco|totalenergies
  pfizer|moderna|merck|eli lilly|novo nordisk|astrazeneca|roche|novartis|bayer|johnson & johnson|unitedhealth(?:care)?|walmart|costco|target corp|nike|adidas|starbucks|mcdonald(?:’|')s|coca-cola|pepsico|nestl[eé]|unilever|procter|lvmh|ikea|home depot|sony|nintendo|alibaba|tencent|bytedance|tiktok|huawei|xiaomi|baidu|jd\\.com|temu|shein|kalshi|polymarket
`);

/** Signs of business, but not enough alone. */
const MAYBE = words(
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
const LIFE = words(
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

export interface Said {
  text: string;
  /** The title of the page it links to, and where that is. */
  title?: string;
  link?: string;
}

/** `money` is for an outlet that writes about little else, so its posts count unless they look like something else. */
export function aboutMoney({ text, title = "", link = "" }: Said, desk: Desk, money = false) {
  const all = `${text}\n${title}`;
  const path = link.replace(/^https?:\/\/[^/]+/, "").replace(/[?#].*$/, "");
  const life = count(all, LIFE) + (OTHER_SECTION.test(path) ? 1 : 0);
  // Two different words from one list say a little more than one does
  const sure = SURE.reduce((sum, list) => {
    const found = count(all, list);
    return sum + (found > 1 ? 3 : found * 2);
  }, 0);
  const signs =
    sure + (COMPANIES.test(all) ? 1 : 0) + count(all, MAYBE) + (SECTION.test(path) ? 2 : 0);
  if (money) return signs > life * 2;
  const firm = sure > 0 || COMPANIES.test(all) || SECTION.test(path);
  const least = (desk === "business" ? 2 : 3) + (firm ? 0 : 1);
  return signs >= least + life * 2;
}
