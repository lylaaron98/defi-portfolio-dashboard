# News and phone alerts

The News page is one feed that fills by itself all day: what 43 news outlets, writers, officials and politicians post, and official releases straight from
the people who publish them. You can add headlines from news sites and people to follow. Each one has a link. New official ones can go to your phone through your own Telegram bot. All of it is free, and there's no AI in it.

| From | What you get | How soon |
| --- | --- | --- |
| [Federal Reserve](https://www.federalreserve.gov/feeds/) | Rate decisions, minutes, speeches | It doesn't say |
| [Bureau of Labor Statistics](https://www.bls.gov/feed/) | Consumer and producer prices, jobs, job openings | It doesn't say |
| [European Central Bank](https://www.ecb.europa.eu/rss) | Press releases, speeches, interviews. No alerts | It doesn't say |
| [White House](https://www.whitehouse.gov/presidential-actions/) | Orders, and statements such as trade agreements, with a title and a link. No alerts | It doesn't say |
| [SEC](https://www.sec.gov/os/webmaster-faq) | Filings by companies you choose | "Often" 1 to 3 minutes after it accepts one, and longer when busy |

The page measures the real wait for each. It adds up two things: how long the publisher takes, and how
long until the next check. This is fast for a person, but professional services are faster, so prices
have usually moved by the time an alert arrives.

The page has four tabs. Feed opens on a front page, with everything in order below it. Older posts load as you scroll down, for as long as you
like up to 5,000. The row at the top picks one kind of news instead, such as **Tech and AI**, **Policy** (officials and politicians), or **My
watchlist** (the shares you follow on Markets). The box above the list picks one site, such as Reuters, or one platform. X is in it too, and says that it
isn't connected. On your computer you can add [your Telegram groups](telegram-groups.md). Pause holds new items back, and so does scrolling
down, until you press **Show new**. Calendar shows what's coming by month, in New York's time or your device's. See below. Watch plays live
channels. Sources shows when each publisher was last checked and, on your computer, the wait.

## The front page

| Part | What's in it |
| --- | --- |
| Top story, and three beside it | The highest marks in the last day, below |
| What leaders are saying | One post each from central banks, officials and people you follow, up to 10 days old |
| Sections | Rates and economy, Tech and AI, and Companies. On the crypto side, Coins, and Rules and hacks |
| 24/7 | Everything as it comes, with what matters most in bold. On a phone it's a choice at the top |
| Most reported | The stories most outlets have. On a day when no two outlets have the same one, the names and topics that came up most |
| Coming up | The next six dates, with at most two companies a day once moomoo is connected |

Marks come from counting, with no AI. Each extra outlet with the story adds the most. Then come rate decisions, inflation and jobs, results, trade and
deals, in the order of [what moves markets](what-moves-markets.md). Official figures and outlets that mostly report news add some. Advice, opinion
and age take some away. It's often wrong on a quiet day, when outlets post more features than news. It never says that a story moved a price.

The front page is picked again every 5 minutes, and never while you're paused or reading further down. The rest of the page doesn't wait. A share's
name shows its price move since the last close only once your own moomoo is connected in Settings.

## Calendar

| Topic | What's on it | Where the dates are from |
| --- | --- | --- |
| Fed | Rate decisions, and the minutes three weeks later | [Federal Reserve](https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm) |
| Economy | Consumer and producer prices, jobs, job openings, pay costs | [Bureau of Labor Statistics](https://www.bls.gov/schedule/2027/home.htm) |
| | Economic growth, and income with PCE prices | [Bureau of Economic Analysis](https://www.bea.gov/news/schedule/next-year) |
| | Retail sales | [Census Bureau](https://www.census.gov/retail/release_schedule.html) |
| | Rate decisions in Europe, the UK and Japan | [ECB](https://www.ecb.europa.eu/press/calendars/mgcgc/html/index.en.html), [Bank of England](https://www.bankofengland.co.uk/news/2026/september/monetary-policy-committee-dates-for-2027), [Bank of Japan](https://www.boj.or.jp/en/mopo/mpmsche_minu/index.htm) |
| Earnings | The 20 largest US companies reporting each day | moomoo, on the live site only |
| Markets | US holidays, the early close, and monthly options expiry | The engine's `market_hours.py`, and the third Friday of each month |

- It covers the next 100 days. All but earnings are typed in for 2027, so they need adding to before 2028. A date that's moved later only
  corrects itself where the publisher's own timetable is on, which is the Bureau of Labor Statistics once `NEWS_CONTACT` is set.
- Earnings need moomoo connected in Settings, with the same permission to read prices only. Only the admin who connected it sees
  them, and they aren't stored. moomoo says before or after the market, and no exact time.
  It sends some names in Chinese. Those show the symbol alone.
- Something without an exact time stays on New York's day when you pick **My time**. A company that reports after the US close does so
  the next morning in Asia.

## Repeats

When two publishers have the same story within 12 hours, it shows once, with **Also from** under it. Open that to see each headline,
its link and how much earlier or later it came. The first publisher leads. A post never leads when a publisher has the story too.

Outlets' posts are often whole sentences, which are harder to compare than headlines. In a check of 6,500 of them by eye, about 1 in 10
groups held two different stories.

This compares words, amounts, share symbols and times, with no AI. When it isn't sure it shows both, so some repeats stay. It can
also be wrong, which is why every headline in a group stays readable. One publisher's own headlines are never put together.

## Watch

Bloomberg Television, Yahoo Finance, CNA, Al Jazeera English, DW News and the Federal Reserve's press conferences, in YouTube's own
player. It's free and needs no account.

- YouTube is asked for nothing until you press play. After that it sees what you watch. Nothing is recorded here.
- The page can't tell whether a channel is live. If YouTube says the video is unavailable, the channel isn't live, or only
  plays on YouTube itself. **Open on YouTube** goes there.
- It stops when you open another tab of the page.

## News sites

These are off until you name them in `NEWS_SITES`, such as `bbc`, or `all`. A headline and a link show, and the story opens on
the site itself. Some need a subscription. Read a site's terms before you turn it on, because using its feed means
accepting them.

| Name | Site | Its terms, as of December 2026 |
| --- | --- | --- |
| `bbc` | BBC News, business | A person can add the feed to their own site if it isn't changed and the BBC is credited with a link. Picking out parts of it needs permission. [Parts 8 and 15](https://www.bbc.co.uk/usingthebbc/terms-of-use/#15metadataandrssfeeds), read 27 December 2026 |

**Leave the BBC off for now.** This feed picks out financial stories and groups repeats, and its terms don't clearly allow that.

These were left out:

- **MarketWatch and the Wall Street Journal** share [terms](https://www.dowjones.com/terms-of-use/) that rule out any program without written
  permission, their free feeds included (part 9.4.1, dated 4 November 2026). What they post on Bluesky still shows.
- **CNBC** answers programs with error 403.
- **Bloomberg** tells programs to stay away from its feed.
- **CoinDesk, Decrypt and PR Newswire** have terms that rule out programs, and don't make an exception for their feeds.
- **Financial Times and CNA** couldn't be tried from where this was built. CNA's Indonesian site allows personal use of its feed.

Each site is asked every 30 seconds. It can take longer than that for a story to get into a site's own feed, so the page measures
the real wait. No trading rule or test uses these headlines, and they don't send alerts.

## News outlets

These fill the feed without any setup. Each is an account on Bluesky. Most are under the owner's own web address, and Bluesky has
verified the others except Crypto News. The writers are Nick Timiraos, who covers the Federal Reserve for the Wall Street Journal,
Carl Quintanilla of CNBC, the economist Mohamed El-Erian, and Rory Johnston, who writes about oil. Unusual Whales posts about shares and options.

| Business | World | Officials and politicians |
| --- | --- | --- |
| Reuters, Bloomberg, CNBC, Wall Street Journal, Financial Times, MarketWatch, Yahoo Finance, The Economist, Nikkei Asia, Business Insider, Fortune, The Information, TechCrunch, Decrypt, Protos, Crypto News, Unusual Whales, Nick Timiraos, Carl Quintanilla, Mohamed El-Erian, Rory Johnston | Associated Press, New York Times, Washington Post, The Guardian, Al Jazeera, CNN, NPR, Politico, Axios | Federal Reserve, New York Fed, Atlanta Fed, European Central Bank, The White House, JD Vance, Chuck Schumer, Elizabeth Warren, Ro Khanna, Mark Carney, European Commission, Ursula von der Leyen, International Energy Agency |

- **Donald Trump** posts on Truth Social, which has no free feed and rules out copying, so his posts aren't read. What he says reaches the
  feed through the outlets, and what he signs through the White House. The White House and JD Vance rarely post on Bluesky.
- More Democrats than Republicans use Bluesky, so the politicians here lean that way. Each has a switch.
- Together the first 26 posted close to 600 times a day over Christmas 2026, which is probably a quiet time.
- They're a choice of each outlet's stories and not all of them. Some stories need a subscription.
- Every one is on at first. Sources has a switch for each, kept in that browser.
- It's free and needs no key or account. A post shows about a second after it's written.
- Posts are marked "Not confirmed", like every post here.

## Only financial news

Outlets post about everything, so only what's financial shows at first: shares, options, markets, the economy, companies, central banks,
crypto, and politics or conflicts that move prices. What counts follows
[what moves markets](what-moves-markets.md). To see the rest too, switch off **Only financial news** above the feed. It's kept
in that browser. Official releases, people you follow and Telegram groups you pick always show, except that the White House publishes about everything, so its releases
are read by the same rules.

One set of rules reads every source, by the words in a post and the section of the outlet's site, in
`web/src/features/news/lib/money.ts`. There's no AI in it, so it's sometimes wrong. On 6,545 real posts from December 2026 it kept
about 4 in 10. Then 330 of them, 15 from each outlet, were sorted by reading them:

- 110 were clearly financial. It showed 99 and missed 11.
- 162 clearly weren't. It showed 3.
- 58 could go either way, such as a new AI product. It showed 29.

Those posts come from the first 26 outlets. The 17 added later were only looked through.

## Which side, and what it's about

The feed follows the Crypto and Stocks switch in the menu, which stays on News when it's pressed there. Rate decisions, inflation and
jobs figures show on both, and so do shares that follow crypto, such as Coinbase. Anyone you follow shows on both unless the post is
plainly about one.

Under each post are up to three things it's about: companies, coins and people by name, then subjects such as **Price move**, **Trade policy** or **Analyst view**. They
come from the post's own words. **Price move** means the post says a price moved, never that the post moved it. Searching the feed
for one of them finds the rest.

About 220 companies, coins and people are known by name, in `lib/names.ts`. Company heads count for their companies, such as Elon Musk for Tesla and SpaceX.
Politicians, central bankers and well-known investors have their own name. A name alone never gets a post in: it has to say something about money too. Any other share is
found by its symbol, such as $ABC or (NYSE: ABC), or by what's said, such as "shares fell".

Most crypto news comes from Decrypt, Protos and **Crypto News**, an account that passes on stories from CoinDesk, Cointelegraph and others about
once an hour. It isn't run by those sites.

## Following people

On Sources, paste a link to someone's Bluesky page and press **Follow**. Their posts join the feed, and **Following** shows
only them. Anyone can write a post, so check what it says. Replies and posts they pass on are left out.

- The list stays in that browser. Add the accounts again on another device. You can follow up to 100.
- Someone who only shows posts to people signed in to Bluesky can't be followed here.

## What Bluesky sees

- Your browser asks Bluesky itself as soon as the News page opens, so Bluesky can see which accounts are asked for and from which
  internet address. It sends the pictures too. The site and the engine never learn who you follow.
- Posts aren't stored. Opening the page brings each account's latest ones, and a post its writer deletes goes from the page too.
- A picture that comes with a warning isn't shown.
- Posts don't send alerts, and no trading rule or test uses them.

## Set it up

1. In `.env`, fill in what you want:

   | Setting | What it's for |
   | --- | --- |
   | `NEWS_CONTACT` | An email address. The SEC and the Bureau of Labor Statistics ask programs for one, so it's sent to those two with every check. Without it, both stay off |
   | `NEWS_COMPANIES` | Up to 40 share symbols, such as `AAPL,MSFT` |
   | `NEWS_SITES` | News sites to add. See above |
   | `NEWS_ALERTS` | What to send: `rates`, `speeches`, `inflation`, `jobs`, `filings`. Empty means all but speeches |

2. Bring the tables up to date with `make migrate`. On Windows, use the command in
   [app-prices.md](app-prices.md).
3. In the `web` folder, run `npm run news`. Leave it open. Ctrl and C stops it.
4. Open the News page with `npm run local`. A new item shows about a second after it's collected.

With nothing filled in, you still get the Federal Reserve, the European Central Bank and the White House.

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
- **Coming up** covers the next 100 days, without earnings. On top of the dates under Calendar, it uses the Bureau of Labor Statistics' timetable, which it extends once a year, and the
  Federal Reserve's tentative dates to January 2028. Those dates are in
  `adapters/federal_reserve/__init__.py` and need adding to by hand.

## On the live site

The News page there reads the publishers itself, so it works while your computer is off. It's free. Everyone who can
sign in sees the same official news, and only an admin sees news sites.

| | Live site | Your computer |
| --- | --- | --- |
| Federal Reserve | Yes | Yes |
| European Central Bank | Yes | Yes |
| White House | Yes | Yes |
| News sites | For an admin, once `NEWS_SITES` is set on Vercel | Once it's in `.env` |
| Bureau of Labor Statistics | Once `NEWS_CONTACT` is set on Vercel | Once it's in `.env` |
| Company filings | No, because they show which companies you follow | Yes |
| Phone alerts, and how fast news arrives | No | Yes |

To turn on news sites or the Bureau of Labor Statistics, open the project on Vercel, then **Environment Variables**. Add
`NEWS_SITES`, or `NEWS_CONTACT` with an email address you're happy to share with them, for Production. Then redeploy.
The page never shows the address.

It only looks while someone has the page open, at most every 5 minutes for the Bureau of Labor
Statistics and the White House, and every 30 seconds for the rest. The open page looks again every 15 seconds, by asking `/api/news` for
the news alone. If one stops answering, the page says so and keeps its last news for as long as the
server remembers it.

## For whoever changes this

- `web/src/server/site-news` is the live site's reader. It keeps answers in the server's memory and never in the
  database, which would keep it awake. Vercel's free plan runs scheduled jobs once a day only, so it uses none.
- The calendar's typed-in dates are in `web/src/server/calendar/known-dates.ts`, each beside its official page. Add a year at a time, and
  `CLOSED` has to match the engine's `market_hours.py`, which a test checks. Earnings are read by `site-prices/moomoo-earnings.ts`.
- The Federal Reserve's dates are in `site-news/publishers.ts` too, and a test checks they match the engine's.
- News sites are in `site-news/news-sites.ts` and in the engine's `adapters/headline_feeds`. A test checks that the two match.
- Bluesky is all in `web/src/features/news/lib`: `outlets.ts` has the outlets, `following.ts` keeps who someone follows,
  `posts.ts` reads a post, and `bluesky.ts` listens to its [Jetstream](https://bsky.network/docs/jetstream/) and loads older ones.
- Outlets are known by their lasting name (`did`). To add one, check that its handle is the outlet's own web address.
- An account's older posts come a page at a time. Nothing older than the point everyone has been loaded to is shown, so a post never
  slips in above one that's been read.
- Official news goes back 45 days on the live site, and 100 items on your computer. Below that, the feed only has posts.
- Repeats are found in `web/src/features/news/lib/stories.ts`, in the browser. Nothing about them is stored.
- The front page is picked in `lib/front-page.ts`, and `lib/use-front-page.ts` decides when. What a story is about, for the sections and the choices at
  the top, comes from `lib/areas.ts`, which only uses the reasons `money.ts` gives. Which share a name trades under is in `TICKERS` in `lib/names.ts`.
- Channels are in `lib/channels.ts`. Open `https://www.youtube.com/channel/` and the id to check whose it is before adding one.
  YouTube doesn't document the address that plays whatever a channel has live, so it could stop working.
- YouTube's [rules](https://developers.google.com/youtube/terms/required-minimum-functionality) want the player at least 200 by 200
  pixels with nothing over it, and to be told which site is asking. Don't tighten the page's `Referrer-Policy`.
- Headlines are kept for a week in `headlines.sqlite` in the data folder, and their pages aren't kept. They come all day, so in the
  main database they'd keep a hosted one awake.
- `/news/live` on the engine's server tells an open page when something new is stored. The page then asks for everything again.
- Each page that has changed is stored unchanged in `news-originals` in the data folder before it's
  read. `make rebuild` and `make delete-source` only cover prices.
- News is stored in `engine.news_item`, in the main database. What the collector is doing goes in
  `news-status.json` in the data folder every few seconds, and never in the database. A free hosted
  database runs out of hours if it's kept awake, and sign-in needs it too.
- To add a source, follow `NewsSource` in `engine/src/trade_engine/news.py`, give it a folder in
  `adapters` and add it to `NEWS_SOURCES`. For another way to send alerts, follow `AlertChannel`.
