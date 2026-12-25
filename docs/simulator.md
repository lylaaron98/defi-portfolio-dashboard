# The simulator

The simulator tests a trading rule on past prices. For rules that buy calls and puts, read
[option-tests.md](option-tests.md) too. It keeps a made-up account, and nothing is ever sent
to a broker.

## Run a test

You need Docker running, your prices downloaded, and `.env` filled in. Then, from the top of the repository:

```
make simulate RULE=example
```

Without `make`: `docker compose run --rm --build simulator simulate example`

The first run builds the container, which takes a few minutes and about 1.6 GB of disk. After that, two years
of one share takes about half a minute, and of one crypto pair about three.

`example` is the test rule. For your own, give its file name without `.py`. See
[trading-rules.md](trading-rules.md). The container can read your private folder but not change it. It gets the
database settings from `.env`, and no other key.

For crypto, add `SOURCE=binance`. See [price-sources.md](price-sources.md#download-two-years-of-eth-and-btc).

It tests each share or crypto pair that has stored prices, and each one starts with the whole account. It shows the profit
after fees and the gap, and how often a purchase was refused or missed. If a later run shows the same
fingerprint, everything in it was the same, down to each trade.

Each result is saved. The most recent quarter of the dates is left out, for a final check with `FINAL=yes`.
See [results.md](results.md) for that, and for comparing results.

## When an order fills

1. A minute ends, and the rule sees it.
2. If it asks to buy or sell, the order waits for the next minute.
3. It fills at that minute's last trade, made worse by half the gap, plus fees. See [costs.md](costs.md).

So an order never fills at a price from before its decision. It also never fills at a minute's high or low,
which can be one mistaken trade. If the next minute has no trade, or the main session is over, the order is
missed. Crypto never closes, so its next day carries straight on.

## Size and the safety gate

These are in `account.toml` in your [private folder](backups.md#your-private-folder), in US dollars:

| Setting | What it does |
| --- | --- |
| `starting_cash` | What the account starts with |
| `trade_size` | About how much each purchase is for. It buys as many whole shares as this covers, or crypto in steps of 0.0001 coins |
| `largest_trade` | The gate refuses a purchase above this |
| `daily_loss_limit` | Once the account is down by this much, the gate stops trading for the day |

The gate is a few plain comparisons and uses no AI. A day's loss counts from the end of the session before, with
fees, and with anything held at its last price. When the limit is reached, what's held is sold in the next
minute and nothing more is bought that day. The loss can end up a little over the limit, because the price can
move in that minute. If the limit is reached as the session ends, the shares are held overnight.

## Rules that read ahead

Every rule runs a second time, in a separate process that's only sent one minute at a time. If any answer
differs, the test stops with an error and shows no result. That catches a rule that found a later price, and one
that gives different answers to the same prices.

It can't catch a rule with past prices written into it, or one you adjusted until it did well on these same
dates.

## Which days are used

Only whole main sessions. A day is left out, and listed, if [the data check](data-check.md) found a gap or an
impossible price, or if part of the session isn't stored. The day after one has no previous day's levels.

## Another simulator

The one in use is [NautilusTrader](https://nautilustrader.io), version 1.231.0, a free program under the
LGPL-3.0 licence. To add another, follow `Simulator` in `engine/src/trade_engine/simulator.py` in a new folder
in `adapters`, and set `SIMULATOR` in `adapters/__init__.py`. The rule, trade size, gate and timing are the
engine's own, so they stay the same. Each trade and the final account are worked out on both sides, and a
difference of a cent stops the test.
