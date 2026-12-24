# 8. Check the data and list every gap

Step 2: download past prices

- **Build:** a report on each instrument and day: missing minutes, impossible prices, odd jumps, early closes, and clock changes in the US. Each market has its own hours, and crypto never closes. It should tell a quiet option from a failed download.
- **Done when:**
  - Every missing minute is listed with a reason or marked unexplained.
  - Planted errors in the sample file are all caught.
  - Days with unexplained gaps are flagged, so tests can skip them.
- **Depends on:** 6 and 7.
- **Role:** data-engineer, with qa-engineer.
- **Owner:** compare three days’ highs, lows and closes with an outside chart.
