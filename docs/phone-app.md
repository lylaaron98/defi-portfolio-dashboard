# The app on your phone

The live site can be installed from a phone's browser. It gets its own icon and opens without the browser's bars.
It's free, needs no app store, and updates whenever the site does.

## Install it

**iPhone, in Safari**

1. Open the site and tap the three dots beside the address, then **Share**.
2. Scroll down and tap **Add to Home Screen**.
3. Leave **Open as Web App** on, then tap **Add**.

**Android, in Chrome**

1. Open the site and tap the three dots at the top.
2. Tap **Add to home screen**, or **Install app** if that's what it says.
3. Tap **Install**.

**Settings** shows the same steps. The words can differ a little between versions. To remove the app, delete it as
you would any other.

## Good to know

- You may need to sign in again the first time you open it.
- On an iPhone, the installed app and Safari each keep their own copy of the figures you add. Download a backup from
  **Settings** in Safari, then bring it back in **Settings** in the app. Do this too before you delete the app,
  because deleting it can remove them.
- A price source you've connected belongs to your account, so it works in both. If approving it in the installed app
  doesn't bring you back, approve it in the browser.
- It needs the internet. Nothing is kept for use offline, so an old price never shows as a current one.
- It can't send notifications yet. News alerts come through Telegram: see [news.md](news.md).

## For whoever changes this

- `web/src/app/manifest.ts` holds the name, colours, icons and first page. Never change its `id`, or phones treat it as
  a different app.
- `web/src/app/icon.svg` is the drawing. The PNG files are made from it: `apple-icon.png` beside it at 180 pixels, and
  three in `web/public/icons`. `apple-icon.png` and `icon-512-full.png` have square corners, because the phone cuts
  its own. `Mark` in `web/src/components/brand/mark.tsx` draws the same line in the menu and on the sign-in page.
- The top bar and the bottom menu keep clear of the phone's clock and home bar with `env(safe-area-inset-...)`, in
  `dashboard-shell.module.css`.
