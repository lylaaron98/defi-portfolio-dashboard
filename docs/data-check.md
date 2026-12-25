# Checking stored prices

Run this after a download, before using the prices in a test.

| Command | What it checks |
| --- | --- |
| `make check-prices` | Shares, and anything else that isn't an option |
| `make check-options` | Options, held up against their share's price in the same minute |

Both only read prices from the source set in `PRICE_SOURCE`. They show a summary and write two
spreadsheets in `data/reports`, in a folder for each source: one row for each day, and one row for
each gap or problem. The spreadsheets hold real prices, so git ignores them, and
`make delete-source` removes them.

## Missing minutes

Every minute the market was open for is either stored or listed with a reason:

| What it says | What it means | Left out of tests |
| --- | --- | --- |
| missing, no trades | The download finished and nobody traded. Normal for an option, and for a share outside the main session | No |
| missing, not downloaded | No finished download covers this minute. It gives the error if there was one | Yes |
| missing, unexplained | The download finished, but there should be a price. Shares like QQQ and SPY trade in every minute of the main session, and crypto pairs in every minute of the day. Pools can go quiet, so theirs never count here | Yes |

If a source gives no prices at all for any option on a share on one day, that day is unexplained too.
One quiet option is normal, but all of them at once isn't.

## Prices

| What it says | What it means | Left out of tests |
| --- | --- | --- |
| impossible price | A price of 0, a price with nothing traded, one minute over 10% away from the minutes on both sides, a call above its share's price or a put above its strike | Yes |
| price while the market is closed | It's outside all trading hours, so the source's clock may be wrong | Yes |
| worth a look | A share moved over 1% in a minute or 10% between days, or an option moved in a way its share doesn't explain. Real markets do this too. It also covers a single price in the minute trading ended, which may be a trade that was reported late | No |
| average outside its high and low | The source's average for that minute is over 0.1% outside. VWAP uses the middle of the minute's high, low and close instead. See [VWAP and price levels](price-levels.md) | No |

A price that can't even be read, such as a high below its low, is refused when it's downloaded. It
then shows as not downloaded, with the reason.

## Market hours

The hours are in `engine/src/trade_engine/market_hours.py`. Early closes and US clock changes are noted
on their day. If the market closes at short notice, the whole day shows as unexplained until that date
is added there.

## Compare with another chart

`make check-prices` ends with the high, low and close of the last three good days. Hold them up against
a daily chart elsewhere, set to regular hours. The close is the last minute's, so an official close can
differ by a few cents.

## In the app

With `npm run local`, the Price data page shows the same check for each instrument's latest 30 days: which
days are complete, every gap, and every odd price. It also counts everything stored, month by month.
Options are only counted there, because checking thousands of contracts takes too long for a page.

- A share going quiet outside its main session is normal, so it isn't listed as a gap.
- The first look takes a few seconds. The answer is kept for 10 minutes, or until a download starts,
  finishes or is deleted.
- It says what's wrong with a minute, but never sends its price.

The public site shows made-up figures there instead.

## In code

`check_instrument` in `engine/src/trade_engine/data_check.py` gives a `DayReport` for each day. A test
should leave out any day whose `skip` is true.
`stored_content.py` turns those into what the app shows.
