# Real prices in the app

The Markets page shows QQQ and SPY over one day, one week, one month, six months, one year or two
years. An admin who has connected moomoo can look up any US share too. The public site shows made-up sample prices there, unless you're an admin who has connected
moomoo. [live-prices.md](live-prices.md) says how. To see your stored prices, run the app on your own computer.

## See real prices

Do this once:

1. Install [uv](https://docs.astral.sh/uv/) and [Node.js](https://nodejs.org) 22 or later.
2. Download past prices. The steps are in [price-sources.md](price-sources.md).
3. For live prices, follow [live-prices.md](live-prices.md). Without them, the page shows stored
   prices only.
4. In the `web` folder, run `npm ci`.

Then, each time:

```
cd web
npm run local
```

Open <http://localhost:3000/dashboard/markets>. Press Ctrl and C to stop. If you change `.env`, stop it
and start it again. The local database has to be running, with `make up`, unless you use the hosted one.

All of this works on Windows too. Where a message says `make download` or `make migrate`, run these in
the `engine` folder instead:

| Instead of | Run |
| --- | --- |
| `make migrate` | `uv run --locked --env-file ../.env alembic upgrade head` |
| `make download` | `uv run --locked --env-file ../.env python -m trade_engine download` |
| `make news` | `npm run news`, in the `web` folder |
| `make up` | `docker compose up -d --wait`, in the main folder |

## What you'll see

- **Stored prices** end at the last day downloaded. Run the download again to add the days since.
- **Live prices** carry on from there, from the moment you open the page. A dotted line joins the two,
  because no prices are stored for the time between. They aren't saved, so reloading the page starts
  them again.
- **When live prices stop,** the page says why, removes them and goes back to the last stored price,
  with its date. It doesn't reconnect until you press Try again, so it can't take live prices back
  from your phone.
- **Early and late trading,** 04:00 to 20:00 in New York, is in candles of up to 15 minutes. Longer ones cover
  the main session, 09:30 to 16:00.
- Prices aren't adjusted for splits.

## The tabs on Markets

- **Chart** draws candles or a line, and can be zoomed and moved. See [the chart](#the-chart). Average lines
  cover the last 20 and 50 candles.
- **Compare** starts two shares at zero on the first day both have a price.
- **History** uses two years of daily prices. Gains count from the last price on or before the date.
- **My list** holds shares you add yourself, and **Watchlist** your moomoo lists. Both show once moomoo is
  connected.

Splits aren't adjusted for. If a price falls 45% or rises 80% in one day, Compare and History warn that it was
probably a split. Dividends aren't counted either.

## The chart

Pick how long each candle covers: 1, 2, 3, 5, 10, 15 or 30 minutes, 1 or 4 hours, a day or a week. The time ranges,
from 1D to 2Y, pick a length that's easy to read.

- **Zoom** by pinching, or with the plus and minus buttons. With a mouse, click the chart first, then scroll.
- **Go back** by dragging. Older prices load as you get near the start, and **Latest** brings you back.
- **Read a candle** by pointing at it, or by holding a finger on it. The arrow keys work too.
- **Turn your phone sideways** and the chart fills the screen while it's in sight. The button in its corner does the
  same without turning. An iPhone doesn't let a page turn the screen, so its rotation lock has to be off.

A live price is a line across the chart and never part of a candle. With moomoo connected, new candles are read every
minute while the market moves. The last candle can still be growing.

### Indicators

**Indicators** draws calculations: moving averages (SMA 20, 50 and 200, EMA 9 and 21), VWAP, Bollinger Bands, a price
channel, the previous day's levels, the opening range, volume, RSI and MACD. RSI and MACD get a chart of their own
under the prices. The numbers above the chart are for the candle you point at. Older prices load by themselves when a
calculation needs them.

VWAP and the levels follow [price-levels.md](price-levels.md), worked out from the bars the chart has, so they're a little
less exact than the engine's. The chart doesn't know about early closes either: on those few days, trading after 13:00
counts too, and the next day's previous levels include it.

### Strategies

**Strategies** has eight well-known rules. Picking one draws what it needs and marks each finished candle that met it:

| Strategy | Buy | Sell |
| --- | --- | --- |
| Average crossover | EMA 9 rises above EMA 21 | It falls below |
| Golden cross | SMA 50 rises above SMA 200 | It falls below |
| RSI reversal | RSI 14 comes back above 30 | It comes back below 70 |
| MACD crossover | MACD (12, 26) rises above its signal line (9) | It falls below |
| Bollinger bounce | The close comes back above the lower band (20, 2) | It comes back below the upper one |
| Channel breakout | The close is above the 20 candles before | After a buy, it's below the 10 before |
| VWAP cross | The close rises above VWAP | It falls below |
| Opening range breakout | The first close above the first 30 minutes | The first close below them |

They're textbook rules for studying a chart. A mark doesn't say whether it made money, because it leaves out fees, the gap
between bid and ask, and luck. To test a rule properly, write it as a [trading rule](trading-rules.md) and use
[the simulator](simulator.md). Nothing here places an order.

A candle that's still growing never gets a mark. An average that counts every earlier price, such as an EMA, can shift
slightly on its oldest candles when more history loads.

### Drawing

**Draw** has a line, a trend line that carries on to the right, a price across the chart, and Fibonacci levels. Tap or
drag to place one. Tap it later to move or delete it. With the keyboard, pick a candle with the arrows and press Enter.
Points jump to a candle's own high, low, open or close when they're near it.

Drawings and choices stay in this browser. They're never sent anywhere, and another device doesn't have them.

It's drawn with TradingView's Lightweight Charts, which is free under the Apache 2.0 licence. The licence asks for
its notice and a link to TradingView on the page, so keep both under the chart.

**For whoever changes this:** the source gives bars of 1, 5 and 30 minutes and a day, through
`/api/prices/candles`, and `candles.ts` in `web/src/features/prices/lib` joins them into the other lengths. The chart
library only knows UTC, so `newYorkClock` there writes New York's clock as if it were UTC. Calculations are in `studies.ts`, strategies in
`strategies.ts` and drawings in `drawings.ts`. Tests check that no calculation or signal uses a later price.

## The bar at the top of every page

On a wide screen, prices move past between the search box and the account switch. Here it shows QQQ and SPY: live
prices when they're on, and otherwise the last stored ones, with their date. Without real prices it says
**Sample**. It uses the same routes as Markets, so the same people see real prices in it. The code is
`price-ticker.tsx` in `web/src/features/prices/components`.

## How real prices stay private

The price providers don't allow their prices to be shown to others. Stored prices need all of these, and
anything missing means sample prices:

- `REAL_PRICES` is `on`. Only `npm run local` sets it. Never set it on a hosting service.
- The app isn't running on Vercel.
- The page was opened as `localhost` or `127.0.0.1`.
- Whoever is there is an admin, if [sign-in](sign-in.md) is on.

`npm run local` also keeps the app and the engine to this computer, so other devices on your network
can't open them. If something goes wrong with real prices, the page says so. It never swaps in sample
prices.
