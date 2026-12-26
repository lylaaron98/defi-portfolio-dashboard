# Telegram groups in the feed

The News page can show messages from Telegram groups you're in, a second or so after they're written. It only works in the app on
your own computer, never on the live site. It's free.

## Before you start

It signs in to Telegram as you, because a bot can't see a group it wasn't added to. Know this first:

- **Telegram watches accounts that use other apps.** Its [page for developers](https://core.telegram.org/api/obtaining_api_id) says they're
  "automatically put under observation" to stop spam. This only reads, but nobody can promise that an account is never limited.
- **Whoever has the saved sign-in can use your account.** It's `sign-ins/telegram-groups.json` in the data folder. Git and backups
  leave it out. Never share it. If the computer is lost, end the sign-in in Telegram, under **Settings, Devices**.
- **What it shows is other people's words.** Some groups have rules about sharing what's said there.

## Set it up

1. Open [my.telegram.org](https://my.telegram.org), sign in, and choose **API development tools**. Read Telegram's terms there. Making an app
   accepts them. A title such as "News reader" is fine, but it can't have "Telegram" in it.
2. In `.env`, put the two values it gives you in `TELEGRAM_APP_ID` and `TELEGRAM_APP_HASH`. Treat the second like a password.
3. In the `web` folder, run `npm run telegram`. Type your phone number, then the code Telegram sends to your Telegram app, then
   your Telegram password if you have one. Only type them there, never in a chat.
4. It lists your groups. Type the numbers of the ones to show, such as `1,3`. You can pick up to 10.
5. Start the app with `npm run local`, and open News.

To change the groups, run `npm run telegram` again and restart the app. To stop, run `npm run telegram:out`. It ends the
sign-in at Telegram and deletes it here. With `make`, the two are `make groups` and `make groups-out`.

## Good to know

- **It can only read.** Every request goes through one list of allowed ones, and anything else is refused. It can't send, join, leave,
  delete or mark as read. A test tries those.
- **Your groups stay unread in Telegram,** because reading them here doesn't tell Telegram.
- **Channels can't be shown.** In a channel only its owner posts. Telegram says an app that shows one has to
  [show its adverts too](https://core.telegram.org/api/sponsored-messages), and this feed doesn't. The list names them, so you can see which are channels.
- **Telegram sends a signed-in app every new message,** private ones too. Those are dropped at once, and only picked groups are kept.
- **Nothing is stored.** The latest 50 messages of each group are kept in memory while the app runs. A message that's deleted or
  changed in Telegram changes here too.
- Pictures and files aren't downloaded. The feed says "A picture", and the message opens in Telegram.
- Messages are marked "Not confirmed". They send no alerts, and no rule or test uses them. Telegram doesn't allow training AI on them.

## For whoever changes this

- `GroupSource` and `GroupFeed` are in `engine/src/trade_engine/groups.py`. Telegram's part is `adapters/telegram/groups.py`.
- `READING` in that file is the list of what's allowed. Add to it only for another way to read.
- It uses [Telethon](https://docs.telethon.dev), under the MIT licence, at one exact version. It was picked over Telegram's own library because
  that only comes to Python as a program somebody else built, and this one's code can be read.
- The app's server reads the groups, so `npm run news` isn't needed for them.
