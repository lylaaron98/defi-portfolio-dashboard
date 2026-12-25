# Signing in

People sign in with an email address and a password, and their role decides what they can open. Nobody
can sign up. An admin adds each account on the **Accounts** page.

| Role | Opens |
| --- | --- |
| Admin | Everything, including Accounts. Reading with AI on the owner's computer, and real prices there or from their own source |
| Member | Every page except Accounts, with sample prices |
| Viewer | Markets, Options, Futures, News and Settings |

## Turn it on

Until you do this, the app stays open to anyone with the link, showing samples only. You need a
PostgreSQL database, such as the Neon one in [hosted-database.md](hosted-database.md), and Node.js 22.18
or later.

1. In the `web` folder, run `npm ci`, then `npm run accounts`. It prints a secret made for you.
2. In `.env`, fill in both settings:

   ```
   SIGN_IN_DATABASE_URL='postgresql://...'
   SIGN_IN_SECRET='the secret it printed'
   ```

   From Neon, use the same address as `HOSTED_DATABASE_URL`.
3. Run `npm run accounts` again. It makes the tables, then asks for your email address, name and
   password. The password doesn't show as you type.
4. For the public site, open the project on Vercel, then **Environment Variables**. Tick **Enable access
   to System Environment Variables**. Add the same two settings for **Production** only, marked
   **Sensitive**.
5. On Vercel, redeploy the latest deployment. The site now asks for your password.

Both settings are as private as a password. They belong in `.env` and on Vercel only.

If you're locked out, run `npm run accounts` again with your email address. It gives that account a new
password, makes it an admin and unblocks it.

## How it stays shut

- With neither setting, sign-in is off. With one missing or wrong, or with the database out of reach,
  every page stays shut.
- The server checks the account on every page and every request for data. A new role, a new password, a
  block or a removal works on the next page someone opens.
- Passwords have at least 12 characters and are stored scrambled. After five wrong tries in a minute from
  one address, the next ones are refused.
- You stay signed in for seven days. The browser keeps the session where the page's code can't read it.
- Changing your password signs you out on your other devices.
- An admin can't change their own account on the Accounts page, so there's always one left.

Signing in doesn't make real prices fine to share. Stored ones show only on the owner's computer, and on
the live site an admin sees only their own source's. See [app-prices.md](app-prices.md) and
[live-prices.md](live-prices.md).

Figures you add yourself stay in the browser, not in your account. Anyone who signs in with the same
browser sees them. See [own-figures.md](own-figures.md).

## For whoever changes this

- [Better Auth](https://better-auth.com) keeps accounts and sessions, in the tables `user`, `session`,
  `account`, `verification` and `rateLimit` in the `public` schema. Its version is fixed in
  `package.json`. Read its security notes when you update it.
- `web/src/features/accounts/lib/access.ts` says which role opens which page. A new page goes there, and
  starts with `await guardPage(...)`. A new route starts with `await refusal(...)`. A test fails if one
  is missing.
- `web/src/app/api/auth/[...path]/route.ts` lists the few requests Better Auth may answer. Leave the
  rest shut.
- The tests need the local database, so run `make up` before `make web-check`.
