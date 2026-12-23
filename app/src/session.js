import { Networks } from '@creit.tech/stellar-wallets-kit';
import { assertSignedBy } from './signing.js';

const BACKEND_URL = import.meta.env.VITE_BACKEND_URL || 'http://localhost:4000';

/** Proves control of an address once (a single signTransaction prompt,
 * same primitive already used for onboarding/staking — never signMessage,
 * whose conventions vary across wallets), then returns a bearer session
 * token reused for every authenticated call until it expires. Single
 * implementation shared by the worker console (main.js) and the buyer
 * dashboard (dashboard.js) — see issue #143. The caller owns the session
 * state and receives updates through `onSession`. This exists because the
 * backend now REQUIRES it for any real-address workerId — see workerAuth.js.
 *
 * `role` selects the backend route prefix: 'workers' (default, worker
 * console) or 'payers' (buyer dashboard). `provingMessage` and
 * `establishedMessage` let each caller keep its own localized log copy. */
export async function ensureSession({
  address,
  activeWallet,
  sessionToken,
  sessionExpiresAt,
  onSession,
  log,
  role = 'workers',
  checkWallet,
  provingMessage = 'Proving control of your address (one signature)…',
  establishedMessage = 'Session established — you can answer questions as yourself, and only yourself.',
}) {
  if (sessionToken && Date.now() < sessionExpiresAt - 60_000) return sessionToken;

  if (!activeWallet) {
    throw new Error('No wallet connected — connect a wallet before establishing a session.');
  }

  log(provingMessage);
  const challengeRes = await fetch(`${BACKEND_URL}/${role}/${address}/session/challenge`, { method: 'POST' });
  if (!challengeRes.ok) throw new Error((await challengeRes.json()).error || 'failed to get session challenge');
  const { xdr } = await challengeRes.json();

  checkWallet?.();
  const { signedTxXdr } = await activeWallet.signTransaction(xdr, {
    address,
    networkPassphrase: Networks.TESTNET,
  });
  // #680: don't post an envelope signed by another account or for another network.
  assertSignedBy(signedTxXdr, address, Networks.TESTNET);

  checkWallet?.();
  const sessionRes = await fetch(`${BACKEND_URL}/${role}/${address}/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ signedXdr: signedTxXdr }),
  });
  if (!sessionRes.ok) throw new Error((await sessionRes.json()).error || 'failed to establish session');
  const { token, expiresAt } = await sessionRes.json();
  onSession({ token, expiresAt });
  log(establishedMessage);
  return token;
}

// Share a pending signature only within the current worker and wallet.
export function createWorkerSession(state, log) {
  let pending;
  return function getSession() {
    const { address, activeWallet, sessionToken, sessionExpiresAt } = state;
    if (pending && pending.address === address && pending.activeWallet === activeWallet) {
      return pending.promise;
    }

    const request = { address, activeWallet };
    pending = request;
    const checkWallet = () => {
      if (pending !== request || state.address !== address || state.activeWallet !== activeWallet) {
        throw new Error('Wallet changed during session setup');
      }
    };
    request.promise = ensureSession({
      address,
      activeWallet,
      sessionToken,
      sessionExpiresAt,
      log,
      checkWallet,
      onSession: ({ token, expiresAt }) => {
        checkWallet();
        state.sessionToken = token;
        state.sessionExpiresAt = expiresAt;
      },
    }).then((token) => {
      checkWallet();
      window.dispatchEvent(new CustomEvent('arbiter:session', { detail: { address, token } }));
      return token;
    }).finally(() => {
      if (pending === request) pending = undefined;
    });
    return request.promise;
  };
}
