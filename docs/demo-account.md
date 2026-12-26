# The demo and real accounts

Everyone has two accounts under one sign-in, and the switch at the top of every page moves between them.

- **Demo** has made-up money, holdings, a wallet and tests. Change them freely.
- **Real** has only your own figures. It never shows made-up money. A page with nothing of yours says so.

Prices and news are the same in both. They're genuine wherever the app can show genuine ones, and marked
**Sample data** where it can't. Neither account places real orders.

## Using the demo

- On Portfolio, add, change or remove any holding.
- On Trading, add simulations and trades beside the made-up test runs.
- On Signals, add, change, mute or remove any monitor. The demo's are checked on made-up prices only.
- On Replay, **Keep in demo** saves your practice trades to Trading, once you've closed your position. They don't
  change the cash on Portfolio. **Practice record**, beside it, adds them up by day.
- **Reset demo**, on Portfolio, Trading and Settings, puts everything back to its start. It asks first, and never
  touches your real figures.

QQQ and SPY in the demo are valued at genuine prices for anyone who may see those: the owner on their own computer,
or an admin who has connected a source. That price wins over one you type. The option starts near the genuine QQQ price,
but its own price is made up, and so are coin prices. On the live site, QQQ and SPY move while the page is open.

## What's kept, and where

- Which account is on is a cookie in that browser. Until you pick one it's Demo, or Real on the owner's computer. A
  browser that already has figures of yours starts on Real.
- The demo's changes stay in that browser, like your own figures, but under other names. The backup file doesn't
  include them.
- Fees on Options, your list on Markets and how the app looks are settings, so both accounts share them.

## For whoever changes this

- `accountInUse` in `web/src/server/account-in-use.ts` says which account to draw. It's never a permission check:
  `guardPage`, `refusal` and `real-prices.ts` still decide who sees what.
- `bookAt` in `web/src/features/own-figures/lib/figures.ts` makes a set of saved figures. `ownBook` is the real one, and
  `demo-books.ts` has the demo's. A page picks one with `BookProvider`, so its Add window writes to the same one.
- `resetDemo` only knows the demo's sets. Never give it `ownBook`.
- Show `NothingYet` in the real account where there's nothing to show, never a sample.
