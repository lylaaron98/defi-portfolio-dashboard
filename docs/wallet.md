# Your own wallet

The Wallet page can show what a public address really holds on Ethereum. It only looks: nothing here can
connect to a wallet, sign or move anything.

This works when you run the app on your own computer with `npm run local`. The public site only shows
made-up balances, in the Demo account, and never takes an address, because anything typed there would leave your computer.

## Set it up

1. Choose a private folder and set `PRIVATE_DIR` in `.env`. The steps are in [backups.md](backups.md).
2. In the `web` folder, run `npm run local`, and open <http://localhost:3000/dashboard/wallet>.
3. Paste the public address, and give it a name if you like. Copy it from your wallet rather than typing it,
   because a wrong letter is someone else's address.

**Never enter a private key or recovery phrase.** The app refuses anything that looks like one, and doesn't
send or save it. If you ever paste one anywhere by mistake, move what's in that wallet to a new one.

You can add up to 10 addresses. To compare one with a public explorer, press **Check on Etherscan** beside it.

## What it shows

- **ETH and ten well-known tokens:** USDC, USDT, DAI, WETH, stETH, wstETH, WBTC, LINK, UNI and AAVE.
  Anything else isn't shown until you add it. Wallets are often sent fake tokens, so the page doesn't list
  whatever is there.
- **Every balance is from one moment.** The page says which block it's from. Press **Refresh** to look again.
- **Prices in US dollars** come from [Chainlink's contracts](https://docs.chain.link/data-feeds) on Ethereum.
  They're updated when the price has moved by a set amount, often 0.5% to 2%, or once a day at the latest.
  So a value can be a little behind the market.
- **No price** means that nobody gives one that can be trusted: there's no contract for that token, or its
  price is more than 26 hours old. It's left out of the total, and the page says so.

Coins on other networks, in lending or in pools aren't shown. Bitcoin isn't either, unless
it's WBTC. For an exchange, see [exchanges.md](exchanges.md).

## Look for another token

Add this to `wallets.toml` in your private folder, with the contract address from the token's own website:

```toml
[[token]]
name = "SAMPLE"
address = "0x2222222222222222222222222222222222222222"
```

It shows its balance, with no price.

## Where the address goes

- It's kept in `wallets.toml` in your private folder, and `make backup` includes that folder. The page
  writes the file again when you add or remove an address, so notes you type in it are lost.
- It's sent to [PublicNode](https://www.publicnode.com), a free service that needs no account, each time
  the page looks. PublicNode sees it together with your internet address. Its
  [privacy page](https://www.publicnode.com/privacy) says neither is kept for more than 24 hours. Using it
  means agreeing to its [terms](https://www.publicnode.com/terms).
- Etherscan only sees it if you press its link.
- Balances are never stored, and no trading rule uses them.

## For whoever changes this

- `WalletSource` in `engine/src/trade_engine/wallets.py` is the one interface. To use another service, give
  it a folder in `adapters` and name it in `WALLETS`. If it needs a key, that goes in `.env`.
- Responses aren't kept with the original downloads, because they'd hold the address.
- Everything is one `eth_call`, which runs on the node without a transaction. An error never repeats an
  address, and neither does a log.
- Each price contract has to describe itself as the pair it's used for, or its price isn't used.
- `/wallets` in `server.py` is the only address there that can change anything. It refuses a request that
  comes from a web page, and `/api/wallets` in the app refuses one from another site.
