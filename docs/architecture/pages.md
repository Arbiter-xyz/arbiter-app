# App pages: map of the HTML entry points

`app/` has nine HTML entry points. Only six are in the Vite build input
(`app/vite.config.js` → `build.rollupOptions.input`); the other three are
served by the dev server only, or are standalone demos. This page records,
for each one, who it is for, which scripts it loads, how it authenticates,
which backend routes it calls, and whether it ships.

![Today's five separate wallet connects, and the target single shell](frontend-fragmentation.png)

## Page inventory

Auth values: **none** (public), **wallet session** (wallet signature →
`/workers/:address/session` or the shared `session.js` token), **admin
token** (bearer, kept in `sessionStorage`), **API key** (`Authorization:
Bearer ak_live_…`).

| Page | Audience | Entry scripts (`app/src/`) | Auth | Backend routes (main ones) | In production build | Linked from nav | In a11y / page-load checks |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `index.html` (worker console) | Workers answering questions | `a11y.js`, `main.js`, `apikey.js`, `referral.js` | Wallet session | `/health`, `/categories/demand`, `/workers/:addr/session`, `/app/events` (SSE), `/app/answer`, `/workers/:addr/{owed,stake,reputation,analytics}`, `/sponsor/*`, `/push/*`, `/billing/checkout` | yes | yes | both |
| `dashboard.html` | Buyers (payers) asking questions | `dashboard.js`, `amountDisplay.js` (shares `session.js` with the console) | Wallet session | `/payers/:addr/questions/:id/cancel` | yes | yes | both |
| `leaderboard.html` | Public | `leaderboard.js` | None | `/leaderboard`, `/activity` (SSE) | yes | yes | both |
| `worker.html` | Public worker profile (`?address=`) | `a11y.js`, `worker.js`, `referral.js` | None (referral section uses wallet session) | `/workers/:addr/reputation`, `/workers/:addr/stake`, `/workers/:addr/referrals` | yes | partial: reached from worker links (`format.js`) and a back link to the leaderboard | both |
| `admin.html` | Operators | `admin.js` | Admin token | `/admin/whoami`, `/admin/{workers,payers,fees,treasury,transactions,kyc,payouts,audit}` | yes | yes | both |
| `customer.html` | API-key customers (account, top-ups) | `customer.js` | API key | Dynamic paths through `customer.js`'s request helper | yes | yes | both |
| `status.html` | Anyone checking service health | `status.js` | None | `/stats` (polled every 30 s) | **no** | no (URL only) | a11y and page-load, not built |
| `demo.html` | Operators watching live activity | `demo.js` | Admin token | `/admin/transactions`, `/admin/workers` | **no** | no (URL only, documented in `README.md`) | a11y only |
| `dropzone-demo.html` | Developers, attachment upload check | Inline module importing `attachments.js` | None | `POST /attachments` | **no** | no | neither |

Every page except `dropzone-demo.html` loads `src/theme.js`. The
`dropzone-demo.html` page also has no skip link and no navigation.

### Notes

- **Build input vs. disk.** The six built pages are `index`, `dashboard`,
  `leaderboard`, `worker`, `admin`, `customer`. `status`, `demo`, and
  `dropzone-demo` exist on disk but are not in the build input.
- **`status.html` is tested but not built.** `e2e/page-load.spec.js` loads
  it, yet it is missing from `rollupOptions.input`, so that check only
  covers the dev server. Either add it to the build input or remove it
  from the list.
- **`demo.html` and `dropzone-demo.html` are not in `page-load`.** Only
  `a11y-check.mjs` scans `demo.html`, and neither page is in the visual
  suite.
- **Backend contract.** There is no `docs/architecture/backend-contract.md`
  yet. Once one exists, link each route above to it.

## Adding a page

1. Create the `app/<name>.html` entry, with a `<title>`, the shared
   `src/style.css` link, and `<script type="module" src="/src/theme.js">`.
2. Add the page to `build.rollupOptions.input` in `app/vite.config.js`.
   Without this it does not ship.
3. Add a skip link (`<a class="skip-link" href="#main">`) and a focusable
   `<main id="main">`, as most existing pages do (WCAG 2.4.1).
4. Add the page URL to the `pages` list in `app/scripts/a11y-check.mjs`.
5. Add the page to the `pages` list in `app/e2e/page-load.spec.js`, so a
   load-time crash fails CI.
6. Decide its auth model from the table above, and add a row to this file.
7. Link it from the relevant navigation, or state in the table that it is
   URL-only.
