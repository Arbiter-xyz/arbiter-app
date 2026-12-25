# Backend contract

Every arbiter-backend route the web app (`app/src`) and the landing page (`landing/`) call,
with the auth it expects, the request fields it sends, the response fields the frontend
actually reads, and where the call lives. Issue #649.

Base URL: `BACKEND_URL` (`import.meta.env.VITE_BACKEND_URL`, default `http://localhost:4000`)
in `app/src`; `window.ARBITER_API_BASE` (default production Railway host) in `landing/`.
The landing page's `data-api` attribute on `status-widget.js` overrides its base.
Paths below are relative to that base.

Excluded: `demo-agent/` (a separate Node client, not the web app), Horizon
(`HORIZON_URL/accounts/…`), the anchor's own endpoints (listed separately below), and
`/og/worker/:address.png` (only used as a meta-tag URL, never fetched by the app).

## Auth values

- **none**: no credential. The route is public, or it is authorized by a signed XDR in the body.
- **session token**: the bearer session from `POST /{workers|payers}/:address/session`
  (`app/src/session.js`). It is sent in the JSON body or the `token` query parameter, not in a header.
- **admin bearer**: `Authorization: Bearer <admin token>`, stored in `sessionStorage` (`app/src/admin.js`).
- **API key**: none in `app/src`. The key is only revealed to the user, never sent.

## Status values

- **exists (per code note)**: a comment in the frontend says the backend implements it.
- **pending backend**: the code says the endpoint is not deployed yet.
- **optional**: the frontend tolerates a 404/503 and hides the feature.
- **unverified**: not checked against arbiter-backend. That repo is not in this workspace,
  so every row is `unverified` unless the status column says otherwise. Verify against
  arbiter-backend before relying on a row.

## Worker console (`app/src/main.js`, `session.js`, `referral.js`)

| Method | Path | Auth | Request | Response fields read | Call site | Status |
| --- | --- | --- | --- | --- | --- | --- |
| GET | `/health` | none | — | `apiVersion` ?? `version` | main.js:178 | unverified |
| GET | `/categories/demand` | none | — | `demand` | main.js:277 | optional (404 hides the heatmap) |
| POST | `/workers/:address/session/challenge` | none | — (no body) | `xdr` | session.js:35, main.js:633 | unverified |
| POST | `/workers/:address/session` | none | `{ signedXdr }` | `token`, `expiresAt` | session.js:44, main.js:642 | unverified |
| GET | `/app/events` (SSE) | session token (query) | query: `worker`, `token`, `categories` | event `connected` (no data); event `question`: `questionId`, `question`, `expiresInMs` | main.js:673, 684 | unverified |
| POST | `/app/answer` | session token (body) | `{ questionId, workerId, answer, token }` | none read; status 401 and 409 are handled | main.js:861 | unverified |
| GET | `/workers/:address/owed` | none | — | `owed` (display, main.js:893); `owedStroops` (withdraw gate, main.js:963) | main.js:893, 963 | unverified |
| GET | `/workers/:address/stake` | none | — | `stake` | main.js:894 | unverified |
| GET | `/workers/:address/reputation` | none | — | `matched`, `total`, `matchRatio` | main.js:895 | unverified |
| GET | `/workers/:address/analytics?days=N` | none | query: `days` | `daily[]`: `date`, `answered`, `matched` | main.js:1334 | unverified; see Known gaps #1 |
| POST | `/workers/:address/push-subscribe` | none (sync) / session token (enable, DND) | `{ subscription, categories, richPreview }` (sync); `{ subscription, categories, dnd, token }` (enable, DND) | none (only `res.ok`) | main.js:476, 1133, 1281 | unverified; see Known gaps #2 |
| GET | `/push/vapid-public-key` | none | — | `publicKey` | main.js:1113 | unverified |
| POST | `/sponsor/onboard/build` | none | `{ address, referralCode? }` | `xdr` | main.js:564 | unverified |
| POST | `/sponsor/onboard/submit` | none (signed XDR) | `{ xdr }` | `hash` | main.js:582 | unverified |
| POST | `/sponsor/withdraw` | none (signed XDR) | `{ xdr, workerAddress, amountStroops, beneficiaryAddress? }` | `hash` | main.js:976 | unverified |
| POST | `/sponsor/withdraw` | session token (body) | `{ xdr, workerAddress, amountStroops, beneficiaryAddress, token }` | none (`res.ok` only) | main.js:1012 (`autoRelayWithdrawal`) | unverified |
| POST | `/sponsor/stake` | none (signed XDR) | `{ xdr, workerAddress, amountStroops }` | `hash` | main.js:1049 | unverified |
| GET | `/workers/:address/referrals` | session token (query) | query: `token` | `referrer`, `code`, `referees[]`, `counts.{pending, qualified, disqualified}` | referral.js:77 | unverified |
| POST | `/workers/:address/referral-code` | session token (body) | `{ token }` | `code` | referral.js:96 | unverified |

## Buyer dashboard (`app/src/dashboard.js`, `statusChannel.js`, `answerFeedback.js`, `session.js`)

| Method | Path | Auth | Request | Response fields read | Call site | Status |
| --- | --- | --- | --- | --- | --- | --- |
| POST | `/payers/:address/session/challenge` | none | — | `xdr` | session.js:35 (`role=payers`) | unverified |
| POST | `/payers/:address/session` | none | `{ signedXdr }` | `token`, `expiresAt` | session.js:44 (`role=payers`) | unverified |
| GET | `/payers/:address/questions` | session token (query) | query: `token` | `questions[]`: `questionId`, `question`, `status`, `answer`, `outcome`, `amount`, `tier`, `confidence`, `cancellableUntil` or `cancelableUntil`; top level `successRate`, `totalSpend`, `totalTracked` | statusChannel.js:20 (polled every 5 s) | exists (per code note, issue #203) |
| POST | `/payers/:address/questions/:questionId/cancel` | session token (body) | `{ token }` | `error` (on non-ok) | dashboard.js:408 | exists (per code note, issue #32/#203) |
| POST | `/payers/:address/questions/:questionId/feedback?token=` | session token (query) | `{ rating: "up" \| "down" }` | 404/405/501 mean "not deployed"; `error` on other failures | answerFeedback.js:66 | pending backend (see answerFeedback.js header) |

## API key top-up (`app/src/apikey.js`)

| Method | Path | Auth | Request | Response fields read | Call site | Status |
| --- | --- | --- | --- | --- | --- | --- |
| POST | `/billing/checkout` | none | `{ amountUsd, successUrl, cancelUrl }` | `checkoutUrl`; `error` on non-ok | apikey.js:78 | exists (per code note, issue #458) |
| GET | `/billing/checkout/:sessionId` | none (the checkout session id in the URL is the only secret) | — | `apiKey`, `creditBalance`; `error` on non-ok | apikey.js:49 | unverified |

## Leaderboard and public activity (`app/src/leaderboard.js`, `worker.js`)

| Method | Path | Auth | Request | Response fields read | Call site | Status |
| --- | --- | --- | --- | --- | --- | --- |
| GET | `/leaderboard` | none | — | `leaderboard[]`: `workerId`, `matched`, `matchRatio`, `stake`, `totalAnswers` | leaderboard.js:53; worker.js:39 | unverified |
| GET | `/activity` (SSE) | none | — | event `settlement`: `outcome`, `category`, `tier`, `amount`. The client drops any event that carries `workerId` or `payer`. | leaderboard.js:111 | exists (per code note, issue #78) |
| GET | `/workers/:address/reputation` | none | — | `matched`, `total`, `matchRatio` | worker.js:37 | unverified |
| GET | `/workers/:address/stake` | none | — | `stake` | worker.js:38 | unverified |

## Status page (`app/src/status.js`)

| Method | Path | Auth | Request | Response fields read | Call site | Status |
| --- | --- | --- | --- | --- | --- | --- |
| GET | `/stats` | none | — | `totalResolved`, `totalRefunded`, `onlineWorkers` | status.js:55 | unverified |

## Admin console (`app/src/admin.js`, `app/src/demo.js`)

Every call below goes through `fetchAdmin(path)` (admin.js:90, demo.js:39) with an admin bearer.
A 401 clears the stored token and shows the login form.

| Method | Path | Auth | Request | Response fields read | Call site | Status |
| --- | --- | --- | --- | --- | --- | --- |
| GET | `/admin/whoami` | admin bearer | — | `role` | admin.js:550 (direct fetch) | unverified |
| GET | `/admin/fees` | admin bearer | — | `resolvedCount`, `totalFeeRevenue` | admin.js:138, 260 | unverified |
| GET | `/admin/treasury` | admin bearer | — | `configured`, `usdcBalance`, `xlmBalance` | admin.js:139, 267 | unverified |
| GET | `/admin/workers` | admin bearer | — | `workers[]`: `workerId`, `established`, `matchRatio`, `owed`, `stake`, `totalAnswers` | admin.js:140, 218, 410; demo.js:83 | unverified |
| GET | `/admin/payers` | admin bearer | — | `payers[]`: `payerAddress`, `settled`, `successRate`, `totalSpend`, `totalTracked` | admin.js:141, 240 | unverified |
| GET | `/admin/transactions?limit=&offset=` | admin bearer | query: `limit`, `offset` | `transactions[]`: `questionId`, `payer`, `outcome`, `status`, `amountStroops`, `createdAt` | admin.js:186, 201; demo.js:82 (`limit=100`) | unverified |
| GET | `/admin/kyc` | admin bearer | — | `customers[]`: `address`, `status`, `tier`, `reportedAt` | admin.js:451 | unverified; see Known gaps #3 |
| GET | `/admin/payouts` | admin bearer | — | `payouts[]`: `address`, `amount`, `assetCode`, `status`, `reportedAt` | admin.js:474 | unverified; see Known gaps #3 |
| GET | `/admin/audit` | admin bearer | — | `entries[]`: `at`, `actor`, `action`, `target`, `detail` | admin.js:499 | unverified |

## Anchor (`app/src/anchor.js`)

| Method | Path | Auth | Request | Response fields read | Call site | Status |
| --- | --- | --- | --- | --- | --- | --- |
| GET | `/anchor/config` | none | — | `webAuthEndpoint`, `transferServer`; 503 means "no anchor configured" | anchor.js:32 | optional (503 handled) |

The two anchor endpoints below are not on arbiter-backend. Their URLs come from the
`/anchor/config` response, so the anchor's contract is separate:

| Method | URL | Auth | Request | Response fields read | Call site |
| --- | --- | --- | --- | --- | --- |
| GET / POST | `webAuthEndpoint` (SEP-10) | none / signed challenge | GET `?account=`; POST `{ transaction }` | `transaction` (GET); `token` (POST) | anchor.js:41, 47 |
| POST | `transferServer/transactions/withdraw/interactive` (SEP-24) | session JWT (bearer) | form: `asset_code`, `account` | `type`, `url`, `id` | anchor.js:58 |
| GET | `transferServer/transaction?id=` (SEP-24 poll) | session JWT (bearer) | query: `id` | `transaction.status` | anchor.js:87 |

## Landing page (`landing/`)

| Method | Path | Auth | Request | Response fields read | Call site | Status |
| --- | --- | --- | --- | --- | --- | --- |
| GET | `/stats` | none | — | `totalResolved` (number, required); `onlineWorkers` (number, optional) | landing/live.js:35 | unverified |
| GET | `/stats` | none | — | `onlineWorkers` (number, required) | landing/status-widget.js:36 | unverified |
| GET | `/oracle/tiers` | none | — | array, or `{ tiers: [] }`. Each tier: `id` or `tier` or `name`, `label`, `price`, `quorumSize`, `timeoutSeconds` | landing/live.js:94 | unverified |
| GET | `/pricing/surge/stream` (SSE) | none | — | `message` events, parsed as JSON samples by `pushSample` | landing/live.js:213 | unverified |
| POST | `/oracle/sandbox` | none | `{ question }` | `jobId` | landing/widget.js:85 | unverified |
| GET | `/oracle/:jobId` | none | — | `status` (done when `"settled"`), `outcome` (`"resolved"` or refunded), `answer`, `reason` | landing/widget.js:95 | unverified |

`landing/script.js:197` calls `fetch("/price")`, which is same-origin and not arbiter-backend,
so it is not in the table.

## Known gaps

1. **Analytics shape mismatch.** `main.js:1297` documents `GET /workers/:address/activity?days=N`
   returning `{ days: [{ date, answers, matched }] }`. The code calls `/analytics` and reads
   `daily[]` with `answered`/`matched` (main.js:1334–1337). The frontend shows
   "Activity history is not available" on any error. Either the comment or the call is stale.
2. **Push sync omits the token.** The sync path (main.js:476) posts `{ subscription, categories, richPreview }`.
   The enable and DND paths (main.js:1133, 1281) post `{ subscription, categories, dnd, token }`,
   and main.js:1120 says the backend now requires proof of address control. If the backend
   requires the token on all three, the sync path is rejected.
3. **`/anchor/report` has no caller.** admin.js:55, 456, 480 say the KYC and payout views
   are filled by `POST /anchor/report`, and anchor.js:23 mentions `reportToArbiter`, but
   no call exists in `app/src`. The KYC and payout tables show whatever the backend has
   from other writers.
4. **`/attachments` has no in-app caller.** `uploadAttachment` (attachments.js:26) is
   exported but nothing in `app/src` calls it. `demo-agent/ask.js` is the only caller.
5. **`/owed` returns two fields.** The display reads `owed`; the withdraw gate reads
   `owedStroops` (main.js:963). The backend must return both.

## Regenerating the first draft

```sh
grep -rnoE '\$\{(BACKEND_URL|backendUrl)\}/[^`]+' app/src
```

That pattern misses calls whose base is named differently or that build paths through helpers.
Check these too: `fetchAdmin('/…')` (admin.js, demo.js), `backendFetch('/…')` (referral.js),
`getJson('/…')` (worker.js), `API_BASE` / `api` / `apiBase` (landing/), and `EventSource(…)`.
