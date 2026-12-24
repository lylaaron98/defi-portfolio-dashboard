import { ROUTES } from "@/lib/constants/routes";
import {
  IconBuildingBank,
  IconChartArcs,
  IconChartBar,
  IconDroplets,
  IconLayoutGrid,
  IconReceipt2,
  IconShoppingCart,
  IconWallet,
} from "@tabler/icons-react";

export const NAV = [
  { label: "Markets", href: ROUTES.MARKETS, icon: IconChartArcs },
  { label: "Trading", href: ROUTES.TRADING, icon: IconShoppingCart },
  { label: "Wallet", href: ROUTES.WALLET, icon: IconWallet },
  { label: "Loans", href: ROUTES.LOANS, icon: IconBuildingBank },
  { label: "Vaults", href: ROUTES.VAULTS, icon: IconLayoutGrid },
  { label: "Portfolio", href: ROUTES.PORTFOLIO, icon: IconChartBar },
  { label: "Liquidity Pools", href: ROUTES.LIQUIDITY_POOLS, icon: IconDroplets },
  { label: "Swap", href: ROUTES.SWAP, icon: IconReceipt2 },
];

/** The dock has room for these. The rest are behind its More button. */
const DOCKED = ["Markets", "Trading", "Wallet", "Portfolio"];
export const DOCK_ITEMS = NAV.filter((item) => DOCKED.includes(item.label));
export const MORE_ITEMS = NAV.filter((item) => !DOCKED.includes(item.label));
