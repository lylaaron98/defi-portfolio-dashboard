import { exchangesSchema } from "@/features/exchanges/lib/exchanges";
import { problemSchema } from "@/features/prices/lib/chart-data";
import { refusal } from "@/server/accounts";
import { askEngine, onOwnComputer } from "@/server/real-prices";

/** It asks the exchange for each coin's price in turn, which can take a while. */
const LONGEST_WAIT = 60_000;

const answer = (content: object, status = 200) =>
  Response.json(content, { status, headers: { "Cache-Control": "no-store" } });

/** The owner's balances at exchanges. The keys stay with the engine, and never come here. */
export async function GET(request: Request) {
  if (!onOwnComputer(request)) {
    return answer({ problem: "This only works on the owner’s computer." }, 403);
  }
  const refused = await refusal("owner");
  if (refused) return refused;
  try {
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(LONGEST_WAIT)]);
    const reply = await askEngine("/exchanges", signal);
    const content: unknown = await reply.json();
    if (!reply.ok) return answer(problemSchema.parse(content), reply.status);
    return answer(exchangesSchema.parse(content));
  } catch {
    return answer(
      {
        problem:
          "The engine isn’t answering. Stop the app, then start it again with `npm run local`.",
      },
      503,
    );
  }
}
