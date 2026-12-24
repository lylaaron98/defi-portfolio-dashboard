# 16. Prove it’s right and swappable

Step 3: simulate on past data

- **Build:** a page of hand checks and a swap test.
- **Done when:**
  - Three share trades and three option trades, worked out by hand from the stored prices, match the simulator to the cent.
  - The same rule runs on the sample source by changing one setting, with no change to the rule or simulator.
  - Once both pass, the full two years of option prices starts downloading in the background, about three days for each of the two.
- **Depends on:** 15.
- **Role:** qa-engineer.
- **Owner:** check one of the six trades yourself before merging.
