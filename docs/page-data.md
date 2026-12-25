# Where each page gets its figures

The pages came before their data. Each one shows made-up figures, marked **Sample data**, until its
real source is built. News has one on the live site and the owner's computer. Trading, Price data and Liquidity
pools have theirs on the owner's computer only.

| Page | `PageData` method | Real source comes with |
| --- | --- | --- |
| Trading | `results`, or `testRuns` for samples | Built, for the owner's computer. See `results.md` |
| Replay | `session` | Not connected yet. Issues 10 and 15 have what it needs |
| Price data | `priceData` | Built, for the owner's computer. See `data-check.md` |
| Options | `options` | Issue 7 for prices. An admin who has connected moomoo sees its prices instead. Greeks are worked out in the app |
| Futures | `futures` | Not planned yet. Fair value, gains and losses are worked out in the app |
| News | `news` | Built, for the live site and, with more in it, the owner's computer. See `news.md` |
| Portfolio | `holdings`, for the Demo account | The Real account shows what you add. Wallet has the owner's balances |
| Loans, Vaults | `loans`, `vaults` | Not planned yet |
| Liquidity pools | `realPools`, or `pools` for samples | Built, for the owner's computer. It shows prices, trading and fees. See `price-sources.md` |
| Swap | `pools` | Not connected yet. The engine estimates real swaps in the terminal. See `pool-tests.md` |

Money, holdings and tests are only made up in the Demo account. In the Real one, Portfolio and Trading show your own
figures, and Loans says there are none. See `demo-account.md` and `own-figures.md`.

Wallet has the owner's real balances on their computer, and made-up ones in the Demo account. See `wallet.md`.
Markets has real prices. See `app-prices.md`.

## Connecting a real source

1. Write the method so that it returns the same type as the sample, with its name in `source`. The page
   then drops its Sample data mark by itself.
2. Ask `realPricesAllowed` before fetching anything, because real figures are for the owner's computer
   alone. Official news is the exception, because it's public. Each page is drawn for each visit, and asks `guardPage` who's there first. See `sign-in.md`.
3. Check what the source sends with a schema, as `/api/prices` does.
4. Show a failure as one. Never fall back to samples.

## What the samples promise

- Samples agree with each other. The portfolio adds up the loans, vaults and pools shown on their own
  pages, and each share trade uses the prices that Replay shows for that day.
- The sums are real, even though the figures aren't: costs, impermanent loss, option values, futures
  and loan limits are worked out in each feature's `lib` folder and tested.
- Replay works everything out from the minutes that have ended. A practice order fills at the start of
  the next minute.
- Practice orders stay in the page, unless you keep them in the Demo account, where Practice record adds them up. Nothing is sent.
