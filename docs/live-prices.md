# Live prices

`make live` shows US share, fund and option prices as they change. It only shows them: nothing is
stored, and no trading rule or test result uses them.

```
make live
make live NAMES="AAPL SPY option:US:SPY:2028-01-21:C:750"
```

An option's name is its share, expiry date, `C` for a call or `P` for a put, and strike. Press
Ctrl and C to stop.

## Set up moomoo

Prices come from [moomoo's online service](https://open.moomoo.com/api/overview/getting-started).
You need a moomoo account, but none of its programs.

1. Put `LIVE_SOURCE=moomoo` in `.env`.
2. Run `make live-sign-in`. It shows an address to open in a browser on the same computer.
3. Sign in on moomoo's page. **Tick only the permission to read quotes, `quote:read`,** and leave
   trading unticked.
4. Run `make live`.

moomoo says a sign-in lasts 14 days, so you'll repeat steps 2 and 3 when `make live` asks.

## On Windows

Windows doesn't come with `make`. Install [uv](https://docs.astral.sh/uv/) once, then in PowerShell,
in the repository's folder, use these instead:

```
cd engine
uv run --locked --env-file ../.env python -m trade_engine live-sign-in
uv run --locked --env-file ../.env python -m trade_engine live QQQ SPY
```

## Good to know

- **It can't trade.** The engine refuses a sign-in that allows anything beyond reading prices, and
  doesn't save it. It never sees your moomoo password.
- **The sign-in is private.** It's kept in `sign-ins/moomoo.json` in the data folder, which git
  ignores. Anyone with that file could read prices as you, so don't share it. Delete it to sign out
  on this computer.
- **What's free:** share and fund prices are free while moomoo's promotion lasts. Option prices are
  free above an account size. [moomoo's page](https://open.moomoo.com/api/overview/api-authority)
  has the current terms and limits.
- **It stops when it can't be sure.** If the connection is lost or moomoo refuses something, the
  command ends with the reason, so an old price isn't left looking like a live one.
- **Share bids and asks** can be one exchange's best, not the best across the whole market. With
  both Nasdaq TotalView and NYSE Arca switched on, moomoo sends each exchange's separately without
  saying which is which, so they can jump between the two.
- **Quiet options** may show no last trade, or one from long ago. Look at the bid and ask.
- moomoo's prices are for your own use. On the live site only you see them, as below.

## On your phone, from the live site

The live site can ask moomoo itself, so your computer can stay off. Sign-in has to be on, and you have to
be an admin. Before the first time, check that moomoo's terms allow showing its prices on a private page
of your own.

1. On the site, open **Settings**, then **Live prices**, and press **Connect Moomoo**.
2. Sign in on moomoo's page. **Tick only `quote:read`.** The site refuses anything wider.
3. moomoo brings you back, and **Markets** and **Options** show real prices.

If moomoo doesn't bring you back, press **Moomoo didn't bring me back** and follow the steps there. You'll
copy an address from one page to the other.

- **Only you see them.** Each admin connects their own account. Everyone else keeps seeing samples, and so
  does any preview of the site.
- **Look up any US share or fund** at the top of Markets or Options, by symbol or name. Charts use up your
  moomoo account's weekly allowance of past prices, so one is only asked for when you pick a share.
- **My list** is its own tab on Markets. It holds the shares you add with **Add to my list**. It's saved in
  that browser only, so another device has its own.
- **Your moomoo watchlists** are on the Watchlist tab. They're read, never changed or stored. moomoo doesn't say if
  `quote:read` covers them. If it doesn't, the page says so. Only US shares and funds show, up to 200 with
  live prices.
- **Options** shows the 20 strikes nearest the share price for one expiry, sent as they change. The
  Greeks are the app's own estimates. moomoo only gives option prices to accounts that qualify.
- **The Live tag pulses** while something traded in the last two minutes, and stays still otherwise.
- **The bar at the top of every page** shows QQQ, SPY, your list and seven large companies moving past, on
  screens at least 992 pixels wide. It pauses under the pointer. The tag at its left says what the prices are, and
  pressing it stops the bar and its requests until you press it again. It says **Latest** once nothing has traded
  for two minutes.
- **Monitors** on the Signals page use the same prices on every page. See [signals.md](signals.md).
- **They're sent as they change** while the page is open and in view. See [how fast](#how-fast-the-live-site-is).
  Charts come from moomoo as well. No price is stored.
- **Bitcoin and Ether** are on Markets and in the bar, in US dollars. moomoo gives them free for now, and they move at
  weekends too. Without them on your account, nothing shows. They have no chart, monitor or option prices yet.
  Asking moomoo for a coin can give a price minutes old, with a different last close from the one it sends. So the page
  never goes back to an older price, and the change since the last close only shows once moomoo has sent it.
- **The approval is kept encrypted** in the accounts database, in the `price_sign_in` table. The key comes
  from `SIGN_IN_SECRET`, so changing that secret means connecting again. **Disconnect** deletes it here.
  To end it at moomoo too, remove it in moomoo's own settings.
- **moomoo asks again after about 14 days.** The page says so when it happens.
- **Your moomoo app** may lose its best prices while the site is using them. moomoo doesn't say if its
  online service does this. The bar of prices asks on every page, so press the tag at its left, close Markets and
  turn off your monitors to stop asking.
- **On days the market closes early,** prices between the close and 16:00 stay at the closing price.

### How fast the live site is

moomoo sends the site each new price, and the site passes it on within a tenth of a second. Option bids and asks work
the same way, a quarter of a second at a time. The site also asks for everything again every 3 seconds, which gives share bids and asks and
catches anything that wasn't sent.

- moomoo limits how many prices an account can be sent at once: 100 for the smallest. The site follows up to that many,
  the open page's first. The rest come every 3 seconds.
- Vercel's free plan ends a connection after 5 minutes, so the page opens the next one 30 seconds before that.
- An open connection uses the site's free hours: about 180 a month, shared by every page. So it closes when the page is
  out of sight, when nothing has changed for 5 minutes, and after 30 minutes without a touch, key or scroll.
- Without a connection, the page asks every 3 seconds, or every 30 once nothing has changed for 5 minutes. It
  connects again by itself once a price changes.

**For whoever changes this:** `moomoo-push.ts` in `web/src/server/site-prices` follows moomoo, `/api/prices/stream` passes changes
on, and `price-stream.ts` in `web/src/features/prices/lib` shares one connection between everything on the page. `web/vercel.json`
lets Vercel end the connection as soon as the page has gone. Without it, each one would run its full 5 minutes.

## Add another source

Make a class that follows `LiveSource` in `engine/src/trade_engine/live.py`, put it in its own folder
in `adapters`, and add it to `LIVE_SOURCES` in `adapters/__init__.py`.
