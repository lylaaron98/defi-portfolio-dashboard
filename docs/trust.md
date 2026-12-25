# How far to trust a result

Try enough versions of a rule on the same prices, and one of them does well by luck. So every saved result
gets a verdict that takes account of how many tries there were. It shows with each result on the Trading page,
in `make results` and in `make result NUMBER=1`. Nothing needs setting up, and results you've already saved get
one too.

| Verdict              | What it means                                                                      |
| -------------------- | ---------------------------------------------------------------------------------- |
| Too little to judge  | Fewer than 30 finished trades or 30 days, or the profit isn't known                |
| Didn't make money    | Nothing was left after costs                                                       |
| Not enough evidence  | It made money, but luck could explain it                                           |
| Passed practice only | It made more than luck explains, on dates that rules get changed to fit            |
| Held up so far       | It made more than luck explains, on [the dates kept for a final check](results.md) |

An option result has a narrow gap and a wide one, and gets the worse of their two verdicts.

**This isn't a forecast.** "Held up so far" describes the past. A similar score, tested by its own authors on
352 strategies, had almost no link to how they did afterwards ([section 7.2](https://arxiv.org/pdf/2608.23808)).
That's why this is a verdict in words, with no score out of 100. Use it to throw out weak results, not to
pick a winner.

## What counts as a try

- Every different version of a rule file, and every change to the account or costs, tested on the same share
  or pair, source and gap, on any of the same dates.
- Other rules count too, because you could have picked any of them. The page says how many were this rule's.
- The same version with the same settings is one try, however often it's run or renamed.
- Tries that did nearly the same each day count for less. Ten that move together come to about one.
- Later tries mark down earlier results, so a verdict can change without the result changing.

A final check covers other dates, so it's only counted against other tests that used those.

It can't count what it never saw: ideas you dropped before testing, a rule you read about because it had done
well, or tests in other tools. Tests of the same rule on another share aren't counted together either. If you
tested two shares and kept the better one, trust it a little less than it says.

## The figures

| Figure             | What it is                                                                              |
| ------------------ | --------------------------------------------------------------------------------------- |
| It needs           | The profit at which it stands out from luck, with 95% confidence, after this many tries |
| As the only try    | What it would have needed with no other tries. The difference is the mark-down          |
| Best by luck alone | What the best of that many tries would make, on average, if none had any skill          |

A rule with bigger swings from day to day needs more, because luck can take it further.

## The method

It's the deflated Sharpe ratio, from Bailey and López de Prado, "The Deflated Sharpe Ratio: Correcting for
Selection Bias, Backtest Overfitting and Non-Normality", Journal of Portfolio Management 40 (5), 2014
([paper](https://ssrn.com/abstract=2460551)). A test checks the engine against the paper's own example.

- **Results** are the change in the account each day, with days without a trade counted as nothing.
  Interest on cash isn't taken off.
- **Tries that did the same** are counted with the average of how alike each pair is, as in the paper's appendix A.3.
- **One difference:** the paper measures luck by how far apart the tries' results were. Here, it's how
  far apart they'd be if no rule had any skill, which depends on the number of days. A first draft that loses
  a lot to fees would otherwise put every later result out of reach, and tries that are all alike would
  make the bar too low.

It treats each day as separate from the last, so a rule that holds for weeks looks a bit surer than it is. It
also doesn't compare a rule with simply holding the share. In a rising market, a rule can pass because
the market rose.

## For whoever changes this

`trust.py` in `engine/src/trade_engine` decides, and has no database in it. `trust_in` in `result_store.py` finds
the tries. A verdict is worked out each time it's shown and never saved, so there's no table for it. The
app only puts it into words, in `web/src/features/testing/lib/trust.ts`. Comparing a rule with later practice on
live prices would be another `Verdict` after `HELD_UP`, and isn't built.
