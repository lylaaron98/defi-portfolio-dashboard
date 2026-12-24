# 6. Massive adapter for share prices

Step 2: download past prices

- **Build:** the Massive adapter for minute prices, and a download command for two years of QQQ and SPY. It keeps to the free plan’s [5 requests a minute](https://massive.com/stocks), and carries on where it stopped after an error or restart. Massive marks each bar with the [start of its minute](https://massive.com/docs/rest/options/aggregates/custom-bars), so the adapter also works out when the bar could first be known. Ask for prices not adjusted for splits.
- **Done when:**
  - It passes the shared tests from issue 5.
  - Two years of both are stored, or as far back as the plan allows, with the real dates reported.
  - Stopping it halfway and restarting gives no gaps or duplicates.
  - The key never appears in logs or saved originals.
- **Depends on:** 5.
- **Role:** data-engineer, with security-reviewer.
- **Owner first:** open a free Massive account with the Stocks Basic and Options Basic plans, read and accept its terms, and put the key in `.env`.
