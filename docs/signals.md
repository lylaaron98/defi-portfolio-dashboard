# Monitors and alerts

The Signals page watches prices and tells you when something changes. It works on the live site for an admin who has
connected a source of live prices, as [live-prices.md](live-prices.md) explains. The demo shows made-up monitors on
made-up prices.

## Add a monitor

Open Signals, press **New monitor**, and fill in the sentence:

| Kind | Example | Ready to alert again |
| --- | --- | --- |
| Price | QQQ rises above $120.00 | Once the price has gone back by 0.1% |
| Move | QQQ falls 0.5% within 30 minutes | Once the move is less than half that size |
| Level | SPY crosses below VWAP | Once the price has gone back by 0.1%, or the next day |
| Strategy | QQQ gives a buy signal, average crossover | At the next signal, after a candle ends |

- The preview counts how often it would have alerted over the last 5 trading days. It never shows a profit, because it
  doesn't test trades. The simulator does that.
- A move is measured from the highest or lowest price within the time you pick.
- **Warn me when it's close** speaks up within 0.5% of a price or a level. VWAP has no warning, because the price is
  always close to it.
- **At most once an hour** leaves out alerts that come sooner after the last.
- The strategies are the textbook ones from the chart on Markets.

You can have up to 50. Changing what one watches for, or turning it back on, starts it afresh.

## What you'll see

An alert shows as a banner on whichever page is open, and the bell at the top counts the monitors that are over their
limit. Signals lists what happened in the last 30 days, with your limit but not the price at the time.

| State | Meaning |
| --- | --- |
| OK | Checked, and not at its limit |
| Warning | Within 0.5% of its limit |
| Alert | At its limit, until it goes back |
| Already past | It was past its limit when you added it, so it waits for the price to go back first |
| Waiting | Nothing has traded for 5 minutes, or a level isn't known yet |
| Can't check | Prices stopped arriving. It tries again every 30 seconds |
| Muted | Still followed, but nothing is said |

## Limits

- **It only checks while PulseFi is open on your screen.** Nothing is checked on a locked phone or in a tab you can't
  see, and nothing arrives as a phone notification.
- It checks each price as it's sent, or every 3 to 30 seconds when prices can't be sent. A price that jumps past a limit
  and back between two of these can be missed. See [how fast](live-prices.md#how-fast-the-live-site-is).
- An alert says what a price did. It isn't advice, and nothing here can trade.

## For developers

The code is in `web/src/features/signals`.

- `lib/check.ts` decides everything, for both the live checks and the preview. It takes prices one at a time, and a test
  checks that later prices never change an earlier alert.
- `lib/watch.ts` says how each monitor stands against the live prices, and `hooks/use-watch.ts` asks for them.
- `components/signals-provider.tsx` is around every page. It only loads the checking code in Real, with a source connected.
- `web/src/server/monitors.ts` keeps monitors encrypted in the `monitor` table of the accounts database, one row for each
  account. It makes the table with the first monitor, so there's no command to run. It keeps limits and times, and
  never a price that was read. The key comes from `SIGN_IN_SECRET`, so changing that secret means starting again, which
  the page offers.
- Quotes are shared through `web/src/features/prices/lib/shared-quotes.ts`, so having monitors, the bar at the top and
  Markets open together asks no more often than one of them.
- The demo's monitors are in `lib/demo.ts` and stay in the browser.
