# 19. Pool prices and volume

Step 4: add DeFi

- **Build:** an adapter for [GeckoTerminal’s free pool data](https://docs.coingecko.com/docs/keyless-public-api): price and volume for a few large pools, such as ETH and USDC on Uniswap. Keep to about 5 requests a minute. Save new data every week, because the history offered is short.
- **Done when:**
  - It passes the shared tests, with pools as instruments.
  - The history available is stored for each chosen pool, and its real length is reported.
  - Each pool’s fee and type are stored with it.
  - The app credits the source where the data is shown.
- **Depends on:** 5 and 8.
- **Role:** data-engineer.
