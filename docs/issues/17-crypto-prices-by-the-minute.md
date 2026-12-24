# 17. Crypto prices by the minute

Step 4: add DeFi

- **Build:** an adapter for [Binance’s free price archive](https://github.com/binance/binance-public-data), starting with ETH and BTC. It needs no account. Check each file against its checksum, and handle the change in its time format from January 2025. Move the app’s CoinGecko code behind the same kind of plug-in, for prices on screen.
- **Done when:**
  - It passes the shared tests from issue 5.
  - Two years of ETH and BTC are stored, with any gaps listed.
  - The test rule from issue 11 runs on ETH with no change to the rule.
- **Depends on:** 8 and 13.
- **Role:** data-engineer.

The archive’s [terms](https://github.com/binance/binance-public-data/blob/master/TERMS_AND_CONDITIONS.md) allow personal backtesting only. They rule out live trading and commercial use, so live crypto prices need another source.
