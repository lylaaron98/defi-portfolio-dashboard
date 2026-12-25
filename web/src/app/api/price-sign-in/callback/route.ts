import type { Outcome } from "@/features/prices/lib/connection";
import { ROUTES } from "@/lib/constants/routes";
import { refusal } from "@/server/accounts";
import { finishSignIn } from "@/server/site-prices";
import { PriceProblem } from "@/server/site-prices/price-problem";

/** Where the price source sends the browser back. The state in the address proves who started it. */
export async function GET(request: Request) {
  const to = (outcome: Outcome) =>
    new Response(null, {
      status: 303,
      headers: {
        Location: `${ROUTES.SETTINGS}?prices=${outcome}`,
        "Cache-Control": "no-store",
        // The address holds a one-time code
        "Referrer-Policy": "no-referrer",
      },
    });
  if (await refusal("owner")) return to("failed");
  try {
    const done = await finishSignIn(request, new URL(request.url).searchParams, "return");
    return to(done ? "connected" : "failed");
  } catch (error) {
    return to(error instanceof PriceProblem ? error.outcome : "failed");
  }
}
