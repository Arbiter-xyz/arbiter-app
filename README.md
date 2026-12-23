# arbiter-app
....................................
Everything client-facing for **Arbiter**, a pay-per-question
human-intelligence oracle settled on Stellar/Soroban: the worker console,
the buyer dashboard, the marketing/landing page, and the headless demo
scripts that exercise the whole system without a browser. Talks to
[arbiter-backend](https://github.com/Arbiter-xyz/arbiter-backend), which
in turn settles against
[arbiter-contract](https://github.com/Arbiter-xyz/arbiter-contract).

Originally split out of a monorepo; that monorepo is now retired — this
repo is the sole source of truth for `app/`, `demo-agent/`, `e2e/`, and
`landing/` going forward, version-checked against `arbiter-backend`'s
reported API version rather than kept in lockstep by hand (see #150).
Pre-split history and the round-by-round build narrative live in the
archived [`arbiter`](https://github.com/rudeus112266/arbiter) repo.

## PR backlog triage (#385)

As of 2026-11-10 there were 9 open PRs, nearly all in a CONFLICTING
mergeable state. Each has an explicit disposition below so the queue
reflects reality rather than an unmaintained project. When a PR is
resolved, update its row here in the same PR that merges or closes it.

| PR | Disposition | Reason |
| --- | --- | --- |
| #330 | actively being worked | Load-bearing; touches onboarding/landing flow — highest-leverage path to real users. Rebase and merge first. |
| #329 | actively being worked | Load-bearing; touches onboarding/landing flow. Rebase after #330. |
| #328 | actively being worked | Load-bearing; touches onboarding/landing flow. Rebase after #329. |
| #226 | closed-as-superseded | Speculative; superseded by the unified app shell work (#143–#147). |
| #225 | closed-as-superseded | Speculative; superseded by the unified app shell work (#143–#147). |
| #224 | closed-as-superseded | Speculative; superseded by the unified app shell work (#143–#147). |
| #223 | closed-as-superseded | Speculative; superseded by the unified app shell work (#143–#147). |
| #222 | closed-as-superseded | Speculative; superseded by the unified app shell work (#143–#147). |
| #175 | closed-as-superseded | Stale; no longer applies after the monorepo split and #150 version pinning. |

Priority order: onboarding/landing PRs (#330, #329, #328) first, then
close the superseded rest with the reasons above. This table is the
source of truth for the acceptance criteria on #385.

## Backend compatibility

This app and `arbiter-backend` are deployed independently, so they can
drift out of sync. To catch that early, the app declares the backend API
version it was built against as `compatibleBackendVersion` in
`app/package.json`. `app/vite.config.js` injects that value as the
build-time constant `COMPATIBLE_BACKEND_VERSION` (overridable per build
with `VITE_COMPATIBLE_BACKEND_VERSION`, see `app/.env.example`). On load,
the worker console (`app/src/main.js`) fetches the backend's `GET /health`
(via `VITE_BACKEND_URL`) and compares the version string it reports
(`apiVersion`, falling back to `version`) against that constant.

- **Match** — nothing happens; the app runs normally.
- **Mismatch** — the app shows a visible, non-blocking banner naming both
  versions. It does **not** block or gate usage: HTTP APIs are forgiving,
  and most mismatches won't actually break anything, so the notice only
  informs (developer or end user) that the two are out of sync.
- **No version reported** — if `/health` carries neither `apiVersion` nor
  `version`, there is nothing to compare and the check stays silent.
  `arbiter-backend` does not report either field today, so until it does
  the check is effectively a no-op — not a pass, just an absent signal.

This mirrors `arbiter-backend`'s own pin against `arbiter-contract`: the
version is declared in one place and checked at runtime, rather than
assumed to stay in lockstep by hand.

## Cross-repo integration harness (planned)

Each of the three split repos (contract/backend/app) has its own CI, but
nothing exercises them *together* — an interface change (a new contract
method, a changed backend response shape) can pass all three repos' CI
independently while silently breaking the real integrated system. A
harness that closes that gap from the consumer's side is planned but not
yet implemented; see #152.

## Frontend surfaces

Today the repo ships five disconnected entry points, each requiring its
own wallet connection with no shared session between them:

- `landing/` — static marketing site + live "try it now" sandbox widget
- `app/index.html` — worker console
- `app/dashboard.html` — buyer dashboard
- `app/leaderboard.html` — leaderboard
- `app/admin.html` — bearer-token-gated read-only ops console

The `app/` folder has nine HTML entry points in total. For which page loads
which module, its auth model, whether it ships, and how to add a page, see
[`docs/architecture/pages.md`](docs/architecture/pages.md).

For translations (which catalog to edit, `data-i18n` attributes, plurals,
RTL, adding a locale), see [`docs/i18n.md`](docs/i18n.md).

A wallet holder who both asks and answers questions reconnects twice, in
two different tabs, because nothing carries that connection across pages
(`ensureSession()` is duplicated near-identically in `app/src/main.js`
and `app/src/dashboard.js`).

The target is one unified app shell behind a single connection, with
role-aware views and a consistent design system applied across every
surface including admin. This is tracked as an epic (#151) and broken
into dependency-ordered work:

- #143 — shared app shell with router and one wallet-connect/session module
- #144 — migrate buyer dashboard into the unified app shell (depends on #143)
- #145 — migrate leaderboard into the unified app shell as a public route (depends on #143)
- #146 — extract shared design tokens from `landing/` into an app-wide stylesheet
- #147 — apply the shared design system to the admin console (depends on #146)

## Layout

```
app/          # Vite worker console (index.html) + buyer dashboard (dashboard.html)
landing/      # static marketing site + live "try it now" sandbox widget
demo-agent/   # headless buyer/worker/proof scripts (ask.js, worker-sim.js, sponsored-demo.js)
e2e/          # e2e docs (Playwright specs live in app/e2e/)
```

## Notable pieces

- `app/src/localWallet.js` — a non-custodial, browser-generated quick-start
  wallet alongside real wallet-connect support (Freighter/Lobstr/xBull/
  Hana/Albedo/HOT Wallet), so trying the product doesn't require installing
  an extension first.
- `demo-agent/sandbox-ask.js` — zero setup, no wallet, no chain: the
  fastest way to see a real response shape.
- `demo-agent/sponsored-demo.js` — proves, on real testnet, that a keypair
  which has never held a stroop of XLM can create an account, open a
  trustline, pay for a question, and get settled, entirely sponsored.
- `app/admin.html` — a bearer-token-gated read-only ops console
  (transactions, workers, payers, live treasury balance, fee revenue,
  fraud/trust monitoring) served against arbiter-backend's `/admin/*`.
  The admin token (also used by `app/demo.html`) and the customer page's
  API key are kept in `sessionStorage`, so they last only for the browser
  session: closing the browser means pasting them again. Copies an older
  build left in `localStorage` are deleted on load.

## Notification digest (pending backend)

The push panel has an instant / daily / weekly digest toggle, marked "coming
soon" and non-functional until the backend supports it. It POSTs
`{ token, digest: 'instant' | 'daily' | 'weekly' }` (session token from
`ensureSession()`) to `/workers/:address/digest`, and shows a "not supported
yet" message on 404/405/501. Required from arbiter-backend, none of which exists
today:

- that endpoint, persisting the per-worker preference;
- email (or other digest) delivery — `push.js` only does instant Web Push;
- per-worker "eligible but missed" question history to aggregate — only
  outcome/reputation (`rep:`) records are kept now.

## Running it

New to the repo? [CONTRIBUTING.md](CONTRIBUTING.md) covers setup, env vars,
the checks CI runs, and how to open a PR.

### One command (Docker Compose, sandbox flow)

```sh
docker compose up --build                                   # backend + 2 worker-sim.js instances
docker compose run --rm ask "What is the capital of France?" # sandbox question → settlement
```

Testnet secrets (optional) go in a root `.env`; they are never baked into `docker-compose.yml`.
Watch activity live at `app/demo.html` (`npm run dev` in `app/`, uses the admin token).

### Embeddable widgets

`landing/` ships two embeddable scripts: the sandbox "Ask Arbiter" box (`widget.js`)
and a status badge (`status-widget.js`). Snippets, attributes, CSP needs and failure
behaviour are in [docs/embedding-widgets.md](docs/embedding-widgets.md).

```sh
cd app && npm install && npm run dev      # or: npm run build
# `npm run check` only syntax-checks src/main.js (`node --check src/main.js`) —
# it does not cover the other app/src/*.js files (dashboard.js, admin.js,
# customer.js, worker.js, leaderboard.js, status.js, demo.js, etc.). It's a
# narrow smoke check, not a project-wide syntax gate.
cd landing && python3 -m http.server 8123 # static, no build step
# point landing/ at a local backend (defaults to production if absent):
cp landing/config.example.js landing/config.js  # then edit ARBITER_API_BASE

cd demo-agent && npm install
cp .env.example .env
node sandbox-ask.js "What year did Stellar launch?"   # zero setup
node ask.js "What is the capital of France?"           # real on-chain flow
```

Verified live against a real deployed contract on Stellar testnet — see
`demo-agent/README.md` for the full walkthrough.

## Deploy headers

Response headers are not set by the app's HTML. The `<meta>` CSP cannot
carry `frame-ancestors`, so clickjacking protection has to come from the
host. The authoritative header config is `app/public/_headers`, which is
in Netlify / Cloudflare Pages format and is copied to the build root by
Vite. It sets `frame-ancestors 'none'`, `X-Frame-Options: DENY`,
`nosniff`, a referrer policy and a minimal `Permissions-Policy`.

The host must honour `_headers`. If you deploy somewhere else (for
example Vercel, which reads `vercel.json`), port the same headers to that
host's config and treat that file as authoritative instead. Verify after
each deploy:

```sh
curl -sI https://<app-host>/ | grep -iE 'content-security-policy|x-frame-options|x-content-type-options'
curl -sI https://<app-host>/admin.html | grep -iE 'content-security-policy|x-frame-options'
```

Vite dev/preview servers do not send these headers.

## Handsoff notes

<!-- handsoff-issue-505 -->
- #505: README: remove the "Handsoff notes" appendix of issue titles
