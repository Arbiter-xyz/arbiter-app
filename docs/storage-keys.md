# Browser storage keys

Inventory of every `localStorage` and `sessionStorage` key the web app
(`app/src`) reads or writes, plus the IndexedDB stores that hold secrets.
Source of truth: `grep -rn "localStorage\|sessionStorage\|safeSet\|safeGet\|safeRemove" app/src`.
Test and Storybook files are excluded.

Storage access for `local` and `session` areas goes through `app/src/storage.js`
(`safeGet` / `safeSet` / `safeRemove`), which never throws.

## Sensitivity levels

- **secret**: grants control of a wallet or an account. Anyone holding it can act as the user.
- **personal**: identifies the user or their activity (wallet address, earnings, answers, activity text).
- **preference**: UI or display setting, no personal data.

## Naming conventions in use

Four prefixes are in use. The count is by key, not by call site.

| Convention | Example | Keys |
| --- | --- | --- |
| `arbiter-` (kebab) | `arbiter-admin-token` | 8 |
| `arbiter_` (snake) | `arbiter_locale` | 7 |
| `arbiter.` (dot) | `arbiter.draft.<questionId>` | 6 |
| `arbiter:` (colon) | `arbiter:usdc-display-precision` | 3 |

**Recommendation:** use `arbiter-<kebab-feature>` for every new key. It is the most common
convention and matches the session-scoped credential keys. Existing keys are not being renamed
here, because renaming would drop stored values for current users.

## Keys in `localStorage`

Persist across browser restarts until removed. "Cleared by" lists only what the code does.
"Never" means no code path removes the key.

| Key | Owner module | Contents | Sensitivity | Cleared by |
| --- | --- | --- | --- | --- |
| `arbiter_local_wallet_secret` | `localWallet.js` | Quick-start wallet secret seed. Legacy plaintext form. Current builds migrate it into the wallet worker and delete it. The extension build still passes its own store under this key. | **secret** | Migration on next `openSecureLocalWallet()`; `clearLocalWallet()` |
| `arbiter:local-wallet-biometric-credential` | `biometricUnlock.js` | Base64 WebAuthn credential id for the device's biometric unlock. It is not key material, but it is device-bound. | personal | Never |
| `arbiter-admin-token` | `admin.js`, `demo.js` | Admin bearer token. Legacy location; current builds use `sessionStorage`. Both modules delete this copy on load. | **secret** | Deleted on load (migration) |
| `arbiter-customer-api-key` | `customer.js` | Customer API key. Legacy location; current builds use `sessionStorage`. Deleted on load. | **secret** | Deleted on load (migration) |
| `arbiter.draft.<questionId>` | `main.js` | Unsent answer text, up to 400 characters, per question. Written as the user types. | personal | Cleared when that question is answered (`saveDraft(id, '')`). **No clear path for drafts never submitted: no logout, no expiry, no cap.** |
| `arbiter:local-earnings-history:v1` | `earningsHistory.js` | Local earnings and tax records, capped at 500 entries, with transaction and question references. | personal (financial) | Never. **The module is not imported anywhere in `app/src`, so it is currently inert. If it is wired up, it needs a clear path.** |
| `arbiter-worker-notifications` | `main.js` via `notifications.js` | Notification center items for the worker console, up to 50. Sensitive text is kept out (see `activityLog.js`). | personal | Notification panel's "Clear" button |
| `arbiter-dashboard-notifications` | `dashboard.js` via `notifications.js` | Notification center items for the payer dashboard, up to 50. | personal | Notification panel's "Clear" button |
| `arbiter_starred_questions:<address>` | `starredQuestions.js` | Starred question ids for one payer address. | personal | Never |
| `arbiter_starred_filter:<address>` | `starredQuestions.js` | Starred-only filter toggle for one payer address. | preference | Never |
| `arbiter.address` | `abTest.js` (read only) | Connected wallet address, read by the A/B test. **No writer found in `app/src`, so the A/B test may never see an address.** | personal | Never |
| `arbiter.ab.<experimentId>.<address>` | `abTest.js` | Assigned A/B variant for one address. Experiment id `onboarding-copy-v1`. | personal | Never |
| `arbiter.alertPrefs` | `main.js` | Sound and vibration alert settings. | preference | Never |
| `arbiter.dndPrefs` | `main.js` | Do-not-disturb window (start, end, enabled). Reveals a daily schedule. | personal | Never |
| `arbiter.referralCode` | `referral.js` | Referral code from `?ref=`. | personal | Removed when `consumeReferralCode()` sends it with onboarding |
| `arbiter-admin-density` | `admin.js` | Admin table density (`compact` / `comfortable`). | preference | Never |
| `arbiter-admin-layout` | `admin.js` | Admin view order and hidden views. | preference | "Reset to default" in admin |
| `arbiter-admin-fraud-threshold` | `admin.js` | Admin fraud threshold value. | preference | Never |
| `arbiter-theme` | `theme.js` | Light or dark theme. | preference | Never |
| `arbiter_locale` | `i18n.js` | Chosen UI locale. | preference | Never |
| `arbiter.lastSeenVersion` | `whatsNew.js` | Last changelog version the user saw. | preference | Never |
| `arbiter:usdc-display-precision` | `units.js` | USDC display precision (2 or 7 decimals). | preference | Never |
| `arbiter_tour_payer_seen` | `dashboard.js` via `tour.js` | Payer tour completed flag. | preference | Never |
| `arbiter_tour_worker_seen` | `main.js` via `tour.js` | Worker tour completed flag. | preference | Never |
| `arbiter_tour_backup_seen` | `main.js` via `tour.js` | Backup tour completed flag. | preference | Never |

## Keys in `sessionStorage`

Cleared when the tab closes, and by the logout actions listed below.

| Key | Owner module | Contents | Sensitivity | Cleared by |
| --- | --- | --- | --- | --- |
| `arbiter-admin-token` | `admin.js`, `demo.js` | Admin bearer token. | **secret** | Admin logout button; a 401 response; tab close |
| `arbiter-customer-api-key` | `customer.js` | Customer API key. | **secret** | Customer logout button; a 401 response; tab close |

## IndexedDB

| Database / store / record | Owner module | Contents | Sensitivity | Cleared by |
| --- | --- | --- | --- | --- |
| `arbiter-wallet` / `wallet` / `wallet` | `walletWorker.js` (used by `localWallet.js`) | Quick-start wallet. In `pending-backup` state, the seed AES-GCM encrypted under a non-extractable key. In `locked` state, a non-extractable Ed25519 signing key handle. | **secret** | The worker's `clear` op, exposed as `openSecureLocalWallet().clear()`. No UI caller in `app/src`. Logout does not clear it. |

The service worker's answer queue (`app/public/sw.js`) also uses IndexedDB. It is outside
`app/src` and is not inventoried here.

## Not covered

- Third-party SDKs may write their own cookies or storage keys. Session replay is set to
  `persistence: 'memory'` (`sessionReplay.js`), so it writes nothing to storage.
- The `arbiter.notifications.test` key is test-only and is excluded.

## Items to act on

1. **`arbiter.draft.<questionId>`** has no clear path for unsubmitted drafts. Answer text persists
   indefinitely on shared devices.
2. **`arbiter:local-earnings-history:v1`** has no clear path and is not wired to any caller.
   Decide whether to delete it or add a clear action before wiring it up.
3. **`arbiter.address`** has no writer, so the A/B test's address lookup never succeeds.
4. **`arbiter:local-wallet-biometric-credential`** and **`arbiter_starred_questions:<address>`**
   are never cleared. Consider clearing them on logout or when the wallet is removed.
5. **Legacy `arbiter_local_wallet_secret`** is still read by the extension build through injected
   storage. Confirm whether the extension path needs the same migration.

See [quick-start-wallet threat model](security/quick-start-wallet-threat-model.md) for how the
wallet keys fit the adversary model.
