# End-to-end tests

The Playwright suite lives in `app/e2e/` and is configured by
`app/playwright.config.js`. Every spec stubs backend calls with `page.route`,
so the suite runs against the built app only: no testnet traffic and no real
funds.

## Specs

- `wallet-connect.spec.js` — Quick Start on the worker console and buyer
  dashboard activates a wallet with no uncaught page errors (#195).
- `page-load.spec.js` — every HTML entry in the Vite build loads without a
  load-time crash.
- `admin-session.spec.js` — admin console session handling (#452–#454).
- `checkout-flows.spec.js` — API-key checkout round-trips (#456, #458, #460).
- `customer-timeout.spec.js` — a hung backend request times out and re-enables
  the customer buttons (#455).
- `leaderboard.spec.js` — leaderboard rows, profile links and Refresh (#461–#463).

## Running

From `app/`:

```sh
npm install
npx playwright install chromium
npm run e2e            # headless
npm run e2e:headed     # headed
npm run e2e:report     # open the last HTML report
```

Without `E2E_BASE_URL`, the config builds the app and serves it with
`vite preview` on port 4173. Set `E2E_BASE_URL` to run against an
already-running server instead.

## CI

The `e2e` job in `.github/workflows/ci.yml` runs `npx playwright test` on pull
requests to `main`, and uploads the `playwright-report` artifact.

## Visual regression

The screenshot suite is separate from this one. See `app/visual/README.md`
and `npm run visual` in `app/`.

## Not covered

- Real testnet backend, sponsored funding, paid questions and settlement.
- Browser-extension wallets (Freighter, Lobstr, xBull, …).
- Ledger hardware. `app/src/localWallet.js` contains the Ledger adapter, but no
  spec exercises it and no hardware test is automated.
- Cross-repo (contract + backend + app) integration.
