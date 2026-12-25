/*
 * Real prices are for the owner alone, so they only show when the app runs on their own computer.
 * Everything here has to agree before one is fetched. A missing setting means sample prices.
 */
const OWN_NAMES = ["localhost", "127.0.0.1"];

export const realPricesAllowed = onOwnComputer;

/** Also asked before anything that uses the owner's keys. */
export function onOwnComputer(request: { headers: Pick<Headers, "get"> }): boolean {
  // `npm run local` sets this, and nothing else should.
  if (process.env.REAL_PRICES !== "on") return false;
  // Vercel sets this on everything it runs.
  if (process.env.VERCEL) return false;
  // A page elsewhere can point its own name at this computer, so the name has to be this computer's.
  const name = request.headers.get("host")?.replace(/:\d+$/, "") ?? "";
  return OWN_NAMES.includes(name);
}

/** Asks the engine, which only listens on this computer. */
export function askEngine(
  path: string,
  signal: AbortSignal,
  init?: RequestInit,
): Promise<Response> {
  const port = process.env.ENGINE_PORT || "8765";
  return fetch(`http://127.0.0.1:${port}${path}`, { ...init, cache: "no-store", signal });
}
