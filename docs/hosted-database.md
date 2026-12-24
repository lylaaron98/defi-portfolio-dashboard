# Use a hosted database

The engine keeps its tables in the local database until you give it a hosted one. These steps use
[Neon](https://neon.com)'s free plan.

1. Create a project in Neon. Choose Postgres 16, the version the checks use, and the region nearest
   you.
2. In the project, choose **Connect** and turn off **Connection pooling**. Copy the connection
   string, which starts with `postgresql://`.
3. If you don't have a `.env` yet, copy `.env.example` to `.env` at the top of the repository.
4. In `.env`, paste the string after `HOSTED_DATABASE_URL=`, inside single quotes, and save:

   ```
   HOSTED_DATABASE_URL='postgresql://...'
   ```

5. Run `make setup`, then `make migrate`. It should say it's updating the hosted database, then
   `Done.`

The string holds your password. It belongs in `.env` only, which git ignores. Never paste it into a
chat, an issue or a pull request. If it gets out, reset the password in Neon and update `.env`.

To go back to the local database, empty `HOSTED_DATABASE_URL`. Nothing is copied between the two,
but `make rebuild` fills whichever one is in use from your [original downloads](original-downloads.md).

## What to know

- The engine uses one database at a time. Keeping option prices on your computer while share prices
  are hosted isn't built yet, so don't load option prices while the hosted address is set.
- The connection is always encrypted, and the engine checks the server's certificate. An address
  that asks for less doesn't change that.
- `make check` never uses the hosted database. It still needs `make up` and the `POSTGRES_` settings.
- On the free plan, the database sleeps after five minutes without use, so the first connection can
  take a moment. Neon lists the [current limits](https://neon.com/docs/introduction/plans).
