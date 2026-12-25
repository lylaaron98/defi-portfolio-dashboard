# Your balances at exchanges

The Wallet page can show what you really hold at an exchange, and Portfolio adds it to your one total. It only looks:
nothing here can trade, send or withdraw.

This works when you run the app on your own computer with `npm run local`. The public site never has your key
and never shows these balances.

## Add the Crypto.com app

This is for the main Crypto.com app. The separate Crypto.com Exchange is a different account with different
keys, and isn't supported yet.

1. In the app on your phone, open **More**, then **Agent Key**. Read its terms before you continue.
2. **Switch off every permission except seeing your balance.** All of them start switched on, including
   trading. The app also asks for a weekly trading budget. Choose the lowest, though a key with trading
   off can't use it.
3. Choose when the key expires. It's 30 days unless you change it, and a key that isn't used for 30 days
   stops as well.
4. Copy both parts into `.env` on your computer, as `CRYPTO_COM_APP_KEY` and `CRYPTO_COM_APP_SECRET`. The
   second is only shown once. Never put either in a chat, an email or this repository.
5. In the `web` folder, run `npm run local`, and open <http://localhost:3000/dashboard/wallet>.
   Switch to **Real** at the top.

Each step comes from Crypto.com's own [getting started](https://help.crypto.com/en/articles/13843782-getting-started)
and [key management](https://help.crypto.com/en/articles/13843786-api-key-management) pages. When the key
expires, make a new one in the same place and replace both lines.

## What it shows

- **Coins** with an amount, and a price in US dollars from Crypto.com. A coin it gives no price for says so,
  and is left out of the total.
- **Cash** in its own currency.
- **By product** is Crypto.com's own figure for each part of the app, such as staking. The coins listed may
  leave out what's locked away there, so these figures aren't added to the total.

A failure is shown as one, never as an empty account.

## In your one total

Portfolio adds up the coins and the cash, with everything you typed in. **By product** isn't added, because it repeats
some of the same money, so coins locked away to earn may be missing. Type those in as Vaults to count them.

Cash in a currency with no exchange rate here is listed as having no price, and left out.

## If the key is refused

Before anything else, the engine asks Crypto.com what the key can do. It isn't used if it can trade, or if the
answer isn't clear.

Crypto.com doesn't publish what that answer looks like, and this has only been tried with made-up ones. So a
good key may be refused the first time. The message lists only the names of the permissions, or of the parts of
the answer, so it's safe to share when asking for a fix.

## Where things go

- The key stays in `.env`. Only the engine reads it, and it's sent only to Crypto.com. No message or log
  repeats it.
- Balances are never stored, and no trading rule uses them.
- They aren't kept with the original downloads either, because those go in backups.

## For whoever changes this

- `ExchangeSource` in `engine/src/trade_engine/exchanges.py` is the one interface. To add an exchange, give it a
  folder in `adapters` and name it in `EXCHANGES`.
- Every source has to check what its key allows before it asks for anything else, and refuse one that can trade
  or move money. If an exchange has no way to tell, ask the owner first.
- Only ever ask for addresses that read. Never add one that changes something, even if the key allows it.
- The Crypto.com addresses and field names come from
  [its own example](https://github.com/crypto-com/crypto-agent-trading), because it publishes no reference.
