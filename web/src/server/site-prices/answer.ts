import { type SitePrices, sitePrices } from ".";
import { PriceProblem } from "./price-problem";

const answer = (content: object, status = 200) =>
  Response.json(content, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Answers from the visitor's own source. Without one, nothing gets as far as `work`. Each route asks
 * `refusal` first.
 */
export async function fromOwnSource(
  request: Request,
  work: (prices: SitePrices, asked: URLSearchParams) => Promise<object | null>,
) {
  try {
    const prices = await sitePrices(request);
    if (!prices) return answer({ problem: "Live prices aren’t connected." }, 404);
    const content = await work(prices, new URL(request.url).searchParams);
    return content ? answer(content) : answer({ problem: "That can’t be looked up." }, 400);
  } catch (error) {
    const known = error instanceof PriceProblem;
    if (!known) console.warn(`moomoo: ${error instanceof Error ? error.name : "unknown problem"}`);
    return answer({ problem: known ? error.message : "Prices can’t be read right now." }, 503);
  }
}
