import { refusal } from "@/server/accounts";
import { fromOwnSource } from "@/server/site-prices/answer";

/** US shares and funds whose symbol or name matches. */
export async function GET(request: Request) {
  const refused = await refusal("owner");
  if (refused) return refused;
  return fromOwnSource(request, async (prices, asked) => {
    const text = asked.get("text")?.trim();
    return text && text.length <= 50 ? { shares: await prices.search(text) } : null;
  });
}
