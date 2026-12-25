# Official news and phone alerts

The News page shows releases straight from the people who publish them, with a link to each one. New
ones can go to your phone through your own Telegram bot. All of it is free, and there's no AI in it.

| From | What you get | How soon |
| --- | --- | --- |
| [Federal Reserve](https://www.federalreserve.gov/feeds/) | Rate decisions, minutes, speeches | It doesn't say |
| [Bureau of Labor Statistics](https://www.bls.gov/feed/) | Consumer and producer prices, jobs, job openings | It doesn't say |
| [SEC](https://www.sec.gov/os/webmaster-faq) | Filings by companies you choose | "Often" 1 to 3 minutes after it accepts one, and longer when busy |

The page measures the real wait for each. It adds up two things: how long the publisher takes, and how
long until the next check. This is fast for a person, but professional services are faster, so prices
have usually moved by the time an alert arrives.

The page has three tabs. Latest shows what's come out, with a search. Calendar shows what's due by month, in New
York's time or your device's. Sources shows when each publisher was last checked and, on your computer, the wait.

It doesn't cover analyst ratings, rumours or most breaking stories, because those aren't official.

## Set it up

1. In `.env`, fill in what you want:

   | Setting | What it's for |
   | --- | --- |
   | `NEWS_CONTACT` | An email address. The SEC and the Bureau of Labor Statistics ask programs for one, so it's sent to those two with every check. Without it, both stay off |
   | `NEWS_COMPANIES` | Up to 40 share symbols, such as `AAPL,MSFT` |
   | `NEWS_ALERTS` | What to send: `rates`, `speeches`, `inflation`, `jobs`, `filings`. Empty means all but speeches |

2. Bring the tables up to date with `make migrate`. On Windows, use the command in
   [app-prices.md](app-prices.md).
3. In the `web` folder, run `npm run news`. Leave it open. Ctrl and C stops it.
4. Open the News page with `npm run local`. It looks for new items every 15 seconds.

With nothing filled in, you still get the Federal Reserve.

## Alerts on your phone

1. In Telegram, open **@BotFather**, send `/newbot` and follow its questions. It gives you a token.
2. Put the token in `.env` as `TELEGRAM_BOT_TOKEN`. Anyone with it controls the bot, so never paste it
   anywhere else.
3. Open your new bot in Telegram and send it any message.
4. In the `web` folder, run `npm run news:test`. It shows your chat number. Put it in `.env` as
   `TELEGRAM_CHAT_ID`.
5. Run it again. A test message arrives.
6. Restart `npm run news`.

## Good to know

- **It only works while it's running** and the computer is awake. When it starts again, it sends what
  it missed from the last 24 hours, each marked with how late it is.
- **The first look at a source sends nothing.** It only fills the page with the last 45 days.
- **An alert that fails is tried again,** even after a restart. In rare cases one could arrive twice.
- **How often it checks:** every 30 seconds for the Federal Reserve, and every 5 seconds around 14:00 in
  New York. Every 5 minutes for the Bureau of Labor Statistics, and every 10 seconds when a release is
  due. Every 20 seconds or so for each company. Nights and weekends are slower.
- **When something came out** is the publisher's own time. The Bureau of Labor Statistics stamps
  releases before they're public, so its official times, 08:30 or 10:00, are used instead. The SEC gives
  when it accepted a filing, and one that waits overnight counts from 06:00.
- **Your computer's clock** has to be right, because the wait is measured with it.
- **Which filings:** the types that are news, such as results, major agreements and new directors.
  Insiders' trades are left out.
- **Coming up** covers the next 100 days. It uses the Bureau of Labor Statistics' timetable, which it extends once a year, and the
  Federal Reserve's tentative dates to January 2028. Those dates are in
  `adapters/federal_reserve/__init__.py` and need adding to by hand.

## On the live site

The News page there reads the Federal Reserve and the Bureau of Labor Statistics itself, so it works while your
computer is off. It's free, and everyone who can sign in sees the same.

| | Live site | Your computer |
| --- | --- | --- |
| Federal Reserve | Yes | Yes |
| Bureau of Labor Statistics | Once `NEWS_CONTACT` is set on Vercel | Once it's in `.env` |
| Company filings | No, because they show which companies you follow | Yes |
| Phone alerts, and how fast news arrives | No | Yes |

To turn on the Bureau of Labor Statistics, open the project on Vercel, then **Environment Variables**. Add
`NEWS_CONTACT` for Production with an email address you're happy to share with them, then redeploy. The page never
shows it.

It only looks while someone has the page open, at most once a minute for the Federal Reserve and every 5 minutes
for the Bureau of Labor Statistics. If one stops answering, the page says so and keeps its last news for as long as the
server remembers it.

## For whoever changes this

- `web/src/server/site-news` is the live site's reader. It keeps answers in the server's memory and never in the
  database, which would keep it awake. Vercel's free plan runs scheduled jobs once a day only, so it uses none.
- The Federal Reserve's dates are in `site-news/publishers.ts` too, and a test checks they match the engine's.

- Each page that has changed is stored unchanged in `news-originals` in the data folder before it's
  read. `make rebuild` and `make delete-source` only cover prices.
- News is stored in `engine.news_item`, in the main database. What the collector is doing goes in
  `news-status.json` in the data folder every few seconds, and never in the database. A free hosted
  database runs out of hours if it's kept awake, and sign-in needs it too.
- To add a source, follow `NewsSource` in `engine/src/trade_engine/news.py`, give it a folder in
  `adapters` and add it to `NEWS_SOURCES`. For another way to send alerts, follow `AlertChannel`.
