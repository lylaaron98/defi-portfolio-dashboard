# Backups and your private folder

`make backup` saves everything that would be hard to get back into one zip file, and `make restore` puts
it into an empty setup.

| In a backup | Not in it |
| --- | --- |
| Every price, download record, result and piece of news, from both databases | Keys and passwords in `.env`. Keep those in a password manager |
| The original downloads, for prices and news | The live prices sign-in. Run `make live-sign-in` again |
| Your private folder | The app's accounts. Run `npm run accounts` again |
| | Reports on gaps. Run `make check-prices` again |
| | Figures you added in the browser. See [own-figures.md](own-figures.md) |

## Your private folder

Your real trading rules, account settings and wallet addresses go in a folder outside this repository,
because the repository is public.

1. Make a folder, such as `C:/Users/you/trade-private`.
2. Copy the files you need from `engine/private-example` into it, and change them. For a trading rule, see
   [trading-rules.md](trading-rules.md).
3. In `.env`, put its full path after `PRIVATE_DIR=`, in single quotes:

   ```
   PRIVATE_DIR='C:/Users/you/trade-private'
   ```

The engine won't start if the folder is inside the repository. With the setting empty, it uses the
made-up examples.

## Choose where backups go

Put the full path of a folder that already exists after `BACKUP_DIR=` in `.env`. It should be on a
different disk from the data, or online. An external drive and Google Drive both work.

For Google Drive:

1. Install [Google Drive for desktop](https://support.google.com/drive/answer/10838124) and sign in. It
   adds a drive to your computer, usually `G:`.
2. In **My Drive** there, make a folder such as `trade-backups`. Don't share it. Massive's terms don't
   allow its prices to be shared, and the backup holds your private folder too.
3. Right-click the folder, and under **Offline access** choose **Available offline**. Without this, a
   restore still works, but it has to download the backup first.
4. In `.env`, keep the single quotes, because the path has a space:

   ```
   BACKUP_DIR='G:/My Drive/trade-backups'
   ```

The engine only sees a folder. It never signs in to Google or needs a key.

A backup of two years of QQQ and SPY shares and one month of their options should be under 200 MB. That's an
estimate from made-up prices, so seven are about 1.4 GB. Two years of ETH and BTC add about 175 MB to each,
or 1.2 GB for seven. Google's free 15 GB is shared with Gmail and
Photos, and [files in Drive's trash count too](https://support.google.com/drive/answer/9312312). Empty
the trash now and then, because each removed backup goes there.

Anyone who can open the backup folder can read what's in it. The zip file has no password.

## Make a backup

Start the local database with `make up` if you use it, then run `make backup`. It checks the new file
before it counts, then removes all but the last seven. With Google Drive, leave the computer on until
Drive says it has finished syncing.

A backup reads every share price from the hosted database, about 100 MB for two years. Neon's free plan has
a monthly limit on that, so once a week or after a big download is plenty.

## Restore

A restore never writes over anything. It needs databases with no prices, results or news in them. Stop `make news` first, and it stops
if a file already here isn't the same as the one in the backup. A file that's the same is left alone.

1. Set up the engine and `.env`, as on a new computer. To replace a damaged local database, make a new one
   beside it, and put its name after `POSTGRES_DB=`:

   ```
   docker compose exec db createdb -U trade restored
   ```

   For a hosted one, make a new database in Neon and use its address.
2. Run `make migrate`.
3. Run `make restore` for the newest backup, or `make restore BACKUP=` with a file's name for another. It
   shows what's in the backup and where it will go, then waits for you to type `yes`.

If any part fails, the databases stay empty and you can run it again.

## Try a restore

A backup is only proven once it has been restored. To try one without touching your real data, first make an
empty local database called `restore_test`, the way step 1 above does. Then change these in `.env`, noting what
they were:

- Empty `HOSTED_DATABASE_URL`, so everything goes in the local database.
- Set `POSTGRES_DB=restore_test`.
- Point `DATA_DIR` and `PRIVATE_DIR` at new folders.

Run `make migrate` and `make restore`, and compare the number of prices with the one `make backup` showed.
Then put `.env` back, and remove the test database and folders.

## Delete a source from backups

`make delete-source` leaves backups alone, and lists the ones that still hold that source. If its terms say
its data has to go, delete those files yourself, and empty Google Drive's trash. Restoring one of them would
bring the prices back.

## On Windows

There's no `make`, so run these in the `engine` folder:

| Instead of | Run |
| --- | --- |
| `make backup` | `uv run --locked --env-file ../.env python -m trade_engine backup` |
| `make restore` | `uv run --locked --env-file ../.env python -m trade_engine restore` |
| `make migrate` | `uv run --locked --env-file ../.env alembic upgrade head` |

## For whoever changes this

`TABLES` in `engine/src/trade_engine/backups.py` lists every engine table. A test fails when a new one isn't
there. If the new table points to another by number, `_copy_in` has to translate that number too.
