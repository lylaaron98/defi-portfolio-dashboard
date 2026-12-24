# 15. Results you can compare

Step 3: simulate on past data

- **Build:** save every run with its rule version, data source, dates, simulator, gap and price kind. Show profit after fees, win rate, average gain and loss, largest fall, worst day and number of trades. Keep the most recent quarter of the dates apart as a final check.
- **Done when:**
  - Each total can be traced to its trades, and each trade to the prices it used.
  - Option results show the narrow and wide gap side by side, labelled as estimates.
  - Fewer than 30 trades shows a warning that it’s too few to judge.
  - Each use of the final-check dates is counted and shown.
- **Depends on:** 13 and 14.
- **Role:** quant-engineer, with backend-engineer.
