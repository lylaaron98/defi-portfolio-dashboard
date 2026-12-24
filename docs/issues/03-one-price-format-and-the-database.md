# 3. One price format and the database

Step 1: set up the engine

- **Build:** the database tables, with migrations, for instruments, prices, download history and simulation results. Keep them in their own area of the database, so the app’s wallet tables aren’t touched. Each price has:
  - when its minute started, and when it could first be known, both in UTC
  - its source, and its kind: trade, real quote, indicative quote or calculated
  - open, high, low, close, volume, average price and number of trades
  - bid, ask and their sizes, empty for now
- **Done when:**
  - Migrations run forwards and backwards on an empty database.
  - Saving the same price twice leaves one row.
  - Prices for one minute from two sources sit side by side.
  - A price without a time zone or a source is refused.
- **Depends on:** 2.
- **Role:** data-engineer, with backend-engineer reviewing.
