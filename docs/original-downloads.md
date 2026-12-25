# Original downloads

The engine stores each provider response exactly as it arrived, before reading it. The price table
only holds the latest figures, so these files are the only record of what a provider first sent.

They're kept as files on your computer, never in the database, so they don't use up a hosted
database's space. They go in `data/originals`, with one folder for each source and one zip file for
each response. To keep them somewhere else, such as an external drive, put the folder's full path
after `DATA_DIR=` in `.env`. Move any files you already have there yourself.

The one exception is pool prices. Each day's records come in a file of over a gigabyte, so only the pools' own
records are kept, each exactly as published, with the file's name and version. The full files stay public.

This is the only copy until you [make a backup](backups.md).

## Rebuild the prices

`make rebuild` makes the price table again from the originals. Shares go in the hosted database if
there is one, and options, crypto and pools always go in the local one. It either finishes or changes nothing. If the
originals would give fewer prices than you have now, it asks first. A source with no originals on this
computer is left as it is.

While it runs, each database holds both the old and new prices, so a hosted database needs that much
free space.

## Delete a source

`make delete-source SOURCE=name` deletes one source's originals, prices, download records and check
reports. It shows what will go and which databases it's in, and waits for you to type the source's
name.

It deletes from every database in use, which is both the hosted and the local one if `.env` has
settings for both. Simulation results stay. So do [backups](backups.md), and it lists the ones that still hold
the source.
