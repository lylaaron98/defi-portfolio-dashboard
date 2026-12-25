# 17. Crypto prices by the minute

Step 4: add DeFi

- **Already done:** the app's CoinGecko code was removed with the other code it didn't use, so there's nothing left to move.
- **Build:** an adapter for [Binance’s free price archive](https://github.com/binance/binance-public-data), starting with ETH and BTC. It needs no account. Check each file against its checksum, and handle the change in its time format from January 2025.
- **Done when:**
  - It passes the shared tests from issue 5.
  - Two years of ETH and BTC are stored, with any gaps listed.
  - The test rule from issue 11 runs on ETH with no change to the rule.
- **Depends on:** 8 and 13.
- **Role:** data-engineer.

The archive’s [terms](https://github.com/binance/binance-public-data/blob/master/TERMS_AND_CONDITIONS.md) changed on 21 December 2026. They allow personal research, and trading your own money for yourself. They rule out commercial use and passing the prices on. It has past prices only, so live crypto prices need another source.
