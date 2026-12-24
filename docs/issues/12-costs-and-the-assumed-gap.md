# 12. Costs and the assumed gap

Step 3: simulate on past data

- **Build:** fees and account settings, read from the private folder, and the assumed gap between bid and ask for shares and options. The repository holds only made-up example figures. Every option test runs twice, with a narrow and a wide gap. Where a real quote exists, it’s used instead.
- **Done when:**
  - Buying always costs at least as much as the last trade price, and selling never earns more.
  - An option with no trade in that minute can’t be bought or sold, and the attempt is recorded.
  - Each filled trade shows its price, gap and fee separately.
- **Depends on:** 3 and 9.
- **Role:** quant-engineer.
- **Owner first:** fill in the settings file in the private folder, following the made-up example. No account numbers.
