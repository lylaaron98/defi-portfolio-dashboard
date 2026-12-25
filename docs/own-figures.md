# Adding your own figures

In the Real account, Portfolio and Trading show only the holdings and simulations you add. The Demo account has
made-up ones, kept apart. See [demo-account.md](demo-account.md).

## Three ways to add them

Press **Add your own** on either page.

- **Type it in.** One holding, simulation or trade at a time. Change opens it again.
- **Upload a file.** Download a template, fill it in with Excel, Numbers or Google Sheets, and save it
  as CSV. The page shows what it read, and any line it can't use, before you save anything.
- **Use AI.** Paste a statement or notes and check what it read. This is optional and needs a key.

A simulation holds its name, what it trades, its starting money and its rule in your own words. The app
can't run one, so its results come from the trades you add. The simulator's own results are apart from these:
see [results.md](results.md). On your computer, Trading has a switch between the two.

A holding can be in any of the currencies in the list, and coins are usually in US dollars. Simulations and
trades are in US dollars only.

## One total

Portfolio adds up every holding, whichever account or currency it's in, in Singapore dollars. The switch beside
its name shows US dollars instead. Its tabs are Overview, Holdings, Risk and History.

- **Exchange rates** are the US Federal Reserve's official ones. They're free and need no account. They come out
  once a week, so the page always says which day they're from, and marks them when they're over two weeks old.
- **Worth checking** lists every holding with no price or no date. It also lists prices over a week old and balances
  over 35 days old. A holding with no price is left out of the total, and the total says so. An old one is still counted.
- **Risk** describes what you hold today. It isn't a forecast. The same name in two accounts is added up, so type a share's
  name the same way in each.
- **History** uses the latest exchange rate for every day, so rate changes don't move its line. Adding, changing or
  removing a holding does.

Nothing about your holdings is sent to get the rates. Prices are the ones you type in, and aren't updated for you
yet. Your wallet's balances on Wallet aren't in the total yet either.

On your own computer, balances from an exchange you've [connected](exchanges.md) are added too. They're read when the
page opens and never kept, so they aren't in History. If one can't be read, the page says it isn't in the total. If you
also typed in the same account, or the same coin with no account, **Worth checking** warns that it may be counted twice.

## Where they're kept

In the browser you typed them into, and nowhere else. They're never sent to the site, even
when you're signed in, and never put in this repository.

- Your phone, your computer and each browser have their own. So do the public site and
  `localhost`, even on the same computer.
- Anyone who can use that browser can see them, whoever is signed in. Signing out leaves them there.
- Clearing the browser's data removes them. Safari can also clear them after a week of use without a
  visit.
- **Settings** has a backup file. Download it to keep a copy or to move everything to another device.

The option fees you add on Options are kept the same way, but aren't in the backup file. Type them in again on
each device.

## Reading with AI

This works only when the app runs on your own computer with `npm run local`. The rule is the same one
that guards real prices, in `web/src/server/real-prices.ts`.

1. Create a key in the [Claude Console](https://platform.claude.com/). It's paid for by use, and separate
   from a Claude subscription.
2. In `.env`, type it after `ANTHROPIC_API_KEY=`. Never type it into the app.
3. Stop the app and start it again.

What you paste is sent to Anthropic. Only that text goes, up to 20,000 letters, and only when you press
Read it. `AI_MODEL` picks another Claude model. To use another company's, add a file beside
`web/src/server/ai/claude.ts` and return it from `index.ts`.

## For whoever changes this

- `web/src/features/money/lib/total.ts` does the sums, from any list of holdings in its `Counted` shape. A new
  source, such as a broker, gives a list like that. Give null for an unknown price, never 0, and an error when the
  source can't be reached, never an empty list.
- `web/src/server/exchange-rates` gets the rates. To use another source, read it into `Rates` in a file beside
  `federal-reserve.ts`.
- `web/src/features/own-figures/lib/fields.ts` lists every box. The form, templates, upload and AI all
  read through it, so a new box appears in each. A changed box can make saved figures unreadable, so
  raise the version in `figures.ts` and read the older one too.
- Figures that can't be read are left alone, and the page says so. Samples never stand in for them.
