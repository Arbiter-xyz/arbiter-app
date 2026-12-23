// Public worker profile page (issue #86). Reads only already-public,
// unauthenticated endpoints — no owed balance or session data here.
import { StrKey } from '@stellar/stellar-sdk';
import { truncateAddress, formatRatio } from './format.js';

const BACKEND_URL = import.meta.env.VITE_BACKEND_URL || 'http://localhost:4000';

const $ = (id) => document.getElementById(id);

// Build the og:image / twitter:image URL for a worker profile. Kept local to
// this page since format.js does not export a worker og-image helper.
function workerOgImageUrl(baseUrl, address) {
  return `${baseUrl}/og/worker/${encodeURIComponent(address)}.png`;
}

async function getJson(path) {
  const res = await fetch(`${BACKEND_URL}${path}`);
  if (!res.ok) throw new Error(`backend returned ${res.status}`);
  return res.json();
}

async function loadProfile() {
  const address = new URLSearchParams(location.search).get('address');
  if (!address) {
    $('profile-address').textContent = 'No worker address given';
    return;
  }
  // #678: validate before touching the backend.
  if (!StrKey.isValidEd25519PublicKey(address)) {
    $('profile-address').textContent = 'Not a valid Stellar address';
    return;
  }

  // textContent throughout: the address comes from the URL.
  $('profile-address').textContent = truncateAddress(address);
  $('profile-address').title = address;
  document.title = `Arbiter — Worker ${truncateAddress(address)}`;
  const og = workerOgImageUrl(BACKEND_URL, address);
  $('og-image').setAttribute('content', og);
  $('twitter-image').setAttribute('content', og);

  const [rep, stake, board] = await Promise.allSettled([
    getJson(`/workers/${encodeURIComponent(address)}/reputation`),
    getJson(`/workers/${encodeURIComponent(address)}/stake`),
    getJson('/leaderboard'),
  ]);

  // #678: each result is handled on its own; a failed call says so instead
  // of looking like real data.
  const status = [];
  if (rep.status === 'fulfilled') {
    const r = rep.value;
    const ratio = r.matchRatio ?? (r.total ? r.matched / r.total : null);
    $('profile-ratio').textContent = `${formatRatio(ratio)} (${r.matched ?? 0}/${r.total ?? 0})`;
    $('profile-answers').textContent = r.total ?? 0;
  } else {
    $('profile-ratio').textContent = 'unavailable';
    $('profile-answers').textContent = 'unavailable';
    status.push("Reputation couldn't be loaded.");
  }

  if (stake.status === 'fulfilled') {
    $('profile-stake').textContent = stake.value.stake === undefined || stake.value.stake === null ? '—' : `${stake.value.stake} USDC`;
  } else {
    $('profile-stake').textContent = 'unavailable';
    status.push("Stake couldn't be loaded.");
  }

  if (board.status === 'fulfilled') {
    const rows = Array.isArray(board.value?.leaderboard) ? board.value.leaderboard : [];
    const idx = rows.findIndex((row) => row.workerId === address);
    if (idx >= 0) {
      $('profile-rank').textContent = `#${idx + 1}`;
    } else {
      // Un-established workers are excluded from the leaderboard
      // (isEstablishedWorker); show the page but say so plainly.
      status.push('Not yet ranked — only established workers appear on the leaderboard.');
    }
  } else {
    // Never claim "not ranked" when we simply couldn't load the board.
    $('profile-rank').textContent = 'unavailable';
    status.push("The ranking couldn't be loaded right now.");
  }

  $('profile-status').textContent = status.join(' ');
}

loadProfile().catch((err) => {
  // #678: the heading must never stay at "Loading…".
  $('profile-address').textContent = "Couldn't load this profile";
  $('profile-status').textContent = err.message;
});
