import { type News, type SitePrices, sitePrices } from ".";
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
    return answer({ problem: reasonFor(error) }, 503);
  }
}

function reasonFor(error: unknown) {
  if (error instanceof PriceProblem) return error.message;
  console.warn(`moomoo: ${error instanceof Error ? error.name : "unknown problem"}`);
  return "Prices can’t be read right now.";
}

/** The page is told to open its next connection, and then has this long before the old one ends. */
const RENEW = 270_000;
const LAST = 290_000;
/** The page takes a connection that says nothing for 16 seconds as lost. */
const STILL_HERE = 5_000;

/**
 * Sends changes from the visitor's own source as they happen, until the page closes. Events are "news",
 * "quiet" when it's only there, "renew" near the end, and "stopped" with the reason.
 */
export async function streamFromOwnSource(
  request: Request,
  work: (
    prices: SitePrices,
    asked: URLSearchParams,
    signal: AbortSignal,
  ) => AsyncGenerator<News> | null,
) {
  let prices: SitePrices | null;
  try {
    prices = await sitePrices(request);
  } catch (error) {
    return answer({ problem: reasonFor(error) }, 503);
  }
  if (!prices) return answer({ problem: "Live prices aren’t connected." }, 404);
  const over = new AbortController();
  const news = work(prices, new URL(request.url).searchParams, over.signal);
  if (!news) return answer({ problem: "That can’t be looked up." }, 400);

  const text = new TextEncoder();
  const end = () => over.abort();
  request.signal.addEventListener("abort", end);
  if (request.signal.aborted) end();
  const body = new ReadableStream<Uint8Array>({
    async start(page) {
      const say = (event: string, content: object = {}) => {
        if (over.signal.aborted) return;
        page.enqueue(text.encode(`event: ${event}\ndata: ${JSON.stringify(content)}\n\n`));
      };
      const beat = setInterval(() => say("quiet"), STILL_HERE);
      const renew = setTimeout(() => say("renew"), RENEW);
      const last = setTimeout(end, LAST);
      try {
        for await (const each of news) say("news", each);
      } catch (error) {
        say("stopped", { problem: reasonFor(error) });
      } finally {
        clearInterval(beat);
        clearTimeout(renew);
        clearTimeout(last);
        request.signal.removeEventListener("abort", end);
        end();
        try {
          page.close();
        } catch {
          // The page has already gone
        }
      }
    },
    cancel: end,
  });
  return new Response(body, {
    headers: {
      "Content-Type": "text/event-stream",
      // Without no-transform, Next.js compresses the stream and holds prices back
      "Cache-Control": "no-store, no-transform",
    },
  });
}
