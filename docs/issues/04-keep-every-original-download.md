# 4. Keep every original download

Step 1: set up the engine

- **Build:** a store that saves each provider response unchanged before it’s read, in a separate area for each source. Add one command to rebuild the price table from it, and one to delete everything from a single source.
- **Done when:**
  - Rebuilding gives exactly the same prices.
  - Deleting one source removes its originals and prices and leaves the others alone.
  - The delete command shows what will go and asks before it does anything.
- **Depends on:** 3.
- **Role:** data-engineer.
