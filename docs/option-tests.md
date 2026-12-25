# Testing calls and puts

A rule can watch a share and buy one call or put on it at a time. Everything in
[simulator.md](simulator.md) holds here too, and this page has only what's different.

You need the share's prices and its options downloaded, from `make download` and then
`make download-options`. Then run:

```
make simulate RULE=example_options
```

`example_options` is the test rule for options, in `engine/private-example/rules`. It isn't a suggestion to
trade. The command tests only the days with option prices, and shows every result twice: with the narrow gap
and with the wide one. Both are estimates. See [costs.md](costs.md).

## Write a rule for options

Set `trades_options = True` in the rule, and answer `BuyOption` in place of `BUY`:

```python
class MyRule(Rule):
    trades_options = True

    def decide(self, minute: Minute) -> Answer:
        ...
        return BuyOption(OptionType.CALL, days=1, distance=Decimal(2))
```

| In `BuyOption` | What it means | If left out |
| --- | --- | --- |
| The first part | `OptionType.CALL` or `OptionType.PUT` | It's needed |
| `days` | The fewest days until it expires, counting weekends. The first expiry that fits is used | `0`, so today if one expires today |
| `distance` | Dollars from the share's price to the strike: above it for a call, below it for a put. Below zero is the other way | `Decimal(0)` |
| `within` | How far the nearest strike can be from that. If none is close enough, nothing is bought | `Decimal(1)` |
| `hold` | `True` keeps it when the session ends | `False` |

`SELL` and `WAIT` work as they do for shares. The rule sees the share's minutes and whether it holds something,
but not the option's own price.

## Which contracts it can buy

Only one that had already traded by the end of the minute the rule is deciding on. That's proof that it existed.
The order then waits for the next minute, and is missed if nobody trades that contract in it.

**Buying options that expire on a later day can flatter or hurt a result.** The download picks its strikes near
the share's opening price on the day they expire, which nobody knew earlier. If the share moves far first, the
strike a rule wants on an earlier day isn't stored, and the purchase is refused. So a big move is more likely to
be left out. The number of refusals is shown. Options bought on the day they expire don't have this problem.

## Size and limits

It buys one contract, which is 100 shares' worth, so `trade_size` isn't used. `largest_trade` is checked when the
rule decides and again at the price it fills at. `daily_loss_limit` works as it does for shares. In a minute when
nobody trades the option, that limit goes by its last trade, so it can react late.

## Selling and expiry

- Without `hold`, the engine starts selling five minutes before the session ends, and tries again each minute.
  It buys nothing in those five minutes.
- One that nobody traded in that time is flagged. It's sold the next day, or settled if that was its last.
- One still held at the end of its last session is settled at the share's last trade of the session: the
  difference from the strike, or nothing if it's worthless. The official closing price can differ by a few cents.
- Settling is free here. Your broker may charge for it, and may hand over shares in place of cash.

## When a result isn't known

A position that's still held when the prices end counts at its price in that last minute. If nobody traded it
then, or it expired on a day that was left out, it's flagged and the profit shows as not known. An old price is
never used in its place.

An option's day is left out if [the data check](data-check.md) found an impossible price in it, or its download
didn't finish.
