import { refusal } from "@/server/accounts";
import { askEngine, realPricesAllowed } from "@/server/real-prices";

/** Passes the engine's live prices on as they arrive. */
export async function GET(request: Request) {
  if (!realPricesAllowed(request)) return new Response(null, { status: 404 });
  const refused = await refusal("owner");
  if (refused) return refused;
  try {
    const answer = await askEngine("/live", request.signal);
    if (!answer.ok) return new Response(null, { status: 503 });
    return new Response(answer.body, {
      headers: {
        "Content-Type": "text/event-stream",
        // Without no-transform, Next.js compresses the stream and holds prices back.
        "Cache-Control": "no-store, no-transform",
      },
    });
  } catch {
    return new Response(null, { status: 503 });
  }
}
