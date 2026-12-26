import { refusal } from "@/server/accounts";
import { fromOwnSource } from "@/server/site-prices/answer";

/** When the largest US companies report in a month such as 2027-01. */
export async function GET(request: Request) {
  const refused = await refusal("owner");
  if (refused) return refused;
  return fromOwnSource(request, async (prices, asked) => {
    const events = await prices.earnings(asked.get("month") ?? "");
    return events && { source: "moomoo", events };
  });
}
