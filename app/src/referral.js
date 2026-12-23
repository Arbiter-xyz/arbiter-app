// Worker referral links (issue #84).
//
// Backend contract (arbiter-backend, store.js-backed like Stake/Owed):
//   POST /workers/:address/referral-code   (body.token)  -> { code }
//   GET  /workers/:address/referrals       (query.token) -> { referrer, code, referees, counts: { pending, qualified, disqualified } }
// Attribution happens at sponsored onboarding: the stored ?ref= code is sent
// as `referralCode` in the POST /sponsor/onboard/build body. Counts are only
// readable by the referring worker's own session — no public surface.
// Rewards are reputational only (a visible count); no USDC reward.

import { BACKEND_URL } from './config.js';
const STORAGE_KEY = 'arbiter.referralCode';
const CODE_RE = /^[A-Za-z0-9_-]{4,32}$/;

// Capture an inbound ?ref= code so onboarding can attribute it later.
export function captureReferralCode() {
  const code = new URLSearchParams(location.search).get('ref');
  if (!code || !CODE_RE.test(code)) return;
  try {
    localStorage.setItem(STORAGE_KEY, code);
  } catch {
    // storage unavailable — attribution is best-effort
  }
}

// Returns the pending referral code (if any) and clears it, for inclusion
// in the sponsored-onboarding request body.
export function consumeReferralCode() {
  try {
    const code = localStorage.getItem(STORAGE_KEY);
    localStorage.removeItem(STORAGE_KEY);
    return code && CODE_RE.test(code) ? code : null;
  } catch {
    return null;
  }
}

export function referralLink(code) {
  return `${location.origin}/index.html?ref=${encodeURIComponent(code)}`;
}

// The backend reads the session token from the body (POST) or query (GET),
// not from an Authorization header.
async function backendFetch(path, init = {}) {
  const res = await fetch(`${BACKEND_URL}${path}`, init);
  if (!res.ok) throw new Error(`backend returned ${res.status}`);
  return res.json();
}

// Copies the referral link, falling back to a manual selection when the
// Clipboard API is unavailable or rejects (e.g. insecure context, denied
// permission). Returns the status message so the caller can write it through
// its own sequence-guarded setter (issue #736). Exported so the failure path
// can be unit-tested directly.
export async function copyReferralLink(input) {
  try {
    await navigator.clipboard.writeText(input.value);
    return 'Link copied to clipboard.';
  } catch {
    input.select();
    return 'Copy failed — link selected, press Ctrl/Cmd+C to copy.';
  }
}

// Wires the referral block in the earnings panel. The console dispatches
// `arbiter:session` ({ address, token }) once ensureSession() succeeds.
export function initReferralPanel() {
  const btn = document.getElementById('btn-referral');
  const input = document.getElementById('referral-link');
  const stats = document.getElementById('referral-stats');
  if (!btn || !input || !stats) return;

  let session = null;
  // Monotonic sequence for stats writes: refreshStats() and the click handler
  // both write stats.textContent, so a stale async response must not clobber
  // a newer message (issue #278).
  let statsSeq = 0;

  function setStats(text) {
    statsSeq += 1;
    stats.textContent = text;
  }

  async function refreshStats() {
    if (!session) return;
    const seq = ++statsSeq;
    try {
      const { referees = [], counts = {} } = await backendFetch(
        `/workers/${session.address}/referrals?token=${encodeURIComponent(session.token)}`,
      );
      if (seq !== statsSeq) return;
      const { qualified = 0, pending = 0 } = counts;
      stats.textContent = `${referees.length} referred · ${qualified} reached established status · ${pending} pending`;
    } catch {
      if (seq !== statsSeq) return;
      stats.textContent = '';
    }
  }

  window.addEventListener('arbiter:session', (e) => {
    session = e.detail;
    btn.disabled = false;
    refreshStats();
  });

  btn.addEventListener('click', async () => {
    if (!session) return;
    btn.disabled = true;
    try {
      const { code } = await backendFetch(`/workers/${session.address}/referral-code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: session.token }),
      });
      input.value = referralLink(code);
      input.classList.remove('hidden');
      setStats(await copyReferralLink(input));
    } catch (err) {
      setStats(`Could not create referral link: ${err.message}`);
    } finally {
      btn.disabled = false;
    }
  });
}

captureReferralCode();
initReferralPanel();
