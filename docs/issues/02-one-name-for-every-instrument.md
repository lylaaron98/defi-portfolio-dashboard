# 2. One name for every instrument

Step 1: set up the engine

It covers DeFi from the start, because names are slow to change later.

- **Build:** an `Instrument` model for shares, options, crypto pairs, tokens and pools. An option is always its underlying, expiry, strike and type. A token or pool is always its blockchain and contract address, because many tokens share a symbol. Add translation to and from Massive’s code, such as `O:SPY280121C00750000`.
- **Done when:**
  - Translating a code there and back gives the same code, tested on many generated contracts.
  - Two providers’ codes for one contract give the same instrument, and two tokens with the same symbol don’t.
  - Bad codes are refused with a clear message.
  - The owner has merged the pull request.
- **Depends on:** 1.
- **Role:** data-engineer.
