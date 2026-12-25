# 18. Your DeFi holdings, read only

Step 4: add DeFi

- **Already done:** Connect Wallet, its code and its packages were removed early. `web/src/test/no-wallet-code.test.ts` fails if any of them comes back. The Wallet page shows sample figures until the rest of this issue is built.
- **Build:** a box on the Wallet page for a public wallet address. Read balances of ETH and chosen tokens through one adapter for a blockchain data service. Show real balances on the wallet page, with sample figures only in a clearly marked demo.
- **Done when:**
  - The test for wallet code still passes, unchanged.
  - Balances for an address match a public block explorer.
  - A token with no known price shows “no price”, not zero.
  - Addresses are kept only in the private folder and the local database.
- **Depends on:** 1.
- **Role:** frontend-engineer, with security-reviewer.
- **Owner first:** choose the addresses, and open a free account with a data service such as [Alchemy](https://www.alchemy.com/pricing) if the public one is too slow. Never enter a private key or recovery phrase.
