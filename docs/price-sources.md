# Price sources

A price source is anywhere the engine gets past prices from. They all follow the same interface, so
you can swap one for another by changing `PRICE_SOURCE` in `.env`. `make engine` shows which one is
in use.

| Name | What it is |
| --- | --- |
| `sample` | Made-up prices for SPY and eight of its options, 5 to 7 January 2026. No account or connection needed |
| `aws_blockchain` | Real prices and trading in six large Uniswap pools on Ethereum. No account needed |
| `binance` | Real crypto prices by the minute, for ETH and BTC in USDT. No account needed |
| `massive` | Real US share prices and options by the minute, for QQQ and SPY. Needs your own free account and key |

The sample prices are set near 100, so they're easy to tell from real ones. Every stored price also
says which source it came from.

Changing the setting only affects new downloads. Prices already stored stay, and `make rebuild`
covers every source.

## Download two years of QQQ and SPY

This uses Massive's free Stocks Basic plan. Its prices are for your own use only, so they can't be
shared or shown on a public page.

1. In `.env`, set `PRICE_SOURCE=massive` and type your key after `MASSIVE_API_KEY=`.
2. Run `make engine`. It says whether prices are saved in the local or the hosted database. The
   hosted one is used when `HOSTED_DATABASE_URL` in `.env` has a value.
3. For the local database, run `make up`. For either one, run `make migrate`.
4. Run `make download` and leave it open. It takes about 10 minutes, because the free plan allows 5
   requests a minute. It ends by showing how many prices are stored and the real first and last
   dates.

If it stops, or you press Ctrl+C, run `make download` again and it carries on. The same command later
adds only the days since. The free plan has a day's prices from 20:15 in New York.

Prices cover all trading hours, not just the main session, and a minute with no trades is left out.
They aren't adjusted for splits. To list any gaps or odd prices, run `make check-prices`. See
[Checking stored prices](data-check.md).

If you change databases, use `make rebuild` to fill the new one from your original downloads. The
next `make download` there asks for everything again, because each database keeps its own record of
what's finished. That adds no repeats.

## Download option prices

This also needs Massive's free Options Basic plan, on the same account. Download the share prices
first, because each day's opening price decides which options to take.

1. Fill in the `POSTGRES_` settings in `.env`, even if your share prices are hosted. Options are always
   saved in the local database.
2. Run `make up`, then `make migrate`.
3. Run `make download-options`. It starts by showing how many requests it needs and how long that will
   take. For one month, expect about five hours for each share, and more after big moves. Keep the
   computer awake.

If it stops, run it again and it carries on. By default, it takes the options that expired on each
trading day of the last full month. It goes through their last five trading days. On each one, it adds
the 20 strikes nearest that day's opening price, calls and puts, and downloads them from that day until
they expire. You can change that in `.env`:

| Setting | What it changes | Usual value |
| --- | --- | --- |
| `OPTION_STRIKES` | Strikes to add each day | 20 |
| `OPTION_SESSIONS` | Trading days up to each expiry | 5 |
| `OPTION_MONTHS` | Full months to go back | 1 |

`OPTION_MONTHS=24` covers everything the free plan has. That takes days to download and much more
space.

A minute with no trades stays empty. A contract's prices start on the first day that picked its strike.
Downloading its earlier days too would show which way the share went before it happened.

## Download two years of ETH and BTC

These come from [Binance's public archive](https://github.com/binance/binance-public-data). It's free and
needs no account. Downloading from it counts as agreeing to its
[terms](https://github.com/binance/binance-public-data/blob/master/TERMS_AND_CONDITIONS.md), so read those
first. As of 21 December 2026 they allow personal research, and trading your own money for yourself. They
don't allow selling the prices, passing them on, or trading for anyone else.

1. Fill in the `POSTGRES_` settings in `.env`, even if your share prices are hosted. Crypto is always saved
   in the local database, because two years of the two pairs takes about 400 MB.
2. Run `make up`, then `make migrate`.
3. Run `make download SOURCE=binance`. `PRICE_SOURCE` in `.env` stays as it is, so the app still shows
   your share prices. If it stops, run it again and it carries on.
4. Run `make check-prices SOURCE=binance` to list any gaps.
5. Run `make simulate RULE=example SOURCE=binance` to try the test rule on them.

Without `make`, run `uv run --locked --env-file ../.env python -m trade_engine download --source binance` in
the `engine` folder, and the same with `check-prices`.

Good to know:

- Finished months come as one file and the latest days as one file each. Each is checked against the
  archive's own checksum before it's used, and one that doesn't match is never kept.
- A day's prices come out during the next day, so the download waits until 12:00 UTC for them.
- Prices are in USDT, a coin meant to be worth one US dollar. The engine counts it as exactly that.
- Crypto never closes. Its day runs from midnight to midnight in UTC, so VWAP and the previous day's levels
  start again then.
- A minute with no trades is left out, and shows as unexplained in the check. For these two pairs it nearly
  always means that the exchange had stopped.
- To add a pair, add its coin to `_PAIRS` in `engine/src/trade_engine/adapters/binance`. Prices are rounded to a
  cent when a rule is tested, so a coin worth less than a few dollars would need finer steps first.

## Download pool prices

These come from [AWS's public blockchain data](https://registry.opendata.aws/aws-public-blockchain/), a daily
copy of Ethereum's own records. It's free, needs no account, and nobody can be charged for downloading.
Its [licence](https://github.com/aws-samples/digital-assets-examples/blob/main/LICENSE) lets anyone keep and
use the records, with no terms to accept. AWS calls the data experimental, so each day is checked before use.

| Pool | Where | Fee |
| --- | --- | --- |
| ETH and USDC | Uniswap v3 | 0.05% |
| ETH and USDC | Uniswap v3 | 0.3% |
| ETH and USDT | Uniswap v3 | 0.05% |
| WBTC and USDC | Uniswap v3 | 0.3% |
| ETH and USDC | Uniswap v2 | 0.3% |
| ETH and USDT | Uniswap v2 | 0.3% |

The v3 pools concentrate their money around the current price. The v2 ones spread it across every price, and
[swaps and positions](pool-tests.md) in those can be simulated.

1. Fill in the `POSTGRES_` settings in `.env`, even if your share prices are hosted. Pool prices are always
   saved in the local database.
2. Run `make up`, then `make migrate`.
3. Run `make download SOURCE=aws_blockchain`. It says how much it has to fetch before it starts. If it stops,
   run it again and it carries on.
4. Run `make check-prices SOURCE=aws_blockchain` to list any gaps.

The first download takes the last 30 days. To go further back, put a number of days after `POOL_DAYS=` in
`.env` and run it again. The records start on 5 May 2021.

| Days | To download | Time at 100 Mbps, at least | Space used |
| --- | --- | --- | --- |
| 30 | 7 GB | 10 minutes | 50 MB |
| 180 | 43 GB | 1 hour | 300 MB |
| 730 | 175 GB | 4 hours | 1.2 GB |

These are estimates from three days in December 2026. Each day is about 240 MB, because the records of all of
Ethereum come in one file and only the pools' trades are kept.

Good to know:

- There's no need to run it every week. Ethereum's records are permanent, so the next download fills in
  every day since the last one, however long the computer was off. If more days than `POOL_DAYS` have passed,
  raise it first.
- A day's records come out early the next morning, so the download waits until 06:00 UTC for them.
- A price is the pool's own after each trade, without its fee. It's in USDC or USDT for one coin, and the
  engine counts both as one US dollar.
- The last trades of a minute can take a few seconds to reach everyone, so a price counts as known 12 seconds
  after its minute ends.
- A minute with no trades is left out. That's normal for a pool, and the check says so.
- To add a Uniswap pool, add it to `_POOLS` in `engine/src/trade_engine/adapters/aws_blockchain`. Check its
  tokens and fee against the record Uniswap left when it was made.

## Add a source

1. Make a folder in `engine/src/trade_engine/adapters` with a class that follows `PriceSource`.
2. Add the class to `SOURCES` in `adapters/__init__.py`.
3. Add an entry to `CASES` in `engine/tests/adapters/source_cases.py`. The shared tests then run on
   it, and they fail if a source has no entry. Tests never contact a provider, so use made-up
   responses marked `SYNTHETIC`.
4. If it has options, give their lists through `list_options` and read them with `read_options`. The
   lists are stored with the prices, and `read` gives no prices for them.
5. Give `Original.request` what was asked for, without the key.
6. If it has pools, give their tokens and fee through `describe_pools`, and what a simple one held in each minute
   through `read_pools`. If it wants a credit, or
   deserves one, put it in `credit`, and the app shows it.
