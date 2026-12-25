# Trading rules

A trading rule is one Python file. The engine gives it one finished minute at a time, and it answers `BUY`,
`SELL` or `WAIT`. Your own rules stay in your private folder, because this repository is public.

## The test rule

`engine/private-example/rules/example.py` is the test rule for shares. It buys when a minute closes
above VWAP. It sells when one closes below, or in the last five minutes of the session. It's there to prove
that the engine works, and isn't a suggestion to trade. `example_options.py`, next to it, does the same for
options. They're the only rules in the repository.

## Add your own

1. Set up your private folder, as [backups.md](backups.md) says.
2. Copy `example.py` to `rules` in that folder. Give it a new name with small letters, digits and `_`, such
   as `my_rule.py`.
3. Change what `decide` does.
4. Run `make check-rule RULE=my_rule`. It says whether the rule can be used, and shows its version. It runs on
   made-up prices, so it can't tell you whether the rule is any good.
5. Run `make simulate RULE=my_rule` to test it on your stored prices. See [simulator.md](simulator.md).

The rule runs from your private folder. Nothing is copied into the repository.

## What a rule knows

`decide` gets a `Minute`, with only what was known when that minute ended:

| Name | What it is |
| --- | --- |
| `instrument` | What's being traded, such as QQQ |
| `starts_at`, `known_at` | When the minute began, and the moment you're deciding. Both are in UTC |
| `open`, `high`, `low`, `close`, `volume` | The minute's own figures |
| `levels` | VWAP, the previous day, the opening range and the session's times. See [price-levels.md](price-levels.md) |
| `holding` | Whether an earlier `BUY` was filled and is still open |

A level that isn't known yet is `None`, so check for that first. To use earlier minutes, keep them on `self`.
Every run starts with a new copy of the rule, so nothing is left over from the last one.

## What a rule answers

- `BUY` opens a position, and `SELL` closes all of it. A `BUY` while holding, or a `SELL` with nothing held,
  does nothing.
- A rule can buy calls and puts in place of the share. See [option-tests.md](option-tests.md).
- A rule can't sell short.
- A rule isn't asked outside the main session. It should sell before the end if it doesn't want to hold
  overnight.
- Trade size, fees and the daily loss limit come from your account settings, not from the rule.

## What a rule can't use

The engine reads the file before it runs it, and refuses anything that isn't on the list in
`engine/src/trade_engine/rule_check.py`. That keeps out price sources, simulators, files, the internet,
other rule files, the clock and random numbers. So a rule works with any source or simulator, and the same
prices should always give the same decisions. One thing it can't spot is a loop over a Python set of text,
which can change order from one run to the next. Use a list. [The simulator](simulator.md) runs every rule
twice, and stops if the answers differ.

The check catches mistakes. It isn't a lock, so only run rules you wrote or have read.

## Versions

A rule's version is worked out from the text of its file. Any change gives a new version, even to a comment,
so two results with the same version came from the same rule. It doesn't cover changes to the engine.
