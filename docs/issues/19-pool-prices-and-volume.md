# 19. Pool prices and volume

Step 4: add DeFi

- **Build:** an adapter for [AWS’s public blockchain data](https://registry.opendata.aws/aws-public-blockchain/): price and volume for a few large pools, such as ETH and USDC on Uniswap. It’s a daily copy of Ethereum’s own records, free and with no account.
- **Done when:**
  - It passes the shared tests, with pools as instruments.
  - The history available is stored for each chosen pool, and its real length is reported.
  - Each pool’s fee and type are stored with it.
  - The app credits the source where the data is shown.
- **Depends on:** 5 and 8.
- **Role:** data-engineer.

The first plan was GeckoTerminal. Its [terms](https://www.coingecko.com/en/api_terms) discourage keeping its data and ask for copies to be refreshed daily, which doesn’t suit a history that has to last. It also gives about six months, so it needed saving every week. Ethereum’s records are permanent, so nothing is lost between downloads.
