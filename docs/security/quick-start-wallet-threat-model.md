# Threat model — browser-held quick-start wallet

The quick-start wallet (`app/src/localWallet.js`, `app/src/walletWorker.js`) is a non-custodial
Stellar key held by the browser so a worker/buyer can start with zero setup — no extension, no
password, no XLM.

## Assets
- The Ed25519 secret seed (controls staked USDC and accrued earnings).
- The ability to sign transactions for the address.

## Adversaries & what they can do

| Adversary | Before (plaintext `localStorage`) | After |
|---|---|---|
| **XSS on the app origin (live)** | Reads `localStorage` → exfiltrates the secret; attacker keeps full control forever, from anywhere. | After backup is confirmed: key is a **non-extractable WebCrypto Ed25519 `CryptoKey`**; no JS on the origin can read it. XSS can only request signatures *while it runs in an open tab*. Closing the XSS hole ends the compromise; the key never needs rotating because it never left. |
| XSS during the backup window (before "I've saved it") | same as above | Can still ask the worker to export the secret. The window is explicit and user-closed; the UI prompts to close it immediately after copying. |
| Stolen storage at rest (disk image, synced profile, malware reading the profile, a storage-reading extension) | Secret in plaintext | Pending-backup secret is AES-GCM encrypted under a non-extractable key; locked state holds only a non-extractable key handle. Browsers store non-extractable keys in the profile's key store, not as readable JSON. |
| Page heap inspection / accidental logging / crash reports | Secret lived as a string in the page's JS heap for the whole session | Secret only ever exists inside the dedicated worker's heap (and only before lock); the page receives the address and signed XDR only. |
| Malicious dependency in the page bundle | Same as XSS | Same as XSS (bounded to live signing after lock). |
| Physical access to an unlocked device | Full control | Unchanged — out of scope for a zero-setup wallet. |
| Backend compromise (or MITM on a misconfigured `VITE_BACKEND_URL`) | No key capability, but the backend chooses the XDR the worker signs | Bounded by the purpose check (#601, below): a session challenge, onboarding, stake or withdraw cannot carry a payment or `set_options` |

## Design

1. **Isolated signer** — a dedicated module Web Worker owns all key material and exposes a
   narrow RPC: `init`, `sign`, `exportSecret`, `lock`, `clear`.
2. **Pending-backup state** — on creation (or migration of a legacy plaintext wallet, which is
   then deleted from `localStorage`) the secret is encrypted with a non-extractable AES-GCM key
   in IndexedDB so the user can still reveal/copy/Shamir-split it.
3. **Locked state** — "I've saved it — lock export" imports the seed as a non-extractable
   Ed25519 signing key (`crypto.subtle.importKey('pkcs8', …, false, ['sign'])`), deletes the
   ciphertext and zeroes the buffer. Signing uses `crypto.subtle.sign('Ed25519', …)` over the
   transaction hash.
4. **Fallback** — browsers without WebCrypto Ed25519 enter `locked-fallback`: export is
   refused, the secret remains AES-encrypted at rest and signing stays in the worker. This is
   weaker against live XSS (the attacker could use the AES key via the same origin) and is
   documented as such.

## Scope note: Ledger is a different trust model, not covered above
This document is scoped to the **quick-start wallet** (`localWallet.js` / `walletWorker.js`),
where the app origin generates and briefly holds key material in the browser. The Ledger
adapter (`LedgerModule`, wired in `app/src/wallet.js`, issue #75) is architecturally unrelated:
the Ed25519 secret never exists in the browser or the page's JS heap at all — it lives on the
hardware device, which signs after the holder reviews the transaction on its own screen.

| Adversary | Quick-start wallet | Ledger |
|---|---|---|
| XSS on the app origin | Can request a signature while running (see above) | Can request a signature, but the device shows the transaction details and requires a physical confirmation before signing — XSS alone cannot complete a transfer |
| Stolen storage / malware reading the profile | Mitigated as described above (non-extractable key, AES-GCM at rest) | No secret material exists on the host to steal; irrelevant |
| Malicious dependency in the page bundle | Same as XSS | Same as XSS row above — bounded by the device's on-screen confirmation |
| Physical access to an unlocked device | Full control | Attacker also needs the physical Ledger device (and its PIN) — out of scope here, covered by Ledger's own device security model |

Net effect: Ledger removes the browser-held-secret attack surface entirely but shifts trust to
the physical device and the user actually reading what it displays before approving. This repo
does not implement any Ledger-specific code beyond wiring the adapter from
`@creit.tech/stellar-wallets-kit`, so there is no additional app-side mitigation to document
here beyond "the transaction review UX must match what the Ledger screen shows."

## Page Content-Security-Policy

Every built entry page (`index`, `dashboard`, `leaderboard`, `worker`, `admin`, `customer`)
ships a `<meta http-equiv="Content-Security-Policy">` in its `<head>`. Vite substitutes the
allowed origins at build time: `default-src 'self'; script-src 'self' …; connect-src 'self' …;
img-src 'self' data: …; style-src 'self' 'unsafe-inline'; worker-src 'self'; object-src 'none';
base-uri 'none'`. The connect list always contains the backend, Horizon and Soroban RPC origins;
Crisp, Sentry and PostHog origins are added only when their matching `VITE_*` integration is
configured. `script-src 'self'` blocks inline scripts, and `worker-src 'self'` keeps the signer
worker on-origin. Server-side response headers are out of scope (no hosting config in this repo).

## Transaction purpose check (#601)
The quick-start signer has no per-transaction prompt, so it does not trust the XDR it is
given. Every `signTransaction` call passes `purpose`, and the worker (`sign` →
`assertTxMatchesPurpose` in `app/src/txPurpose.js`) refuses the transaction unless its
operations match that purpose. Each rule is an allowlist:

| Purpose | Caller | Accepted shape |
|---|---|---|
| `session` | `session.js`, `main.js` | One `manageData` op sourced from the user, at sequence 0 |
| `sep10` | `anchor.js` | `manageData` ops only, sequence 0, user is an op source |
| `onboard` | `main.js` (sponsored onboarding) | Sponsor-sourced `beginSponsoringFutureReserves` for the user and `createAccount` to the user; user-sourced `changeTrust` and `endSponsoringFutureReserves` only |
| `stake` | `main.js` | One `invokeHostFunction` on `VITE_ORACLE_CONTRACT_ID` calling `stake`, acting on the user |
| `withdraw` | `main.js` | One `invokeHostFunction` on the oracle contract calling `withdraw` or `withdraw_to`, acting on the user |

Anything else is refused, including an unknown or missing purpose, fee-bump transactions, and
payments or `set_options` in any purpose. The check runs in the worker, so a compromised page
cannot skip it by changing the caller.

Limits of this check: it pins which operations and functions are allowed, not their amounts or
the `withdraw_to` beneficiary. The beneficiary is chosen in the UI but is not passed to the
worker, so a compromised backend could still redirect a withdrawal to another address. Pinning
it would be a follow-up. The check also does not apply to the extension wallet
(`createOrLoadLocalWallet`), which keeps the previous model.

## Residual risk (honest limits)
- A live XSS can still *use* the key (sign) — as it could with any extension wallet's page
  bridge. CSP (above) blocks inline-script injection and limits where injected code can send
  data, but a script already running on the origin can still request a signature; pair it with
  transaction review UX. Hardware wallets remain recommended for large balances.
- Clearing site data after locking destroys the key; the user's backup (secret copy or Shamir
  shares) is the only recovery path. The UI makes this explicit before locking.
- The extension build (`createOrLoadLocalWallet(storage)` with `chrome.storage.local`) keeps
  the previous model; extension storage is not reachable by web-page XSS.
