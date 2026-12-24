# 11. Trading rules in plain Python

Step 3: simulate on past data

- **Build:** a small interface for a rule. It gets the prices and levels known so far, and answers with what it wants to do. It never names a data source or simulator. Write one simple rule for testing: buy when the price closes above VWAP, sell when it closes below or near the end of the session. Only that test rule goes in the repository. Real rules load from the private folder.
- **Done when:**
  - A check fails the build if a rule uses anything from a provider or simulator.
  - The rule has a version that changes when the rule does.
  - The same prices always give the same decisions.
  - A rule in the private folder runs without being copied into the repository.
- **Depends on:** 9 and 10.
- **Role:** quant-engineer.

The test rule is there to prove the machinery. It isn’t a suggestion to trade.
