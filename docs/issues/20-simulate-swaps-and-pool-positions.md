# 20. Simulate swaps and pool positions

Step 4: add DeFi

- **Build:** two simulations. A swap pays the pool’s fee, a network fee, and a worse price for a bigger trade. A pool position earns a share of fees and is compared with simply holding both tokens. Start with simple pools that spread money across all prices.
- **Done when:**
  - Impermanent loss matches [Uniswap’s own examples](https://developers.uniswap.org/docs/protocols/v2/concepts/understanding-returns), such as 5.7% when one price doubles.
  - Every result shows fees earned, impermanent loss, network costs, and the difference from holding.
  - Every run is repeated with low and high network fees.
  - Pool results are labelled as estimates.
- **Depends on:** 12, 15, 17 and 19.
- **Role:** quant-engineer.

Pools where you choose a price range come later. [Demeter](https://github.com/zelos-alpha/demeter), a free tool under the MIT licence, is the one to try for those.
