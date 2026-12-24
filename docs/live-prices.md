# Live prices

`make live` shows US share, fund and option prices as they change. It only shows them: nothing is
stored, and no trading rule or test result uses them.

```
make live
make live NAMES="AAPL SPY option:US:SPY:2028-01-21:C:750"
```

Windows doesn't come with `make`. Install [uv](https://docs.astral.sh/uv/) once, then in PowerShell, in the repository's folder, use this instead:

```
cd engine
uv run --locked --env-file ../.env python -m trade_engine live QQQ SPY
```

An option's name is its share, expiry date, `C` for a call or `P` for a put, and strike. Press
Ctrl and C to stop.

## Set up moomoo

moomoo's own program, OpenD, gets the prices and passes them to the engine on the same computer.

1. Download OpenD from [moomoo's developer page](https://open.moomoo.com/api/overview/) and
   open it.
2. Sign in to OpenD yourself, and answer its questionnaire and agreements the first time. Your
   password goes in OpenD only, never in `.env` or a chat.
3. Leave its address at `127.0.0.1`, so that no other device can reach it, and set no encryption
   key. If its port isn't 11111, put the number in `.env` as `MOOMOO_PORT`.
4. Don't unlock trading in OpenD. Prices don't need it.
5. Put `LIVE_SOURCE=moomoo` in `.env`, then run `make live`.

## Good to know

- **It can't trade.** OpenD is able to place orders, so the engine has a fixed list of three messages
  it can send: start, still here, and subscribe to prices. A test checks that none is about an
  account or an order.
- **What's free:** share and fund prices are free while moomoo's promotion lasts. Option prices are
  free above an account size. [moomoo's page](https://open.moomoo.com/api/overview/api-authority)
  has the current terms and limits.
- **One device at a time.** If the moomoo app on your phone takes the live prices, `make live` stops
  and says so. Close the app there and run it again.
- **It stops when it can't be sure.** If OpenD goes quiet or loses its connection, the command ends
  with the reason, so an old price isn't left looking like a live one.
- **Quiet options** may show no last trade, or one from long ago. Look at the bid and ask.
- moomoo's prices are for your own use, so they stay off the public site.

## Add another source

Make a class that follows `LiveSource` in `engine/src/trade_engine/live.py`, put it in its own folder
in `adapters`, and add it to `LIVE_SOURCES` in `adapters/__init__.py`.
