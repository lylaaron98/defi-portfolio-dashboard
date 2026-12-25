# Results you can compare

Every `make simulate` saves what it found, so you can compare rules later and see where each figure came
from. Results go in the database your share prices are in, crypto ones too. They stay out of this repository.

| Command                             | What it does                                                             |
| ----------------------------------- | ------------------------------------------------------------------------ |
| `make simulate RULE=name`           | Tests a rule on the practice dates, saves the result and shows it        |
| `make simulate RULE=name FINAL=yes` | The same on the dates kept for a final check. Each use is counted        |
| `make results`                      | Lists every saved result. `RULE=name` shows only that rule's             |
| `make result NUMBER=1`              | Shows one result, and checks it against its trades and the stored prices |
| `make result NUMBER=1 TRADES=yes`   | The same, with every trade and the prices it used                        |

Without `make`, run the last three in the `engine` folder, such as `uv run --locked --env-file ../.env
python -m trade_engine result 1 --trades`.

The Trading page shows the same results when you run the app with `npm run local`. On the public site,
the Demo account has made-up runs and the Real one only what you add.

Its tabs are Results, Compare and Trades. Compare puts two results side by side, and only offers saved ones
that were tested in the same way. Trades lists every trade of the one that's open, and can show only those
that won or lost.

After updating to this version, run `make migrate` once. `make simulate` asks for it if you forget.

## What the figures mean

| Figure                     | What it is                                                                                      |
| -------------------------- | ----------------------------------------------------------------------------------------------- |
| Profit after fees and gap  | What the account gained or lost. Anything still held counts at its last price                   |
| Finished trades            | Bought, and then sold or expired. One that's still held isn't counted                           |
| Win rate                   | The share of finished trades that made money after costs                                        |
| Average gain, average loss | For the trades that won and the ones that lost. One that broke even is in neither               |
| Largest fall               | The furthest the account was below its highest point so far, checked at the end of every minute |
| Worst day                  | The worst change from the end of one session to the end of the next                             |

With fewer than 30 finished trades, there's a warning that it's too few to judge. More than 30 doesn't make
a result right. [How far to trust a result](trust.md) says what else counts, such as how many versions were tried.

**Option results are estimates.** Nobody knows what the gap between bid and ask really was, so each test
runs with a narrow gap and a wide one, and both are shown side by side. The truth can be outside the two.
Between trades in an option, the largest fall goes by its last trade.

## The final check

A rule that's changed until it does well on some dates has only been fitted to them. So the most recent
quarter of the days with prices is kept apart, and a practice test never sees it. Each share, each
crypto pair and the options on a share have their own, because they can cover different dates.

When a rule is finished, run it once with `FINAL=yes`. The result says how often those dates have been used,
by any rule and by this one. A test of options with both gaps is one use. Every use makes the dates say
less, because you start choosing rules by how they did there. A changed rule that keeps its name still
counts as the same one.

- The result is saved before it's shown, so a final check can't be seen without being counted.
- As you download newer prices, the quarter moves on, and its oldest days become practice dates.
- Practice can cover some of these dates too: shares and options keep different ones, and downloading older
  prices moves the quarter back. The result says how many practice tests did.
- The count is for one source. The same dates from another source start again from never.
- It can't know what you've seen elsewhere, such as on a chart.

## Which results compare

`make results` puts results under one heading only if they have the same share or crypto pair, dates, source, simulator,
account and costs. Anything else that differs would explain a difference as well as the rule does. A
`settings` number shows which used the same account and costs.

A rule's version changes with any edit to its file. The engine doesn't keep the older text, so keep a copy
if you may want it back. A change to the engine itself isn't recorded.

## Where a figure comes from

`make result` works every total out again from the saved trades and days, and compares it with what was
saved. Then it looks up each price the trades used, and the minute that made the rule decide. It says if a
price has been corrected or deleted since. A corrected price doesn't change the saved result, so run the
test again.

| Table            | What's in it                                                                                                               |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `run`            | What was tested, when, with which settings, and the totals                                                                 |
| `run_trade`      | Each trade: when it was decided, the minute it filled in, that minute's stored price, the price with the gap, and the fees |
| `run_settlement` | Options held until they expired, with the share's price                                                                    |
| `run_day`        | What the account was worth at the end of each day, and its largest fall                                                    |
| `run_note`       | Orders that were refused or missed, days left out, and anything to check                                                   |

A result keeps the prices of its own trades. `make delete-source` doesn't delete results, so if a source's
terms say its prices have to go, those are still there.

## For whoever changes this

`results.py` in `engine/src/trade_engine` works out the totals, and nothing else does. `result_store.py`
saves and reads, `result_report.py` writes them in the terminal and `result_content.py` for the app. A new
kind of total is a field of `Totals` and a column of `engine.run` with the same name. A position has one
purchase and one end, so a simulation that buys or sells in parts needs a change in `positions`.
