# Swaps and pool positions

Two simulations use real pool records: what a swap would have cost, and what money put in a pool would have
made compared with just holding it. Nothing connects to a wallet, and nothing is sent.

**Every figure is an estimate.** The swap or the money was never there, and other people might have traded
differently if it had been.

## Run them

First follow [Download pool prices](price-sources.md#download-pool-prices). Then:

| Command | What it does |
| --- | --- |
| `make simulate-position` | Puts 1,000 dollars in each simple pool on the first stored day, and takes it out on the last |
| `make simulate-position POOL=ETH/USDC DOLLARS=5000 FROM=2026-12-01 TO=2026-12-24` | The same for one pool, amount and set of days, in UTC |
| `make simulate-swap` | Buys ETH with 100, 1,000, 10,000 and 100,000 dollars, after the latest stored trade |
| `make simulate-swap POOL=ETH/USDC DOLLARS=2500 AT=2026-12-20 SELL=yes` | Sells ETH worth 2,500 dollars, after the first minute with a trade that day |

Without `make`, run this in the `engine` folder, and use `simulate-swap` the same way:
`uv run --locked --env-file ../.env python -m trade_engine simulate-position --pool ETH/USDC --dollars 5000`

Results aren't saved. The same dates, amount and settings always give the same figures.

## Which pools

Only simple ones, which spread their money across every price: ETH with USDC and ETH with USDT, on Uniswap v2.
Each charges 0.3%. The four Uniswap v3 pools concentrate their money around the current price, so they're
refused for now. The issue leaves those for later.

## Network fees

Ethereum charges for each step, by how much work it is and how busy it is. That changes by the minute, so every
result shows a low and a high fee side by side. Set both in `network.toml` in your
[private folder](backups.md#your-private-folder), after copying it from `engine/private-example`. The figures
there are made up. A block explorer shows today's, in gwei.

| Step | Work, in gas |
| --- | --- |
| Let the exchange take a token | 56,000 |
| Swap | 135,000 |
| Put money in | 200,000 |
| Take money out | 220,000 |

These are a little above the middle of a sample from 24 December 2026. The sample had few people adding or
removing money, so those two are rougher.

## What a position shows

| Figure | What it is |
| --- | --- |
| Fees earned | Its share of the pool's fees, at the last price |
| Impermanent loss | What it loses to holding because the pool sells whichever token rises. It's a loss even if the price falls |
| Network costs | Four steps: two to put the money in, and two to take it out |
| Difference from holding | The three together. Above zero, the pool did better than holding both tokens |

- The money goes in as half ETH and half dollars. Buying either one first isn't included.
- Fees stay in the pool and earn more. They're worked out from each trade's own record.
- Since 27 December 2025, Uniswap keeps a sixth of the fees in these pools. Earlier days count the whole fee.
- The position takes its share from the others, so a large one earns less for each dollar. Over 1% of the pool,
  the result says to trust it less.
- If a day in the middle isn't downloaded, there's no result, because its fees would be missing.

## What a swap shows

| Figure | What it is |
| --- | --- |
| Pool fee | 0.3% of what's paid |
| Worse price for its size | What's lost because the swap moves the price. It grows quickly for bigger ones |
| Network costs | The swap, and letting the exchange take the dollars first when buying |

Someone who sees a large swap coming can trade ahead of it and make its price worse. That isn't included.

## What both leave out

USDC and USDT count as exactly one dollar. Taxes, failed transactions and a fault in the exchange's own
program aren't included.

## For whoever changes this

`pool_simulator.py` in `engine/src/trade_engine` does the sums and `pool_report.py` writes them.
`engine.pool_minute` has what each simple pool held after each minute with trades, and how much that minute's
fees added to everyone's part. A source fills it through `read_pools`.
