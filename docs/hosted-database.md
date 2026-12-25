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
   `Done.` If the `POSTGRES_` settings are filled in too, it also updates the local one, so run
   `make up` first.

The string holds your password. It belongs in `.env` only, which git ignores. Never paste it into a
chat, an issue or a pull request. If it gets out, reset the password in Neon and update `.env`.

To keep everything in the local database again, empty `HOSTED_DATABASE_URL`. Nothing is copied between the two,
but `make rebuild` fills whichever ones are in use from your [original downloads](original-downloads.md).

## What to know

- Share prices and results go in the hosted database. Option, crypto and pool prices are too big for the free
  plan, so they always go in the local one. For those, fill in the `POSTGRES_` settings too and run
  `make up` and `make migrate`. Everything else works without them.
- Each saved result takes room too, mostly for its trades. See [results.md](results.md).
- `make rebuild` and `make delete-source` cover both databases.
- The connection is always encrypted, and the engine checks the server's certificate. An address
  that asks for less doesn't change that.
- `make check` never uses the hosted database. It still needs `make up` and the `POSTGRES_` settings.
- On the free plan, the database sleeps after five minutes without use, so the first connection can
  take a moment. Neon lists the [current limits](https://neon.com/docs/introduction/plans).
