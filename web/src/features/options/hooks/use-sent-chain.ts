import type { Quote } from "@/features/prices/lib/chart-data";
import { canStream, join } from "@/features/prices/lib/price-stream";
import { useEffect, useMemo, useState } from "react";
import type { ContractPrice, LiveChain } from "../lib/types";

/** Every price here is worked through again each time, so a few times a second is enough. */
const REDRAW = 250;
/** How soon to try again after they end. */
const AGAIN = 60_000;

interface Sent {
  /** Which contracts these belong to. */
  key: string;
  share?: Quote;
  contracts: Record<string, ContractPrice>;
}

const visible = () => !document.hidden;

/**
 * A chain with the prices sent since it was read, while `wanted` and while the page can be seen. `live` is
 * false when none are being sent, and the chain is then just as it was read.
 */
export function useSentChain(chain: LiveChain | undefined, wanted: boolean) {
  const [sent, setSent] = useState<Sent | null>(null);
  const symbol = chain?.symbol;
  const ids = chain?.expiry.contracts.map(({ id }) => id).join(",");
  const key = wanted && symbol && ids ? `${symbol} ${ids}` : null;

  useEffect(() => {
    if (!key || !symbol || !ids) return;
    let leave: (() => void) | undefined;
    let again: ReturnType<typeof setTimeout>;
    let redraw: ReturnType<typeof setTimeout> | undefined;
    let waiting: Sent = { key, contracts: {} };

    const drop = () => {
      leave?.();
      leave = undefined;
      clearTimeout(again);
      clearTimeout(redraw);
      redraw = undefined;
      waiting = { key, contracts: {} };
      setSent(null);
    };
    const start = () => {
      if (leave || !visible()) return;
      if (!canStream()) {
        again = setTimeout(start, AGAIN);
        return;
      }
      leave = join({
        symbols: [symbol],
        contracts: ids.split(","),
        onNews: ({ quotes: [share = waiting.share], contracts }) => {
          waiting = {
            key,
            share,
            contracts: {
              ...waiting.contracts,
              ...Object.fromEntries(contracts.map((each) => [each.id, each])),
            },
          };
          redraw ??= setTimeout(() => {
            redraw = undefined;
            setSent(waiting);
          }, REDRAW);
        },
        // What was read is asked for again meanwhile, and says why if the source has stopped
        onEnd: () => {
          leave = undefined;
          drop();
          again = setTimeout(start, AGAIN);
        },
      });
    };
    const seen = () => (visible() ? start() : drop());
    document.addEventListener("visibilitychange", seen);
    start();
    return () => {
      document.removeEventListener("visibilitychange", seen);
      drop();
    };
  }, [key, symbol, ids]);

  const live = sent !== null && sent.key === key;
  const now = useMemo(() => {
    if (!chain || !live) return chain;
    const { share, contracts } = sent;
    return {
      ...chain,
      ...(share?.last && share.lastAt && { share: share.last, at: share.lastAt }),
      expiry: {
        ...chain.expiry,
        contracts: chain.expiry.contracts.map((each) => ({ ...each, ...contracts[each.id] })),
      },
    };
  }, [chain, live, sent]);
  return { chain: now, live };
}
