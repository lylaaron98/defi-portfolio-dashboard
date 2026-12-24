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
- moomoo's prices are for your own use, so they stay off the public site.

## Add another source

Make a class that follows `LiveSource` in `engine/src/trade_engine/live.py`, put it in its own folder
in `adapters`, and add it to `LIVE_SOURCES` in `adapters/__init__.py`.
