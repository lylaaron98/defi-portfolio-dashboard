# 14. Single calls and puts

Step 3: simulate on past data

- **Build:** let a rule on QQQ or SPY buy one call or put, picked by expiry and distance from the price at that moment. Close it before the session ends unless the rule says to hold. If it’s held to expiry, settle it from the closing share price.
- **Done when:**
  - The test rule runs over the downloaded month, with both gaps.
  - A contract can be picked only if it existed at that moment.
  - Winning, losing and worthless expiries each match an example worked out by hand.
  - A position with no later trades is flagged, not valued at an old price.
- **Depends on:** 7 and 13.
- **Role:** quant-engineer.
