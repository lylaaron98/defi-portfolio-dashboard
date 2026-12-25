/* Reads the owner's moomoo watchlists, and looks shares up. Nothing here changes a watchlist. */
import { symbolSchema } from "@/features/prices/lib/chart-data";
import type { Share, Watchlist } from "@/features/prices/lib/shares";
import { z } from "zod";
import { type MoomooClient, readable } from "./moomoo-client";

const DENIED = "moomoo didn’t let this site read your watchlists with the permission you gave.";
const SHOWN = ["STOCK", "ETF"];

const groupsSchema = z.object({
  data: z.object({ group_list: z.array(z.object({ group_name: z.string() })) }),
});
const listedSchema = z.object({
  code: z.string(),
  name: z.string().nullish(),
  stock_type: z.string().nullish(),
});
const listSchema = z.object({
  // One entry in a form that isn't known mustn't hide the rest
  data: z.object({ security_list: z.array(listedSchema.nullable().catch(null)).nullable() }),
});
const searchSchema = z.object({
  data: z.object({
    items: z.array(
      z.object({ code: z.string(), name: z.string().nullish(), sec_type: z.string().nullish() }),
    ),
  }),
});

/** Null for anything but a US share or fund. */
function shareOf(code: string, name: string | null | undefined, type: string | null | undefined) {
  if (!code.startsWith("US.") || (type && !SHOWN.includes(type))) return null;
  const symbol = symbolSchema.safeParse(code.slice(3)).data;
  return symbol ? { symbol, name: name ?? "" } : null;
}

export async function watchlists(client: MoomooClient): Promise<string[]> {
  const content = await client.ask("/api/v1.0/quote/user-security-group?group_type=ALL", {
    denied: DENIED,
  });
  const names = readable(groupsSchema, content).data.group_list.map((each) => each.group_name);
  return [...new Set(names)];
}

export async function watchlist(client: MoomooClient, name: string): Promise<Watchlist> {
  const asked = new URLSearchParams({ group_name: name });
  const content = await client.ask(`/api/v1.0/quote/user-security?${asked}`, { denied: DENIED });
  const all = readable(listSchema, content).data.security_list ?? [];
  const shares = new Map<string, Share>();
  let others = 0;
  for (const each of all) {
    const share = each && shareOf(each.code, each.name, each.stock_type);
    if (share) shares.set(share.symbol, share);
    else others++;
  }
  return { shares: [...shares.values()], others };
}

export async function search(client: MoomooClient, text: string): Promise<Share[]> {
  // Other countries' shares are left out below, so more are asked for than are shown
  const asked = new URLSearchParams({ keyword: text, page_size: "40" });
  const content = await client.ask(`/api/v1.0/quote/search-quote?${asked}`);
  const found = readable(searchSchema, content).data.items.flatMap(
    ({ code, name, sec_type }) => shareOf(code, name, sec_type) ?? [],
  );
  return [...new Map(found.map((share) => [share.symbol, share])).values()].slice(0, 10);
}
