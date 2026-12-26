import { ROUTES } from "./routes";

export interface Tab {
  /** What it's called in the page's address. */
  id: string;
  label: string;
  /** Only there for some people, so the page search leaves it out. */
  sometimes?: boolean;
}

/** The parts of each page that has more than one, in order. A page opens on its first. */
export const TABS = {
  [ROUTES.MARKETS]: [
    { id: "chart", label: "Chart" },
    { id: "compare", label: "Compare" },
    { id: "history", label: "History" },
    { id: "mine", label: "My list", sometimes: true },
    { id: "watchlist", label: "Watchlist", sometimes: true },
  ],
  [ROUTES.OPTIONS]: [
    { id: "chain", label: "Chain" },
    { id: "strategies", label: "Strategies" },
    { id: "volatility", label: "Volatility" },
    { id: "cost", label: "Cost check" },
  ],
  [ROUTES.TRADING]: [
    { id: "results", label: "Results" },
    { id: "compare", label: "Compare" },
    { id: "trades", label: "Trades" },
  ],
  [ROUTES.REPLAY]: [
    { id: "replay", label: "Replay" },
    { id: "record", label: "Practice record" },
  ],
  [ROUTES.PRICE_DATA]: [
    { id: "coverage", label: "Coverage" },
    { id: "gaps", label: "Gaps" },
    { id: "odd", label: "Odd prices" },
    { id: "stored", label: "Stored" },
  ],
  [ROUTES.NEWS]: [
    { id: "latest", label: "Feed" },
    { id: "calendar", label: "Calendar" },
    { id: "watch", label: "Watch" },
    { id: "sources", label: "Sources" },
  ],
  [ROUTES.SIGNALS]: [
    { id: "alerts", label: "Alerts" },
    { id: "monitors", label: "Monitors" },
  ],
  [ROUTES.PORTFOLIO]: [
    { id: "overview", label: "Overview" },
    { id: "holdings", label: "Holdings" },
    { id: "risk", label: "Risk" },
    { id: "history", label: "History" },
  ],
} as const satisfies Record<string, readonly Tab[]>;
export type TabbedPage = keyof typeof TABS;
export type TabOf<Page extends TabbedPage> = (typeof TABS)[Page][number]["id"];

/** The first part keeps the page's own address. `now` is what else the address asks for, which stays. */
export function tabAddress(page: TabbedPage, id: string, now = "") {
  const others = new URLSearchParams(now);
  others.delete("tab");
  const asked = [id === TABS[page][0].id ? "" : `tab=${id}`, others.toString()].filter(Boolean);
  return asked.length ? `${page}?${asked.join("&")}` : page;
}

/** Every part that can be looked up by name, apart from the ones a page opens on. */
export const tabsToFind = (page: string) =>
  Object.hasOwn(TABS, page)
    ? (TABS[page as TabbedPage] as readonly Tab[])
        .slice(1)
        .filter(({ sometimes }) => !sometimes)
        .map(({ id, label }) => ({ label, href: tabAddress(page as TabbedPage, id) }))
    : [];
