import { ROUTES } from "@/lib/constants/routes";
import {
  type Icon,
  IconBuildingBank,
  IconCalendarDollar,
  IconChartArcs,
  IconChartBar,
  IconChartCandle,
  IconCurrencyBitcoin,
  IconDatabase,
  IconDroplets,
  IconLayoutGrid,
  IconListDetails,
  IconNews,
  IconPlayerPlay,
  IconReceipt2,
  IconSettings,
  IconShoppingCart,
  IconWallet,
} from "@tabler/icons-react";

export interface NavItem {
  label: string;
  href: string;
  icon: Icon;
}

export interface NavGroup {
  name: string;
  items: NavItem[];
}

export type Side = "crypto" | "stocks";

/** The two sides of the menu. Each opens on its first page. */
export const SIDES: Record<
  Side,
  { label: string; covers: string; icon: Icon; groups: NavGroup[]; docked: string[] }
> = {
  crypto: {
    label: "Crypto",
    covers: "Crypto and DeFi",
    icon: IconCurrencyBitcoin,
    groups: [
      {
        name: "Holdings",
        items: [
          { label: "Wallet", href: ROUTES.WALLET, icon: IconWallet },
          { label: "Loans", href: ROUTES.LOANS, icon: IconBuildingBank },
          { label: "Vaults", href: ROUTES.VAULTS, icon: IconLayoutGrid },
        ],
      },
      {
        name: "Exchange",
        items: [
          { label: "Liquidity Pools", href: ROUTES.LIQUIDITY_POOLS, icon: IconDroplets },
          { label: "Swap", href: ROUTES.SWAP, icon: IconReceipt2 },
        ],
      },
    ],
    docked: [ROUTES.WALLET, ROUTES.VAULTS, ROUTES.SWAP, ROUTES.PORTFOLIO],
  },
  stocks: {
    label: "Stocks",
    covers: "Stocks, ETFs, options and futures",
    icon: IconChartCandle,
    groups: [
      {
        name: "Prices",
        items: [
          { label: "Markets", href: ROUTES.MARKETS, icon: IconChartArcs },
          { label: "Options", href: ROUTES.OPTIONS, icon: IconListDetails },
          { label: "Futures", href: ROUTES.FUTURES, icon: IconCalendarDollar },
        ],
      },
      {
        name: "Testing",
        items: [
          { label: "Trading", href: ROUTES.TRADING, icon: IconShoppingCart },
          { label: "Replay", href: ROUTES.REPLAY, icon: IconPlayerPlay },
          { label: "Price data", href: ROUTES.PRICE_DATA, icon: IconDatabase },
        ],
      },
    ],
    docked: [ROUTES.MARKETS, ROUTES.OPTIONS, ROUTES.TRADING, ROUTES.PORTFOLIO],
  },
};
export const SIDE_NAMES: Side[] = ["crypto", "stocks"];

/** On both sides, because these pages cover everything. */
export const SHARED: NavItem[] = [
  { label: "Portfolio", href: ROUTES.PORTFOLIO, icon: IconChartBar },
  { label: "News", href: ROUTES.NEWS, icon: IconNews },
  { label: "Settings", href: ROUTES.SETTINGS, icon: IconSettings },
];

const itemsOf = (side: Side) => SIDES[side].groups.flatMap(({ items }) => items);

export const NAV: NavItem[] = [...SIDE_NAMES.flatMap(itemsOf), ...SHARED];

/** Which side a page is on, or null when it's on both. */
export const sideOf = (href: string): Side | null =>
  SIDE_NAMES.find((side) => itemsOf(side).some((item) => item.href === href)) ?? null;

/** The dock has room for a few pages. The rest are behind its More button. */
export function dockItems(side: Side) {
  const { docked } = SIDES[side];
  const all = [...itemsOf(side), ...SHARED];
  return {
    shown: all.filter(({ href }) => docked.includes(href)),
    more: all.filter(({ href }) => !docked.includes(href)),
  };
}
