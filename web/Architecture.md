# How the app is put together

The app uses Next.js, Mantine for its look and TanStack Query for the chart on Markets. It has no
database of its own.

| Folder           | What's in it                                                                 |
| ---------------- | ---------------------------------------------------------------------------- |
| `src/app`        | The pages, and the addresses under `/api`                                    |
| `src/features`   | One folder for each part of the app, with its components, sums and tests     |
| `src/components` | Tables, panels and charts that several pages share                           |
| `src/server`     | What only runs on the server: page figures, the guard on real prices, and AI |
| `src/lib`        | Small helpers, the theme and the wallet settings                             |
| `src/test`       | Test setup                                                                   |

- Most pages get their figures through `PageData`. See `docs/page-data.md`.
- Markets shows real prices only on the owner's computer. See `docs/app-prices.md`.
- Figures you add yourself stay in the browser. See `docs/own-figures.md`.
- Wallet code is large, so it's fetched only when someone connects. Issue 18 removes it.
