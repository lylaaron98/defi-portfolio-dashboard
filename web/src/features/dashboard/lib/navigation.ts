import { ROUTES } from "@/lib/constants/routes";
import { type Account, opens } from "@/features/accounts/lib/access";
import {
  type Icon,
  IconAccessPoint,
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
  IconUsers,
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
  { label: "Signals", href: ROUTES.SIGNALS, icon: IconAccessPoint },
  { label: "Portfolio", href: ROUTES.PORTFOLIO, icon: IconChartBar },
  { label: "News", href: ROUTES.NEWS, icon: IconNews },
  { label: "Settings", href: ROUTES.SETTINGS, icon: IconSettings },
  { label: "Accounts", href: ROUTES.ACCOUNTS, icon: IconUsers },
];

/** Pages on both sides that show something else on each, so the switch stays on them. */
export const TWO_SIDED: string[] = [ROUTES.NEWS];

const itemsOf = (side: Side) => SIDES[side].groups.flatMap(({ items }) => items);

export const NAV: NavItem[] = [...SIDE_NAMES.flatMap(itemsOf), ...SHARED];

/** Which side a page is on, or null when it's on both. */
export const sideOf = (href: string): Side | null =>
  SIDE_NAMES.find((side) => itemsOf(side).some((item) => item.href === href)) ?? null;

/** The parts of the menu this account can open. A side with no pages left isn't offered. */
export function menuFor(account: Account | null) {
  const allowed = ({ href }: NavItem) => opens(account, href);
  const groups = (side: Side) =>
    SIDES[side].groups
      .map((group) => ({ ...group, items: group.items.filter(allowed) }))
      .filter(({ items }) => items.length);
  return {
    sides: SIDE_NAMES.filter((side) => groups(side).length),
    groups,
    shared: SHARED.filter(allowed),
    all: NAV.filter(allowed),
  };
}
export type Menu = ReturnType<typeof menuFor>;

/** The dock has room for a few pages. The rest are behind its More button. */
export function dockItems(menu: Menu, side: Side) {
  const { docked } = SIDES[side];
  const all = [...menu.groups(side).flatMap(({ items }) => items), ...menu.shared];
  return {
    shown: all.filter(({ href }) => docked.includes(href)),
    more: all.filter(({ href }) => !docked.includes(href)),
  };
}
