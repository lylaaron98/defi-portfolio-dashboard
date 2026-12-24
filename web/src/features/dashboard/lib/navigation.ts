import { ROUTES } from "@/lib/constants/routes";
import {
  type Icon,
  IconBuildingBank,
  IconChartArcs,
  IconChartBar,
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

export const NAV_GROUPS: { name: string; items: NavItem[] }[] = [
  {
    name: "Prices",
    items: [
      { label: "Markets", href: ROUTES.MARKETS, icon: IconChartArcs },
      { label: "Options", href: ROUTES.OPTIONS, icon: IconListDetails },
      { label: "News", href: ROUTES.NEWS, icon: IconNews },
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
  {
    name: "Holdings",
    items: [
      { label: "Wallet", href: ROUTES.WALLET, icon: IconWallet },
      { label: "Portfolio", href: ROUTES.PORTFOLIO, icon: IconChartBar },
      { label: "Loans", href: ROUTES.LOANS, icon: IconBuildingBank },
      { label: "Vaults", href: ROUTES.VAULTS, icon: IconLayoutGrid },
      { label: "Liquidity Pools", href: ROUTES.LIQUIDITY_POOLS, icon: IconDroplets },
      { label: "Swap", href: ROUTES.SWAP, icon: IconReceipt2 },
    ],
  },
];

export const SETTINGS: NavItem = { label: "Settings", href: ROUTES.SETTINGS, icon: IconSettings };
export const NAV: NavItem[] = [...NAV_GROUPS.flatMap(({ items }) => items), SETTINGS];

/** The dock has room for these. The rest are behind its More button. */
const DOCKED = ["Markets", "Trading", "Wallet", "Portfolio"];
export const DOCK_ITEMS = NAV.filter((item) => DOCKED.includes(item.label));
export const MORE_ITEMS = NAV.filter((item) => !DOCKED.includes(item.label));
