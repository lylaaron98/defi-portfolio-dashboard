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
- **One day** covers 04:00 to 20:00 in New York. Longer ranges cover the main session, 09:30 to 16:00.
- Prices aren't adjusted for splits.

## The tabs on Markets

- **Chart** draws a line or candles. Candles join short bars until there are 150 or fewer, and never include
  a live price. Average lines cover the last 20 and 50 bars of the range you picked.
- **Compare** starts two shares at zero on the first day both have a price.
- **History** uses two years of daily prices. Gains count from the last price on or before the date.
- **My list** holds shares you add yourself, and **Watchlist** your moomoo lists. Both show once moomoo is
  connected.

Splits aren't adjusted for. If a price falls 45% or rises 80% in one day, Compare and History warn that it was
probably a split. Dividends aren't counted either.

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
