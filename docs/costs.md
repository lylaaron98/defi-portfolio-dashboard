# Fees and the gap

Every made-up trade pays the broker's fees and half the gap between bid and ask. Without them, a trading
rule can look profitable when it isn't.

## Your settings

Copy `account.toml` and `costs.toml` from `engine/private-example` into your
[private folder](backups.md#your-private-folder), and put your own figures there. Never add an account
number. The ones in the repository are made up and match no broker.

Then run `make check-costs`. It names any mistake in the files, and shows the gap and each fee on example
trades, so you can compare them with your broker's own order screen. Without `make`, run this in the `engine`
folder: `uv run --locked --env-file ../.env python -m trade_engine check-costs`

Everything is in US dollars, and percentages are written as `8` for 8%.

`account.toml` also has the trade size and the safety limits, which [simulator.md](simulator.md) explains.

| In a fee | What it means |
| --- | --- |
| `per` and `rate` | `rate` is charged for each `"share"` or `"contract"`, for each `"order"`, or for each `"dollar"` of the trade's value |
| `side` | `"buy"` or `"sell"`. Leave it out for both |
| `minimum`, `maximum` | The least and most for one order |
| `maximum_percent` | The most, as a percentage of the trade's value. If a small trade meets both this and the minimum, the minimum is charged |
| `price_from`, `price_below` | Charges it only at prices from the first up to, but not including, the second. For commissions that depend on an option's price |
| `taxed` | `true` if sales tax is added to it, at `tax_percent` |

## The gap

Stored prices are trades, not quotes, so the gap around them is an assumption. `amount` and `percent` give
the whole distance from bid to ask, and the larger one counts. You pay half when you buy and half when you
sell. Shares have one gap, and so does crypto. Options have a narrow and a wide one, and every option test runs twice.

- Buying never costs less than the last trade, and selling never earns more. Part of a cent goes against you.
- A real bid and ask from the same minute is used instead of the assumed gap. If it's better than the last
  trade, the last trade's price is used, so a test never gains from the difference.
- An option with no trade in the minute can't be bought or sold, and the attempt is kept with its reason.

## Crypto

`[gap.crypto]` and `[[crypto_fee]]` are for crypto pairs. Leave out both if you don't test crypto. With only
one of them, the file is refused. A crypto fee is usually a percentage, so use `per = "dollar"`: a `rate` of
0.001 is 0.1%. Prices in USDT are counted as US dollars.

## Swaps and pools

These have their own file, `network.toml`, with a low and a high network fee. See [pool-tests.md](pool-tests.md).

## What it leaves out

- Today's fees are used for every past date, so a result shows what the rule would cost now.
- Commissions that fall as you trade more in a month aren't worked out. Put in the rate for your usual level.
- An order fills in one go at one price, however large it is.
- Fees for holding, borrowing, changing currency and exercising an option aren't included.

## The cost check on the Options page

Pick a call or put on **Options** to see what buying and selling it straight away would lose, and how far
the share has to move to earn that back. The **Cost** column shows the same loss as a percentage of the price
paid, so you can compare contracts. **Check any option** does it for prices you type in.

- It doesn't read `costs.toml`, so the live site never needs that file. Press **Add your broker's fees** and type
  them in. They stay in that browser. See [own-figures.md](own-figures.md).
- It uses the real bid and ask, never an assumed gap. On the sample page, both are made up.
- The same fee is charged to buy and to sell. Small charges for selling only, and commissions that change
  with the option's price, aren't counted.
- Getting even before the last day is an estimate. It keeps the gap and expected movement as they are, takes
  interest as 4% a year and ignores dividends. On the last day, it's taken as sold for what it would pay.

The sums are in `web/src/features/options/lib/cost.ts`.

## Using it

`trade_books(costs, instruments)` in `engine/src/trade_engine/fills.py` gives one `TradeBook` for shares, or a
narrow and a wide one if there's any option. `fill` takes an order and the minute to fill it in, which can't
have begun before the decision. With `cash`, an order that costs more is missed. It gives a `Fill` or a `Missed`, and keeps both in `attempts`.

A `Fill` has `price`, `gap_cost` and `fee`, which match the columns of `engine.run_trade`. The gap is already
in the price, and the fee isn't. Missed attempts are saved too, in
`engine.run_note`. See [results.md](results.md).

## The Strategies tab on the Options page

`web/src/features/options/lib/strategies.ts` works out trades that combine options, and sometimes the shares.

- Every part is bought at the ask or sold at the bid, so the gap is already counted.
- The most it could make or lose and the break-even prices are exact, for the last day. They include the fees to
  open it, once you've added your fees.
- The chance of a profit is an estimate. It takes the expected movement from the option nearest the share price
  and assumes it stays the same.
- Fees count as one order for all the options. Some brokers charge the least fee for each part, so check yours.
  Fees on the shares aren't counted.
- Being made to buy or sell shares early, dividends and the money a broker holds aren't counted.
