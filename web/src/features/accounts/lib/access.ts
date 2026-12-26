/*
 * Who can open what. The server decides with this, and the menu uses it to leave out the rest.
 * `scripts/accounts.mjs` runs this file with Node alone, so it imports with full file names.
 */
import { ROUTES } from "../../../lib/constants/routes.ts";

export const ROLES = ["admin", "member", "viewer"] as const;
export type Role = (typeof ROLES)[number];

/**
 * - markets: prices, news and settings
 * - private: holdings, simulations and test results
 * - owner: real prices, and anything that uses the owner's keys
 * - accounts: who can sign in
 */
export type Area = "markets" | "private" | "owner" | "accounts";

const REACH: Record<Role, Area[]> = {
  admin: ["markets", "private", "owner", "accounts"],
  member: ["markets", "private"],
  viewer: ["markets"],
};

export const ROLE_NAMES: Record<Role, { label: string; reach: string }> = {
  admin: { label: "Admin", reach: "Everything, including real prices and accounts" },
  member: { label: "Member", reach: "Every page except Accounts, with sample prices" },
  viewer: { label: "Viewer", reach: "Markets, Options, Futures, News and Settings" },
};

/** Every page behind the sign-in. One that isn't listed can't be opened. */
export const PAGES = {
  [ROUTES.DASHBOARD]: "private",
  [ROUTES.WALLET]: "private",
  [ROUTES.LOANS]: "private",
  [ROUTES.VAULTS]: "private",
  [ROUTES.LIQUIDITY_POOLS]: "private",
  [ROUTES.SWAP]: "private",
  [ROUTES.PORTFOLIO]: "private",
  [ROUTES.TRADING]: "private",
  [ROUTES.TRADES]: "private",
  [ROUTES.REPLAY]: "private",
  [ROUTES.PRICE_DATA]: "private",
  [ROUTES.SIGNALS]: "private",
  [ROUTES.MARKETS]: "markets",
  [ROUTES.OPTIONS]: "markets",
  [ROUTES.FUTURES]: "markets",
  [ROUTES.NEWS]: "markets",
  [ROUTES.SETTINGS]: "markets",
  [ROUTES.ACCOUNTS]: "accounts",
} as const satisfies Record<string, Area>;
export type Page = keyof typeof PAGES;

export interface Account {
  id: string;
  name: string;
  email: string;
  role: Role;
}

/** An account as an admin sees it. */
export interface Person extends Account {
  blocked: boolean;
  /** The day it was added, such as 2026-01-31. */
  added: string;
}

export const isRole = (value: unknown): value is Role => ROLES.some((role) => role === value);

/** No account means sign-in isn't set up, so there are no accounts to manage. */
export const reaches = (account: Account | null, area: Area): boolean =>
  account ? REACH[account.role].includes(area) : area !== "accounts";

export const isPage = (value: unknown): value is Page =>
  typeof value === "string" && Object.hasOwn(PAGES, value);

export const opens = (account: Account | null, page: string): boolean =>
  isPage(page) && reaches(account, PAGES[page]);
