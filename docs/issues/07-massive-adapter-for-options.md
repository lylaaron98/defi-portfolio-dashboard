# 7. Massive adapter for options

Step 2: download past prices

- **Build:** list expired contracts, which Massive returns only when [asked for expired ones](https://massive.com/knowledge-base/article/why-does-the-options-contracts-endpoint-return-nothing-for-a-past-expiration-date). For each trading day in the last full month, take the contracts expiring that day: the 20 strikes nearest the opening price, calls and puts. Download each contract’s last five sessions. Do QQQ first, then SPY.
- **Done when:**
  - Before starting, it shows how many requests it needs and how long that will take. Expect about three hours for each of the two.
  - One month is stored for both.
  - A minute with no trades stays empty and is never filled with an older price.
  - The strikes and how many days to fetch are settings, so the full two years is the same command.
- **Depends on:** 6.
- **Role:** data-engineer.
