# VWAP and price levels

The engine works out these levels from stored prices, minute by minute. Each one uses only what was
known at that moment, so a test on past prices can't peek ahead.

| Level | What it is | When it's known |
| --- | --- | --- |
| VWAP | The average price paid since the session opened, weighted by how much traded | From the first minute with trades |
| Previous day | The high, low and close of the session before | From the first minute of the day |
| Opening range | The high and low of the first 30 minutes. The length can be changed | Once those minutes are over |

## What counts

- Only the main session counts. For US shares that's 09:30 to 16:00 in New York, or 13:00 on an early
  close. Early and late trading is left out.
- Crypto never closes, so its day runs from midnight to midnight in UTC.
- VWAP uses the source's own average for each minute. If there isn't one, or it's outside the minute's
  high and low, VWAP uses the middle of the minute's high, low and close. An average outside them seems
  to include trades that the high and low leave out. The minute's volume may include those trades too,
  and nothing here can correct that.
- The previous day's close is its last trade before the session ended. The exchange's official close
  can differ by a little.
- A level that isn't known is left empty, never guessed. If the day before has no prices, an older day
  doesn't stand in for it.
- A missing minute can't be seen here, so a day with gaps can give slightly wrong levels.
- Prices aren't adjusted for splits, so the previous day's levels are wrong on the day of one.

## Market hours

`engine/src/trade_engine/market_hours.py` holds the US holidays and early closes for 2024 to 2028, from
the [New York Stock Exchange](https://www.nyse.com/trade/hours-calendars). A year that isn't listed is
refused. Add new years there once the exchange publishes them, and any day it closes at short notice.
Options and shares from other countries aren't covered yet.

## Using them

`levels(prices)` in `engine/src/trade_engine/levels.py` gives the levels after each price. To take prices
one at a time, use `LevelTracker`. Start at least one full session before the first day you need, so
that day has its previous levels.
