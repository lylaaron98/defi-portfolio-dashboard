# Price sources

A price source is anywhere the engine gets past prices from. They all follow the same interface, so
you can swap one for another by changing `PRICE_SOURCE` in `.env`. `make engine` shows which one is
in use.

| Name | What it is |
| --- | --- |
| `sample` | Made-up prices for SPY and eight of its options, 5 to 7 January 2026. No account or connection needed |

The sample prices are set near 100, so they're easy to tell from real ones. Every stored price also
says which source it came from.

Changing the setting only affects new downloads. Prices already stored stay, and `make rebuild`
covers every source.

## Add a source

1. Make a folder in `engine/src/trade_engine/adapters` with a class that follows `PriceSource`.
2. Add the class to `SOURCES` in `adapters/__init__.py`.
3. Add an entry to `CASES` in `engine/tests/source_cases.py`. The shared tests then run on it, and
   they fail if a source has no entry. Tests never contact a provider, so use made-up responses
   marked `SYNTHETIC`.
4. Give `Original.request` what was asked for, without the key.
