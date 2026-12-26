import { refusal } from "@/server/accounts";
import { askEngine, realPricesAllowed } from "@/server/real-prices";

/** Says when the engine has stored something new, so the News page can ask for it at once. */
export async function GET(request: Request) {
  if (!realPricesAllowed(request)) return new Response(null, { status: 404 });
  const refused = await refusal("owner");
  if (refused) return refused;
  try {
    const answer = await askEngine("/news/live", request.signal);
    if (!answer.ok) return new Response(null, { status: 503 });
    return new Response(answer.body, {
      headers: {
        "Content-Type": "text/event-stream",
        // Without no-transform, Next.js compresses the stream and holds it back.
        "Cache-Control": "no-store, no-transform",
      },
    });
  } catch {
    return new Response(null, { status: 503 });
  }
}
