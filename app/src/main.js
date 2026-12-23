import { Networks } from '@creit.tech/stellar-wallets-kit';
import { openSecureLocalWallet, lockedExportMessage } from './localWallet.js';
import { createWalletKit, wireConnectButtons } from './wallet.js';
import { consumeReferralCode } from './referral.js';
import { initI18n, t, onLocaleChange } from './i18n.js';
import { initA11y } from './a11y.js';
import { StrKey } from '@stellar/stellar-sdk';
import { buildStakeXdr, buildWithdrawXdr, buildWithdrawToXdr } from './contractCalls.js';
import { stroopsFromUsdcInput, usdcFromStroops } from './units.js';
import { initBankWithdraw } from './anchor.js';
import { dndPayload, inDndWindow } from './dnd.js';
import { initPwa } from './pwa.js';
import { isNativeShell } from './platform.js';

initI18n();
initPwa();
import { renderFencedCode } from './codeBlocks.js';
import { enrollBiometricUnlock, authorizeSecretReveal } from './biometricUnlock.js';
import { ensureSession as ensureSharedSession } from './session.js';
import { initErrorReporting } from './errorReporting.js';
import { initSessionReplay } from './sessionReplay.js';
import { assertSignedBy } from './signing.js';

// Client-side telemetry (issues #106/#107). Both are no-ops unless the
// matching env var is set at build time, and both scrub/mask sensitive
// fields before anything leaves the browser (sendDefaultPii: false,
// beforeSend scrubbers in errorReporting.js; named block/mask selector
// lists in sessionReplay.js).
initErrorReporting('main');
initSessionReplay({ page: 'main' });

const BACKEND_URL = import.meta.env.VITE_BACKEND_URL || 'http://localhost:4000';
const HORIZON_URL = import.meta.env.VITE_HORIZON_URL || 'https://horizon-testnet.stellar.org';
const USDC_ASSET_CODE = import.meta.env.VITE_USDC_ASSET_CODE || 'USDC';
const USDC_ASSET_ISSUER = import.meta.env.VITE_USDC_ASSET_ISSUER || 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';

// See wallet.js for the module list and the connect/quick-start button
// wiring shared with dashboard.js (issue #19).
const kit = createWalletKit();

const el = {
  connect: document.getElementById('panel-connect'),
  backup: document.getElementById('panel-backup'),
  onboard: document.getElementById('panel-onboard'),
  online: document.getElementById('panel-online'),
  question: document.getElementById('panel-question'),
  earnings: document.getElementById('panel-earnings'),
  btnConnect: document.getElementById('btn-connect'),
  btnQuickStart: document.getElementById('btn-quick-start'),
  backupSecret: document.getElementById('backup-secret'),
  btnRevealSecret: document.getElementById('btn-reveal-secret'),
  btnCopySecret: document.getElementById('btn-copy-secret'),
  btnBackupDone: document.getElementById('btn-backup-done'),
  backupCopyStatus: document.getElementById('backup-copy-status'),
  btnOnboard: document.getElementById('btn-onboard'),
  btnToggle: document.getElementById('btn-toggle'),
  workerAddress: document.getElementById('worker-address'),
  workerStatus: document.getElementById('worker-status'),
  categoryPicker: document.getElementById('category-picker'),
  questionText: document.getElementById('question-text'),
  timerBar: document.getElementById('timer-bar'),
  timerAnnounce: document.getElementById('timer-announce'),
  answerForm: document.getElementById('answer-form'),
  answerInput: document.getElementById('answer-input'),
  answerSuggestedBadge: document.getElementById('answer-suggested-badge'),
  answerCount: document.getElementById('answer-count'),
  btnRestoreDraft: document.getElementById('btn-restore-draft'),
  btnPracticeToggle: document.getElementById('btn-practice-toggle'),
  practiceStatus: document.getElementById('practice-status'),
  btnAnswer: document.getElementById('btn-answer'),
  owedAmount: document.getElementById('owed-amount'),
  stakeAmount: document.getElementById('stake-amount'),
  trackRecordSummary: document.getElementById('track-record-summary'),
  btnEnablePush: document.getElementById('btn-enable-push'),
  pushStatus: document.getElementById('push-status'),
  alertSound: document.getElementById('alert-sound'),
  alertVolume: document.getElementById('alert-volume'),
  alertVibrate: document.getElementById('alert-vibrate'),
  btnAlertTest: document.getElementById('btn-alert-test'),
  dndEnabled: document.getElementById('dnd-enabled'),
  dndStart: document.getElementById('dnd-start'),
  dndEnd: document.getElementById('dnd-end'),
  btnDndSave: document.getElementById('btn-dnd-save'),
  dndStatus: document.getElementById('dnd-status'),
  activityGrid: document.getElementById('activity-grid'),
  activityStatus: document.getElementById('activity-status'),
  digestSelect: document.getElementById('digest-select'),
  digestStatus: document.getElementById('digest-status'),
  btnWithdraw: document.getElementById('btn-withdraw'),
  btnWithdrawBank: document.getElementById('btn-withdraw-bank'),
  bankWithdrawStatus: document.getElementById('bank-withdraw-status'),
  withdrawBeneficiaryInput: document.getElementById('withdraw-beneficiary-input'),
  withdrawMemoInput: document.getElementById('withdraw-memo-input'),
  stakeForm: document.getElementById('stake-form'),
  stakeInput: document.getElementById('stake-input'),
  btnStake: document.getElementById('btn-stake'),
  log: document.getElementById('log'),
  // Social-recovery panel: no matching markup exists in index.html yet, so
  // these are always null today — see the guard comment further down.
  btnSetupRecovery: document.getElementById('btn-setup-recovery'),
  btnRecoverWallet: document.getElementById('btn-recover-wallet'),
  recoveryShares: document.getElementById('recovery-shares'),
  recoveryStatus: document.getElementById('recovery-status'),
  recoveryThreshold: document.getElementById('recovery-threshold'),
  recoveryShareCount: document.getElementById('recovery-share-count'),
  recoveryInput: document.getElementById('recovery-input'),
  // #683 lock confirmation, #681 disconnect
  btnBackupLock: document.getElementById('btn-backup-lock'),
  backupLockHint: document.getElementById('backup-lock-hint'),
  backupLockConfirm: document.getElementById('backup-lock-confirm'),
  btnBackupLockCancel: document.getElementById('btn-backup-lock-cancel'),
  btnDisconnect: document.getElementById('btn-disconnect'),
  withdrawConfirm: document.getElementById('withdraw-confirm'),
  withdrawConfirmText: document.getElementById('withdraw-confirm-text'),
  btnWithdrawConfirm: document.getElementById('btn-withdraw-confirm'),
  btnWithdrawCancel: document.getElementById('btn-withdraw-cancel'),
};

initI18n();
initA11y();

const state = {
  localWallet: null,
  // Either the StellarWalletsKit instance or a local quick-start wallet —
  // both expose the same {getAddress, signTransaction} shape, so nothing
  // downstream needs to know which one is active.
  activeWallet: null,
  address: null,
  online: false,
  eventSource: null,
  currentQuestion: null,
  countdownHandle: null,
  sessionToken: null,
  sessionExpiresAt: 0,
  pushSubscription: null,
  lastDraft: null,
  practice: false,
};

const notify = createNotificationCenter({ mount: document.querySelector('header'), storageKey: 'arbiter-worker-notifications' });

/** Activity-log entry; also mirrored into the header bell (issue #133),
 * except for content passed with a separate `notification` text (#465). */
const activityLog = createActivityLog({
  write(line) {
    const li = document.createElement('li');
    li.textContent = line;
    el.log.prepend(li);
  },
  notify,
});
function log(message, options) {
  activityLog(message, options);
}

// --- Backend API version check (issue #150) -------------------------------
//
// arbiter-backend and this app are independently deployed repos, so a
// backend API change would otherwise only surface as a broken request
// mid-flow. On load we read the version the backend reports at GET /health
// and, on mismatch, show a visible-but-non-blocking banner. HTTP APIs are
// forgiving, so this informs rather than gates: a mismatch never blocks
// app usage.

function showVersionMismatchNotice(reportedVersion) {
  const banner = document.createElement('div');
  banner.id = 'backend-version-notice';
  banner.setAttribute('role', 'status');
  banner.style.cssText = [
    'position:fixed',
    'top:0',
    'left:0',
    'right:0',
    'z-index:9999',
    'padding:8px 12px',
    'background:#7a1f1f',
    'color:#fff',
    'font:13px/1.4 system-ui,sans-serif',
    'text-align:center',
  ].join(';');
  banner.textContent =
    `Backend API version mismatch: this app expects v${COMPATIBLE_BACKEND_VERSION}, ` +
    `but the backend reports v${reportedVersion}. Some features may not work as expected.`;
  document.body.prepend(banner);
}

async function checkBackendVersion() {
  try {
    const res = await fetch(`${BACKEND_URL}/health`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const reportedVersion = data.apiVersion ?? data.version;
    if (reportedVersion == null) {
      // Backend predates the /health version field; nothing to compare.
      return;
    }
    if (String(reportedVersion) !== String(COMPATIBLE_BACKEND_VERSION)) {
      showVersionMismatchNotice(reportedVersion);
      log(`Backend API version mismatch: expected v${COMPATIBLE_BACKEND_VERSION}, got v${reportedVersion}`);
    }
  } catch (err) {
    // Backend unreachable or malformed: don't block or alarm the user here;
    // the existing request paths already surface connectivity problems.
  }
}

// Run exactly once on startup (issue #150). Fire-and-forget: the check is
// best-effort and never blocks app usage, and a mismatch only shows the
// non-blocking banner above.
checkBackendVersion();

function showPanel(name) {
  for (const key of ['connect', 'onboard', 'online']) {
    el[key].classList.toggle('hidden', key !== name);
  }
  el.earnings.classList.toggle('hidden', name !== 'online');
}

function selectedCategories() {
  return [...el.categoryPicker.querySelectorAll('input[type=checkbox]:checked')].map((c) => c.value);
}

// --- Live category-demand heatmap (issue #77) -----------------------------
//
// Reads the same smoothed per-category online-worker counts dispatch.js
// already computes internally (getSmoothedOnlineWorkerCount() /
// computeSmoothedCount()) via GET /categories/demand, and paints a small
// bar next to each category checkbox so a worker can see which topics are
// short on workers before going online. Degrades gracefully (bars hidden,
// no broken UI) when the backend is unreachable, matching the trustLive
// pattern in landing/script.js.

const DEMAND_REFRESH_MS = 30_000;
let demandRefreshHandle = null;

function demandBarFor(category) {
  const label = el.categoryPicker.querySelector(`label[data-category="${category}"]`);
  return label ? label.querySelector('.category-demand-bar') : null;
}

function renderCategoryDemand(demand) {
  // demand: { [category]: smoothedOnlineWorkerCount }
  const counts = Object.values(demand).filter((n) => Number.isFinite(n));
  const max = counts.length ? Math.max(...counts, 1) : 1;
  for (const input of el.categoryPicker.querySelectorAll('input[type=checkbox]')) {
    const bar = demandBarFor(input.value);
    if (!bar) continue;
    const count = Number.isFinite(demand[input.value]) ? demand[input.value] : 0;
    // Scarcity = demand: fewer online workers means a taller bar.
    const scarcity = 1 - count / max;
    bar.style.width = `${Math.round(scarcity * 100)}%`;
    bar.title = t('demand.workersOnline', { count });
    bar.title = t('demand.workers', { n: count });
    // Non-colour cue (WCAG 1.4.1): a text label + border style per level,
    // so urgency is readable without perceiving the bar's colour or width.
    const level = scarcity >= 0.66 ? 'high' : scarcity >= 0.33 ? 'medium' : 'low';
    const tag = bar.parentElement.querySelector('.demand-level');
    if (tag) {
      tag.hidden = false;
      tag.dataset.level = level;
      tag.textContent = t(`demand.${level}`);
      tag.title = bar.title;
    }
  }
}

function clearCategoryDemand() {
  for (const bar of el.categoryPicker.querySelectorAll('.category-demand-bar')) {
    bar.style.width = '0%';
    bar.removeAttribute('title');
    const tag = bar.parentElement.querySelector('.demand-level');
    if (tag) tag.hidden = true;
  }
}

// Set once the backend reports the endpoint missing (404): polling stops
// and the heatmap stays hidden for the rest of the session (#489).
let demandUnavailable = false;

function stopCategoryDemandPolling() {
  if (demandRefreshHandle) clearInterval(demandRefreshHandle);
  demandRefreshHandle = null;
}

async function refreshCategoryDemand() {
  if (demandUnavailable || document.hidden) return;
  try {
    const res = await fetch(`${BACKEND_URL}/categories/demand`);
    if (res.status === 404) {
      demandUnavailable = true;
      stopCategoryDemandPolling();
      clearCategoryDemand();
      document.querySelectorAll('#category-demand').forEach((n) => n.classList.add('hidden'));
      return;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    renderCategoryDemand(data.demand || {});
  } catch (err) {
    // Backend unreachable or malformed: hide the heatmap rather than
    // leaving stale or broken bars in the picker.
    clearCategoryDemand();
  }
}

// Only started once the online panel is shown — never from the connect panel.
function startCategoryDemandPolling() {
  if (demandRefreshHandle || demandUnavailable) return;
  refreshCategoryDemand();
  demandRefreshHandle = setInterval(refreshCategoryDemand, DEMAND_REFRESH_MS);
}

document.addEventListener('visibilitychange', () => {
  if (!demandRefreshHandle) return;
  if (!document.hidden) refreshCategoryDemand();
});

// A user clicking both connect options in quick succession could otherwise
// let whichever resolves last silently overwrite the other's in-flight
// state.activeWallet/state.address — guard against that race by disabling
// both the instant either one starts, and only re-enabling on failure.
// --- Wallet connect (extension) or quick start (local, non-custodial) -----
// Module list + button wiring live in wallet.js, shared with dashboard.js
// (issue #19). The one behavioral difference between the two pages — this
// console shows the backup/reveal panel only for the local quick-start
// wallet — is handled via the `quickStart` flag onActivated receives,
// rather than a special case inside the shared helper.

function setConnectButtonsBusy(busy) {
  if (el.btnConnect) el.btnConnect.disabled = busy;
  if (el.btnQuickStart) el.btnQuickStart.disabled = busy;
}

wireConnectButtons({
  kit,
  connectButton: el.btnConnect,
  quickStartButton: null,
  onActivated: async (wallet, address) => {
    el.backup.classList.add('hidden');
    await activateWallet(wallet, address);
  },
  onError: log,
});

el.btnQuickStart.addEventListener('click', async () => {
  setConnectButtonsBusy(true);
  try {
    const localWallet = await openSecureLocalWallet();
    state.localWallet = localWallet;
    const { address } = await localWallet.getAddress();
    log(t('log.quickStartWallet'));
    showBackupPanel();
    log('Using a local, browser-held quick-start wallet (non-custodial — the key never leaves this browser).');
    if (localWallet.state === 'pending-backup') showBackupPanel();
    // #260: remind users on every load that the fallback lock is weaker.
    if (localWallet.state === 'locked-fallback') log(lockedExportMessage('locked-fallback'));
    await activateWallet(localWallet, address);
    setSupportWallet(address);
  } catch (err) {
    setConnectButtonsBusy(false);
    log(t('log.quickStartFailed', { error: err.message }));
  }
});

function showBackupPanel() {
  el.backup.classList.remove('hidden');
  el.backupSecret.value = '••••••••••••••••••••••••••••••••••••••••••••••••••';
  el.backupSecret.type = 'password';
  el.backupCopyStatus.textContent = '';
  enrollBiometricUnlock().catch(() => {});
  // Quick-start users only: the one step with irreversible financial risk.
  startTour('arbiter_tour_backup_seen', [
    {
      target: el.backup,
      title: 'Back up your secret key now',
      text: 'This key exists only in this browser. If you clear site data or switch devices without a copy, any staked or earned USDC is lost forever. Reveal it and store it in a password manager before staking.',
    },
  ]);
}

el.btnRevealSecret.addEventListener('click', async () => {
  const revealed = el.backupSecret.type === 'password';
  if (revealed) {
    const unlocked = await authorizeSecretReveal();
    if (!unlocked) {
      el.backupCopyStatus.textContent = 'Biometric verification was cancelled or failed.';
      return;
    }
    el.backupSecret.value = (await state.localWallet?.exportSecret()) || '';
    if (el.backupSecret.value) markBackupSeen();
  }
  el.backupSecret.type = revealed ? 'text' : 'password';
  el.btnRevealSecret.textContent = t(revealed ? 'backup.hide' : 'backup.reveal');
  el.btnRevealSecret.setAttribute('aria-pressed', String(revealed));
});

// Confirming the backup converts the key into a non-extractable WebCrypto
// key (issue #7): after this, no script on the page — including an XSS
// payload — can read the secret again, only request signatures.
el.btnBackupDone.addEventListener('click', async () => {
  if (!state.localWallet) return;
  const lockState = await state.localWallet.lockExport();
  el.backupSecret.value = '';
  el.backup.classList.add('hidden');
  log(lockedExportMessage(lockState));
});

el.btnCopySecret.addEventListener('click', async () => {
  const unlocked = await authorizeSecretReveal();
  if (!unlocked) {
    el.backupCopyStatus.textContent = 'Biometric verification was cancelled or failed.';
    return;
  }
  const secret = await state.localWallet?.exportSecret();
  if (!secret) return;
  try {
    await navigator.clipboard.writeText(secret);
    el.backupCopyStatus.textContent = t('backup.copied');
    markBackupSeen();
  } catch (err) {
    el.backupCopyStatus.textContent = t('backup.copyFailed', { error: err.message });
  }
});

// #683: locking is a one-way door on user funds. The lock button stays
// disabled until the secret was revealed or copied in this session, and
// clicking it only opens a confirm step; btn-backup-done (above) is the
// explicit "Yes, lock export" inside that step. Cancel leaves the key
// exportable.
function markBackupSeen() {
  if (!el.btnBackupLock) return;
  el.btnBackupLock.disabled = false;
  el.backupLockHint?.classList.add('hidden');
}

function closeBackupLockConfirm() {
  el.backupLockConfirm?.classList.add('hidden');
  el.btnBackupLock?.classList.remove('hidden');
  el.btnBackupLock?.focus();
}

el.btnBackupLock?.addEventListener('click', () => {
  if (el.btnBackupLock.disabled) return;
  el.btnBackupLock.classList.add('hidden');
  el.backupLockConfirm.classList.remove('hidden');
  el.btnBackupLockCancel.focus(); // safe default
});
el.btnBackupLockCancel?.addEventListener('click', closeBackupLockConfirm);
el.backupLockConfirm?.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeBackupLockConfirm();
});

// --- Social recovery (client-side Shamir split, no backend involvement) ---
//
// The quick-start secret is split into N shares entirely in this browser.
// Arbiter's backend never sees the secret or any share: distribution is the
// user's own (contacts, a second device, a password manager). Reconstructing
// from any k shares reproduces the original Keypair/address, so the README's
// non-custodial framing is unchanged — there is no server-side capability to
// rebuild a u

/* … truncated 599 chars — edit only what you need near the top … */

// --- First-visit onboarding tour (issue #60) ------------------------------
startTour('arbiter_tour_worker_seen', [
  {
    target: el.connect,
    title: 'Welcome to Arbiter',
    text: 'You earn USDC by answering short questions. Connect a wallet you already have, or use Quick start to create one in this browser — no extension needed.',
  },
  {
    target: null,
    title: 'Quick start? Back up your key',
    text: 'Quick start shows a backup panel next. That key is the only copy — skipping the backup risks losing all your funds. Connect-wallet users can skip this step.',
  },
  {
    target: el.categoryPicker,
    title: 'Pick categories, then go online',
    text: 'Choose topics you can answer, then press "Go online". Staking USDC raises your tier and unlocks higher-value questions.',
  },
  {
    target: el.timerBar,
    title: 'Answer before the timer runs out',
    text: 'Each question arrives with a countdown bar. Answer before it empties — late or missing answers are not paid.',
  },
  {
    target: el.earnings,
    title: 'Earnings',
    text: 'Payouts accrue here. Withdraw any time to your wallet (or another payout address).',
  },
]);

// --- Live support chat (issue #62) ----------------------------------------
initSupportChat('worker');

// --- Push subscription with rich-preview opt-in (issue #63) ---------------
// Question previews pass through browser-vendor push infrastructure, outside
// Arbiter's trust boundary, so they are opt-in and can be switched off
// without disabling push itself.
const VAPID_PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY;
const pushPreviewInput = document.getElementById('push-preview');

function urlBase64ToUint8Array(base64) {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

async function syncPushSubscription() {
  if (!state.address || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    throw new Error('push is not supported here or no wallet is connected');
  }
  const reg = await navigator.serviceWorker.register('/sw.js');
  const subscription =
    (await reg.pushManager.getSubscription()) ||
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: VAPID_PUBLIC_KEY ? urlBase64ToUint8Array(VAPID_PUBLIC_KEY) : undefined,
    }));
  const res = await fetch(`${BACKEND_URL}/workers/${state.address}/push-subscribe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      subscription,
      categories: selectedCategories(),
      richPreview: !!pushPreviewInput?.checked,
    }),
  });
  if (!res.ok) throw new Error(`push-subscribe failed (${res.status})`);
}

el.btnEnablePush?.addEventListener('click', async () => {
  try {
    await syncPushSubscription();
    el.pushStatus.textContent = 'On — you\'ll be notified of new questions.';
  } catch (err) {
    log(`Push setup failed: ${err.message}`);
  }
});

pushPreviewInput?.addEventListener('change', async () => {
  if (el.pushStatus.textContent.startsWith('On')) {
    syncPushSubscription().catch((err) => log(`Updating push preference failed: ${err.message}`));
  }
});

// Notification click deep-links here as /?question=<id>; once online the
// matching question is picked up from the live stream.
const linkedQuestion = new URLSearchParams(location.search).get('question');
if (linkedQuestion) log(`Opened from a notification for question ${linkedQuestion}.`);
// NOTE (pre-existing, unrelated to issues #21/#22): this file was found
// already truncated on `main` — everything below this point (activate/
// route-after-connect, sponsored onboarding, goOnline()/SSE handling,
// answer submission, earnings/staking, withdraw, and push notifications)
// had been replaced by a stray `/* … truncated 599 chars … */` placeholder,
// and a "Social recovery (client-side Shamir split)" feature was referenced
// in a dangling comment with no implementation left. `activateWallet` was
// called from the connect/quick-start handlers above but was never defined
// anywhere in the repo — a real, currently-shipped ReferenceError on every
// wallet connect. The code below restores the last known-working version of
// this section (recovered from git history prior to the truncation), which
// #21 and #22 both need a working online/earnings panel to attach to. The
// social-recovery UI itself is not restored here (unrelated to #21/#22,
// and a nontrivial feature on its own) — that remains a separate, still-open
// gap.

async function activateWallet(wallet, address) {
  state.activeWallet = wallet;
  state.address = address;
  log(`Connected wallet ${address}`);
  el.workerAddress.textContent = address;
  el.btnDisconnect?.classList.remove('hidden');
  await routeAfterConnect();
  setConnectButtonsBusy(false);
}

async function hasUsdcTrustline(address) {
  const res = await fetch(`${HORIZON_URL}/accounts/${address}`);
  if (res.status === 404) return false; // account doesn't exist on-chain at all yet
  if (!res.ok) throw new Error(`Horizon returned ${res.status}`);
  const account = await res.json();
  return (account.balances || []).some(
    (b) => b.asset_code === USDC_ASSET_CODE && b.asset_issuer === USDC_ASSET_ISSUER
  );
}

// #682: fail closed. A missing account, a missing trustline and a Horizon
// outage all stop the withdraw before signing, each with its own message.
async function assertCanReceiveUsdc(address) {
  let res;
  try {
    res = await fetch(`${HORIZON_URL}/accounts/${address}`);
  } catch (err) {
    throw new Error(`couldn't check the payout address (Horizon unreachable: ${err.message}) — try again later`);
  }
  if (res.status === 404) {
    throw new Error('payout address does not exist on the network yet — fund it and add a USDC trustline first');
  }
  if (!res.ok) throw new Error(`couldn't check the payout address (Horizon returned ${res.status}) — try again later`);
  const account = await res.json();
  const ok = (account.balances || []).some(
    (b) => b.asset_code === USDC_ASSET_CODE && b.asset_issuer === USDC_ASSET_ISSUER
  );
  if (!ok) throw new Error('payout address has no USDC trustline for this issuer — add one before withdrawing to it');
}

// #682: inline confirm step showing the exact amount, full address and memo.
function confirmWithdraw({ amountStroops, beneficiary, memo }) {
  if (!el.withdrawConfirm) return Promise.resolve(false);
  el.withdrawConfirmText.textContent =
    `Send ${usdcFromStroops(amountStroops)} USDC to ${beneficiary} with memo: ${memo || 'none'}?`;
  el.withdrawConfirm.classList.remove('hidden');
  el.btnWithdrawCancel.focus();
  return new Promise((resolve) => {
    const done = (value) => {
      el.withdrawConfirm.classList.add('hidden');
      el.btnWithdrawConfirm.removeEventListener('click', onYes);
      el.btnWithdrawCancel.removeEventListener('click', onNo);
      resolve(value);
    };
    const onYes = () => done(true);
    const onNo = () => done(false);
    el.btnWithdrawConfirm.addEventListener('click', onYes);
    el.btnWithdrawCancel.addEventListener('click', onNo);
  });
}

async function routeAfterConnect() {
  try {
    const ready = await hasUsdcTrustline(state.address);
    showPanel(ready ? 'online' : 'onboard');
    if (ready) {
      refreshEarnings();
      clearInterval(state.earningsHandle);
      state.earningsHandle = setInterval(refreshEarnings, 20_000);
      startCategoryDemandPolling();
    }
  } catch (err) {
    log(`Trustline check failed (${err.message}) — assuming onboarding is needed`);
    showPanel('onboard');
  }
}

// --- Sponsored onboarding (zero XLM required) ------------------------------

el.btnOnboard.addEventListener('click', async () => {
  el.btnOnboard.disabled = true;
  try {
    log('Building sponsored onboarding transaction…');
    const referralCode = consumeReferralCode();
    const buildRes = await fetch(`${BACKEND_URL}/sponsor/onboard/build`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        address: state.address,
        ...(referralCode ? { referralCode } : {}),
      }),
    });
    if (!buildRes.ok) throw new Error((await buildRes.json()).error || `build failed: ${buildRes.status}`);
    const { xdr } = await buildRes.json();

    log('Signing onboarding transaction with your wallet…');
    const { signedTxXdr } = await state.activeWallet.signTransaction(xdr, {
      address: state.address,
      networkPassphrase: Networks.TESTNET,
    });

    log('Submitting sponsored onboarding transaction…');
    const submitRes = await fetch(`${BACKEND_URL}/sponsor/onboard/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ xdr: signedTxXdr }),
    });
    if (!submitRes.ok) throw new Error((await submitRes.json()).error || `submit failed: ${submitRes.status}`);
    const { hash } = await submitRes.json();

    log(`Onboarded — account created and USDC trustline opened (tx ${hash}), zero XLM spent by you.`);
    showPanel('online');
    startCategoryDemandPolling();
    refreshEarnings();
  } catch (err) {
    log(`Onboarding failed: ${err.message}`);
  } finally {
    el.btnOnboard.disabled = false;
  }
});

// --- Go online / offline ----------------------------------------------------

el.btnToggle.addEventListener('click', async () => {
  if (state.online) {
    goOffline();
    return;
  }
  el.btnToggle.disabled = true;
  try {
    await goOnline();
  } catch (err) {
    log(`Could not go online: ${err.message}`);
  } finally {
    el.btnToggle.disabled = false;
  }
});

/** Proves control of this address once (a single signTransaction prompt,
 * same primitive already used for onboarding/staking — never signMessage,
 * whose conventions vary across wallets), then reuses the resulting bearer
 * session for both the SSE connection and every answer submission until it
 * expires. This exists because the backend now REQUIRES it for any
 * real-address workerId — see workerAuth.js. */
async function ensureSession() {
  const token = await ensureSharedSession({
    address: state.address,
    activeWallet: state.activeWallet,
    sessionToken: state.sessionToken,
    sessionExpiresAt: state.sessionExpiresAt,
    onSession: ({ token, expiresAt }) => {
      state.sessionToken = token;
      state.sessionExpiresAt = expiresAt;
    },
    log,
  });
  window.dispatchEvent(new CustomEvent('arbiter:session', { detail: { address: state.address, token } }));
  return token;
}

async function goOnline() {
  const token = await ensureSession();
  const categories = selectedCategories();
  const qs = new URLSearchParams({ worker: state.address, token });
  if (categories.length) qs.set('categories', categories.join(','));

  const es = new EventSource(`${BACKEND_URL}/app/events?${qs.toString()}`);
  state.eventSource = es;

  es.addEventListener('connected', () => {
    clearDispatchGrace();
    state.online = true;
    el.workerStatus.textContent = categories.length ? t('online.statusCategories', { categories: categories.join(', ') }) : t('online.statusAll');
    el.btnToggle.textContent = t('online.goOffline');
    log(`Connected to dispatch channel${categories.length ? ` for [${categories.join(', ')}]` : ''}`);
  });

  es.addEventListener('question', (evt) => {
    clearDispatchGrace();
    const data = JSON.parse(evt.data);
    onQuestionReceived(data);
  });

  // EventSource reconnects on its own after transient drops (issue #41), so a
  // single error isn't fatal. Only go offline if the browser gave up
  // (readyState CLOSED, e.g. expired token -> non-200) or no `connected`/
  // `question` event arrives within the grace window. goOffline() closes the
  // stream, so a permanently unreachable backend can't retry forever.
  es.onerror = () => {
    if (es.readyState === EventSource.CLOSED) {
      log('Dispatch channel closed');
      goOffline();
      return;
    }
    log('Dispatch channel error — reconnecting…');
    if (!state.dispatchGraceTimer) {
      state.dispatchGraceTimer = setTimeout(() => {
        state.dispatchGraceTimer = null;
        log('Dispatch channel did not recover');
        goOffline();
      }, DISPATCH_GRACE_MS);
    }
  };
}

const DISPATCH_GRACE_MS = 15_000;

function clearDispatchGrace() {
  if (state.dispatchGraceTimer) {
    clearTimeout(state.dispatchGraceTimer);
    state.dispatchGraceTimer = null;
  }
}

function goOffline() {
  clearDispatchGrace();
  if (state.eventSource) {
    state.eventSource.close();
    state.eventSource = null;
  }
  state.online = false;
  el.workerStatus.textContent = t('online.offline');
  el.btnToggle.textContent = t('online.go');
  el.question.classList.add('hidden');
  stopCountdown();
  log('Disconnected from dispatch channel');
}

// #681: end the in-memory session without reloading. Stops every stream and
// poll, forgets the session token and wallet, clears rendered personal data
// and returns to the connect panel. A quick-start key stays in this browser
// (removing it is a separate, destructive action).
async function disconnectWallet() {
  goOffline();
  clearInterval(state.earningsHandle);
  state.earningsHandle = null;
  stopCategoryDemandPolling();
  const wasQuickStart = state.activeWallet === state.localWallet && state.localWallet;
  try {
    if (!wasQuickStart && typeof state.activeWallet?.disconnect === 'function') {
      await state.activeWallet.disconnect();
    }
  } catch {
    // Not every wallet module supports disconnect; the local reset below is what matters.
  }
  Object.assign(state, {
    activeWallet: null,
    address: null,
    currentQuestion: null,
    sessionToken: null,
    sessionExpiresAt: 0,
    lastDraft: null,
  });
  el.workerAddress.textContent = '';
  el.backupSecret.value = '';
  for (const id of ['earnings-balance', 'earnings-owed', 'earnings-history', 'question-text']) {
    const node = document.getElementById(id);
    if (node) node.textContent = '';
  }
  document.querySelectorAll('main .panel').forEach((panel) => panel.classList.add('hidden'));
  document.getElementById('panel-connect')?.classList.remove('hidden');
  el.btnDisconnect?.classList.add('hidden');
  setConnectButtonsBusy(false);
  log(
    wasQuickStart
      ? 'Disconnected. Your quick-start key is still stored in this browser; clear this site\'s data to remove it.'
      : 'Disconnected.',
  );
}

el.btnDisconnect?.addEventListener('click', disconnectWallet);

// --- Question / answer flow --------------------------------------------------

function onQuestionReceived({ questionId, question, expiresInMs }) {
  state.currentQuestion = { questionId, deadlineAt: Date.now() + expiresInMs };
  renderFencedCode(el.questionText, question);
  el.answerInput.value = '';
  el.answerInput.disabled = false;
  el.btnAnswer.disabled = false;
  updateAnswerCount();
  state.lastDraft = loadDraft(questionId);
  el.btnRestoreDraft.classList.toggle('hidden', !state.lastDraft);
  el.question.classList.remove('hidden');
  // #465: the bell persists to localStorage, so it gets the id, not the text.
  log(`New question dispatched: "${question}"`, { notification: `New question dispatched (id ${questionId})` });
  startCountdown(expiresInMs);
  alertNewQuestion({ questionId, question });
}

function startCountdown(totalMs) {
  stopCountdown();
  const start = Date.now();
  let lastAnnounced = null;
  state.countdownHandle = setInterval(() => {
    const elapsed = Date.now() - start;
    const remaining = Math.max(0, 1 - elapsed / totalMs);
    el.timerBar.style.width = `${remaining * 100}%`;
    // Screen-reader announcement (#54): every 10s, then each of the last 5s.
    const secs = Math.ceil((totalMs - elapsed) / 1000);
    if (el.timerAnnounce && secs !== lastAnnounced && secs >= 0 && (secs % 10 === 0 || secs <= 5)) {
      lastAnnounced = secs;
      el.timerAnnounce.textContent = secs > 0 ? t('timer.remaining', { seconds: formatSeconds(secs) }) : t('timer.timeUp');
    }
    if (remaining <= 0) {
      stopCountdown();
      el.answerInput.disabled = true;
      el.btnAnswer.disabled = true;
      log('Question window expired');
    }
  }, 100);
}

function stopCountdown() {
  if (state.countdownHandle) {
    clearInterval(state.countdownHandle);
    state.countdownHandle = null;
  }
}

// --- Answer counter + per-question draft (#487) ---------------------------

const ANSWER_MAX_LEN = 400; // matches the input's maxlength
const DRAFT_KEY_PREFIX = 'arbiter.draft.';

function updateAnswerCount() {
  el.answerCount.textContent = `${el.answerInput.value.length} / ${ANSWER_MAX_LEN}`;
}

function loadDraft(questionId) {
  try {
    return localStorage.getItem(DRAFT_KEY_PREFIX + questionId) || null;
  } catch {
    return null;
  }
}

function saveDraft(questionId, text) {
  try {
    if (text) localStorage.setItem(DRAFT_KEY_PREFIX + questionId, text);
    else localStorage.removeItem(DRAFT_KEY_PREFIX + questionId);
  } catch {
    // storage blocked — drafts just won't persist
  }
}

el.answerInput.addEventListener('input', () => {
  updateAnswerCount();
  const q = state.currentQuestion;
  if (q && !q.practice) saveDraft(q.questionId, el.answerInput.value);
});

el.btnRestoreDraft.addEventListener('click', () => {
  if (!state.lastDraft) return;
  el.answerInput.value = state.lastDraft.slice(0, ANSWER_MAX_LEN);
  updateAnswerCount();
  el.btnRestoreDraft.classList.add('hidden');
  el.answerInput.focus();
});

// --- Practice mode (#486): client-only sample question, no network --------

const PRACTICE_QUESTION = 'Practice: Is the sky blue on a clear day? (yes / no)';

function setPracticeMode(on) {
  state.practice = on;
  el.btnPracticeToggle.setAttribute('aria-pressed', String(on));
  el.practiceStatus.textContent = t(on ? 'practice.on' : 'practice.off');
  if (on) {
    onQuestionReceived({ questionId: 'practice', question: PRACTICE_QUESTION, expiresInMs: 60_000 });
    state.currentQuestion.practice = true;
  } else if (state.currentQuestion?.practice) {
    state.currentQuestion = null;
    stopCountdown();
    el.question.classList.add('hidden');
  }
}

el.btnPracticeToggle.addEventListener('click', () => setPracticeMode(!state.practice));

el.answerForm.addEventListener('submit', async (evt) => {
  evt.preventDefault();
  const q = state.currentQuestion;
  const answer = el.answerInput.value.trim();
  if (!q || !answer) return;

  if (q.practice) {
    // Never touches /app/answer, the chain, stake, or reputation.
    log(`Practice answer recorded locally: "${answer}" (not submitted)`);
    el.btnAnswer.disabled = true;
    el.answerInput.disabled = true;
    stopCountdown();
    return;
  }

  el.btnAnswer.disabled = true;
  el.answerInput.disabled = true;
  try {
    const res = await fetch(`${BACKEND_URL}/app/answer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ questionId: q.questionId, workerId: state.address, answer, token: state.sessionToken }),
    });
    if (res.status === 401) {
      log('Session expired or invalid — go offline and back online to re-authenticate.');
    } else if (res.status === 409) {
      log('Answer rejected — question already closed, expired, or already answered');
    } else if (!res.ok) {
      throw new Error(`unexpected status ${res.status}`);
    } else {
      log(`Answer submitted: "${answer}"`);
      saveDraft(q.questionId, '');
    }
  } catch (err) {
    log(`Answer submission failed: ${err.message}`);
    el.btnAnswer.disabled = false;
    el.answerInput.disabled = false;
  }
});

// --- Earnings & staking -------------------------------------------------
// Matching answers are CREDITED on-chain (accrued-balance settlement), not
// paid out per-question — withdraw() collects everything in one shot at
// the worker's own discretion. Staking is an optional credibility bond
// (losing answers forfeit a slice of it); never required to participate.

async function refreshEarnings() {
  if (!state.address) return;
  try {
    const [owedRes, stakeRes, repRes] = await Promise.all([
      fetch(`${BACKEND_URL}/workers/${state.address}/owed`),
      fetch(`${BACKEND_URL}/workers/${state.address}/stake`),
      fetch(`${BACKEND_URL}/workers/${state.address}/reputation`),
    ]);
    if (owedRes.ok) el.owedAmount.textContent = `${(await owedRes.json()).owed} USDC`;
    if (stakeRes.ok) el.stakeAmount.textContent = `${(await stakeRes.json()).stake} USDC`;
    if (repRes.ok) renderTrackRecord(await repRes.json());
    refreshActivityHeatmap();
  } catch (err) {
    log(`Could not refresh earnings/stake: ${err.message}`);
  }
}

function renderTrackRecord({ matched, total, matchRatio }) {
  if (total === 0) {
    el.trackRecordSummary.textContent = 'No answers yet — this fills in once you start answering.';
    return;
  }
  const pct = Math.round(matchRatio * 100);
  el.trackRecordSummary.textContent = `${matched}/${total} answers matched consensus (${pct}%)`;
}

// --- Withdraw memo validation (issue #478) --------------------------------
// The payout-address field invites exchange deposit addresses, and most
// exchanges credit deposits by memo — a withdraw_to() without the required
// memo can strand the whole accrued balance. The single optional memo input
// accepts either shape Stellar allows on a classic transaction:
//   - all-digit input → MEMO_ID (what an exchange's numeric deposit tag
//     maps to on Stellar), validated to fit a u64;
//   - anything else  → MEMO_TEXT, validated to fit the 28-byte limit.
// Anything else is rejected here, before the transaction is built or signed.

const U64_MAX = 18446744073709551615n;
const TEXT_MEMO_MAX_BYTES = 28; // Stellar's memo.text byte limit

function parseWithdrawMemo(raw) {
  if (/^\d+$/.test(raw)) {
    const id = BigInt(raw);
    if (id > U64_MAX) throw new Error('memo id must fit in a u64 (0 – 18446744073709551615)');
    return { type: 'id', value: id.toString() };
  }
  const bytes = new TextEncoder().encode(raw).length;
  if (bytes > TEXT_MEMO_MAX_BYTES) {
    throw new Error(`memo text must be ${TEXT_MEMO_MAX_BYTES} bytes or fewer (entered ${bytes})`);
  }
  return { type: 'text', value: raw };
}

el.btnWithdraw.addEventListener('click', async () => {
  el.btnWithdraw.disabled = true;
  try {
    // Optional — leave blank to withdraw to your own address (the common
    // case). Fill it in to route the payout elsewhere (an exchange deposit
    // address, a cold wallet) without ever holding the funds at the signing
    // key first. Exchange deposit addresses usually require the memo below
    // to credit the deposit — see the helper copy next to the input.
    const beneficiary = el.withdrawBeneficiaryInput.value.trim();
    if (beneficiary && !StrKey.isValidEd25519PublicKey(beneficiary)) {
      throw new Error('payout address is not a valid Stellar public key');
    }

    // Optional memo (issue #478): validated up front, before any network
    // call or signing. A memo without a payout address has no destination
    // to attribute, so reject it rather than silently dropping it.
    const memoRaw = (el.withdrawMemoInput?.value || '').trim();
    const memo = memoRaw ? parseWithdrawMemo(memoRaw) : undefined;
    if (memo && !beneficiary) {
      throw new Error('a withdraw memo needs a payout address — add one, or clear the memo');
    }

    const owedRes = await fetch(`${BACKEND_URL}/workers/${state.address}/owed`);
    if (!owedRes.ok) throw new Error(`could not look up accrued balance: ${owedRes.status}`);
    const { owedStroops } = await owedRes.json();
    if (BigInt(owedStroops) <= 0n) throw new Error('nothing accrued to withdraw yet');

    // #682: for a payout to another address, check it can receive USDC and
    // get an explicit confirmation before any signature prompt. Own-address
    // withdrawals keep the one-click flow.
    if (beneficiary && beneficiary !== state.address) {
      await assertCanReceiveUsdc(beneficiary);
      const confirmed = await confirmWithdraw({ amountStroops: owedStroops, beneficiary, memo: memoRaw });
      if (!confirmed) {
        log('Withdraw cancelled — nothing was signed.');
        return;
      }
    }

    log('Building withdraw transaction…');
    const xdr = beneficiary
      ? await buildWithdrawToXdr(state.address, beneficiary, owedStroops, memo)
      : await buildWithdrawXdr(state.address, owedStroops);
    const { signedTxXdr } = await state.activeWallet.signTransaction(xdr, {
      address: state.address,
      networkPassphrase: Networks.TESTNET,
    });
    assertSignedBy(signedTxXdr, state.address, Networks.TESTNET); // #680
    const res = await fetch(`${BACKEND_URL}/sponsor/withdraw`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        xdr: signedTxXdr,
        workerAddress: state.address,
        amountStroops: owedStroops,
        ...(beneficiary ? { beneficiaryAddress: beneficiary } : {}),
      }),
    });
    if (!res.ok) throw new Error((await res.json()).error || `withdraw failed: ${res.status}`);
    const { hash } = await res.json();
    log(beneficiary ? `Withdrew accrued earnings to ${beneficiary} (tx ${hash})` : `Withdrew accrued earnings (tx ${hash})`);
    await refreshEarnings();
  } catch (err) {
    log(`Withdraw failed: ${err.message}`);
  } finally {
    el.btnWithdraw.disabled = false;
  }
});

// Issue #22: offers to auto-relay the anchor's requested on-chain transfer
// (a withdraw_to() call carrying the anchor's memo) through the same
// sponsor fee-bump relay btnWithdraw already uses, instead of only ever
// showing manual "send this yourself" instructions. anchor.js falls back to
// the manual instructions if this throws or isn't confident it has what it
// needs.
async function autoRelayWithdrawal({ amount, beneficiary, memo }) {
  const amountStroops = stroopsFromUsdcInput(String(amount));
  log(`Building withdraw_to() transaction for ${amount} USDC to the anchor…`);
  const xdr = await buildWithdrawToXdr(state.address, beneficiary, amountStroops, memo);
  const { signedTxXdr } = await state.activeWallet.signTransaction(xdr, {
    address: state.address,
    networkPassphrase: Networks.TESTNET,
  });
  const token = await ensureSession();
  const res = await fetch(`${BACKEND_URL}/sponsor/withdraw`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      xdr: signedTxXdr,
      workerAddress: state.address,
      amountStroops: amountStroops.toString(),
      beneficiaryAddress: beneficiary,
      token,
    }),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `withdraw relay failed: ${res.status}`);
  await refreshEarnings();
}

initBankWithdraw({
  button: el.btnWithdrawBank,
  status: el.bankWithdrawStatus,
  getAddress: () => state.address,
  getWallet: () => state.activeWallet,
  getArbiterSessionToken: ensureSession,
  networkPassphrase: Networks.TESTNET,
  assetCode: USDC_ASSET_CODE,
  autoRelayWithdrawal,
});

el.stakeForm.addEventListener('submit', async (evt) => {
  evt.preventDefault();
  el.btnStake.disabled = true;
  try {
    const amountStroops = stroopsFromUsdcInput(el.stakeInput.value);
    log(`Building stake transaction for ${el.stakeInput.value} USDC…`);
    const xdr = await buildStakeXdr(state.address, amountStroops);
    const { signedTxXdr } = await state.activeWallet.signTransaction(xdr, {
      address: state.address,
      networkPassphrase: Networks.TESTNET,
    });
    assertSignedBy(signedTxXdr, state.address, Networks.TESTNET); // #680
    const res = await fetch(`${BACKEND_URL}/sponsor/stake`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ xdr: signedTxXdr, workerAddress: state.address, amountStroops: amountStroops.toString() }),
    });
    if (!res.ok) throw new Error((await res.json()).error || `stake failed: ${res.status}`);
    const { hash } = await res.json();
    log(`Staked (tx ${hash})`);
    el.stakeInput.value = '';
    await refreshEarnings();
  } catch (err) {
    log(`Stake failed: ${err.message}`);
  } finally {
    el.btnStake.disabled = false;
  }
});

// --- Push notifications ---------------------------------------------------
// Supplements the SSE tab connection for workers who want to be notified of
// longer-timeout questions without babysitting the page. Never required —
// the console works identically without it, just tab-open-only.

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch((err) => {
    log(`Service worker registration failed (push notifications unavailable): ${err.message}`);
  });
  navigator.serviceWorker
    .register('/sw.js')
    .then(restorePushUiState)
    .catch((err) => {
      log(`Service worker registration failed (push notifications unavailable): ${err.message}`);
    });
}

// Issue #21: a page reload used to always show the HTML default "Off" status
// even when this browser already held an active push subscription (and the
// backend likely still had it on file) — the only way to find out was to
// click "Enable" again. This checks for an existing subscription up front
// and reflects it immediately, without a permission prompt or a redundant
// subscribe/POST call.
async function restorePushUiState() {
  if (!el.btnEnablePush || !('PushManager' in window)) return;
  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (!subscription) return; // never subscribed on this browser — leave the default "Off" state
    el.pushStatus.textContent = 'On — you may get notified for longer-timeout questions.';
    el.btnEnablePush.textContent = 'Enabled';
    el.btnEnablePush.disabled = true;
  } catch (err) {
    // Best-effort — leave whatever the default state already is rather than
    // surfacing this as a user-facing error.
  }
}

if (el.btnEnablePush) {
  el.btnEnablePush.addEventListener('click', async () => {
    if (!state.address) return;
    el.btnEnablePush.disabled = true;
    try {
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
        throw new Error('push notifications are not supported in this browser');
      }

      const keyRes = await fetch(`${BACKEND_URL}/push/vapid-public-key`);
      if (!keyRes.ok) throw new Error('this server has not configured push notifications');
      const { publicKey } = await keyRes.json();

      const permission = await Notification.requestPermission();
      if (permission !== 'granted') throw new Error('notification permission was not granted');

      // Backend now requires proof of address control here too, same as
      // Backend requires proof of address control here too, same as
      // answering a question — a subscription silently redirects this
      // worker's notifications, so it can't be left open to anyone who
      // just knows the address.
      const token = await ensureSession();

      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });

      const res = await fetch(`${BACKEND_URL}/workers/${state.address}/push-subscribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscription: subscription.toJSON(), categories: selectedCategories(), dnd: dndPayload(dndPrefs), token }),
      });
      if (!res.ok) throw new Error((await res.json()).error || `subscribe failed: ${res.status}`);

      state.pushSubscription = subscription;
      el.pushStatus.textContent = 'On — you may get notified for longer-timeout questions.';
      el.btnEnablePush.textContent = 'Enabled';
      log('Push notifications enabled.');
    } catch (err) {
      log(`Could not enable push notifications: ${err.message}`);
      el.pushStatus.textContent = `Off — ${err.message}`;
    } finally {
      el.btnEnablePush.disabled = false;
    }
  });
}

// --- New-question alerts: sound / vibration (issue #64) -----------------
// Opt-in only: the default is silent so nobody answering back-to-back
// express-tier questions gets an unexpected beep. Persisted with the same
// localStorage pattern localWallet.js uses, under its own key.

const ALERT_PREFS_KEY = 'arbiter.alertPrefs';
const VIBRATION_PATTERNS = { short: [150], long: [300, 100, 300] };
const SOUND_TONES = { beep: [880], chime: [660, 990] };
let audioCtx = null;

function loadJson(key, fallback) {
  try {
    return { ...fallback, ...JSON.parse(localStorage.getItem(key) || '{}') };
  } catch {
    return fallback;
  }
}

function saveJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage blocked (private mode etc.) — preference just won't persist
  }
}

const alertPrefs = loadJson(ALERT_PREFS_KEY, { sound: 'off', volume: 0.5, vibrate: 'off' });
el.alertSound.value = alertPrefs.sound;
el.alertVolume.value = String(alertPrefs.volume);
el.alertVibrate.value = alertPrefs.vibrate;

for (const input of [el.alertSound, el.alertVolume, el.alertVibrate]) {
  input.addEventListener('change', () => {
    alertPrefs.sound = el.alertSound.value;
    alertPrefs.volume = Number(el.alertVolume.value);
    alertPrefs.vibrate = el.alertVibrate.value;
    saveJson(ALERT_PREFS_KEY, alertPrefs);
  });
}

function playAlertSound() {
  const tones = SOUND_TONES[alertPrefs.sound];
  if (!tones) return;
  try {
    audioCtx ||= new AudioContext();
    let t = audioCtx.currentTime;
    for (const freq of tones) {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(alertPrefs.volume, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(t);
      osc.stop(t + 0.2);
      t += 0.22;
    }
  } catch {
    // autoplay blocked or Web Audio unsupported — silently skip
  }
}

function vibrateAlert() {
  const pattern = VIBRATION_PATTERNS[alertPrefs.vibrate];
  if (pattern && 'vibrate' in navigator) navigator.vibrate(pattern);
}

el.btnAlertTest.addEventListener('click', () => {
  playAlertSound();
  vibrateAlert();
});

// --- Desktop notifications for a backgrounded tab (issue #65) ---------------
// Reuses whatever permission the push flow already obtained — never asks on
// its own. Uses the same `question-<id>` tag sw.js gives push notifications,
// so if both fire for one question the browser replaces rather than stacks.

function showDesktopNotification({ questionId, question }) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  if (document.visibilityState === 'visible') return;
  try {
    const n = new Notification('Arbiter — new question', { body: question, tag: `question-${questionId}` });
    n.onclick = () => {
      window.focus();
      n.close();
    };
  } catch {
    // some mobile browsers only allow notifications via the service worker
  }
}

function alertNewQuestion(q) {
  if (inDndWindow(dndPrefs)) return;
  playAlertSound();
  vibrateAlert();
  showDesktopNotification(q);
}

// --- Do-not-disturb hours (issue #66) ----------------------------------------
// Entered in local time; dnd.js sends the local window plus its IANA zone so a
// DST change can't shift the stored window. The same window also silences the
// in-tab alerts above. Saving re-sends the existing push subscription so the
// window stays editable after the initial subscribe.

const DND_PREFS_KEY = 'arbiter.dndPrefs';
const dndPrefs = loadJson(DND_PREFS_KEY, { enabled: false, start: '00:00', end: '07:00' });
el.dndEnabled.checked = dndPrefs.enabled;
el.dndStart.value = dndPrefs.start;
el.dndEnd.value = dndPrefs.end;

// #667: mark the time inputs invalid (and point them at the status line)
// when the window is zero-length, so screen readers hear why Save failed.
function syncDndValidity() {
  const invalid = el.dndEnabled.checked && (el.dndStart.value || '00:00') === (el.dndEnd.value || '07:00');
  for (const input of [el.dndStart, el.dndEnd]) {
    input.setAttribute('aria-invalid', String(invalid));
    if (invalid) input.setAttribute('aria-describedby', 'dnd-status');
    else input.removeAttribute('aria-describedby');
  }
}
el.btnDndSave.addEventListener('click', syncDndValidity);
for (const input of [el.dndStart, el.dndEnd, el.dndEnabled]) input.addEventListener('change', syncDndValidity);

el.btnDndSave.addEventListener('click', async () => {
  const start = el.dndStart.value || '00:00';
  const end = el.dndEnd.value || '07:00';
  if (el.dndEnabled.checked && start === end) {
    // inDndWindow() can never match a zero-length window.
    el.dndStatus.textContent = t('dnd.sameTimes');
    return;
  }
  dndPrefs.enabled = el.dndEnabled.checked;
  dndPrefs.start = start;
  dndPrefs.end = end;
  saveJson(DND_PREFS_KEY, dndPrefs);
  el.dndStatus.textContent = t('dnd.savedLocal');

  if (!state.pushSubscription || !state.address) return;
  el.btnDndSave.disabled = true;
  try {
    const token = await ensureSession();
    const res = await fetch(`${BACKEND_URL}/workers/${state.address}/push-subscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subscription: state.pushSubscription.toJSON(), categories: selectedCategories(), dnd: dndPayload(dndPrefs), token }),
    });
    if (!res.ok) throw new Error((await res.json()).error || `update failed: ${res.status}`);
    el.dndStatus.textContent = t('dnd.savedPush');
  } catch (err) {
    el.dndStatus.textContent = t('dnd.pushFailed', { error: err.message });
  } finally {
    el.btnDndSave.disabled = false;
  }
});

// --- Earnings activity heatmap (issue #67) -----------------------------------
// GitHub-contributions style: one cell per day, columns are weeks. Needs
// GET /workers/:address/activity?days=N returning
// { days: [{ date: 'YYYY-MM-DD', answers, matched }] } from per-answer
// timestamps — cumulative rep: counters can't produce it. Days the backend
// doesn't list are rendered as zero, never interpolated.

const ACTIVITY_WEEKS = 26;

function isoDate(d) {
  // Match the backend's UTC day buckets (dayKey uses toISOString) (#592).
  return d.toISOString().slice(0, 10);
}

function renderActivityHeatmap(days) {
  const byDate = new Map(days.map((d) => [d.date, d]));
  const max = Math.max(1, ...days.map((d) => d.answers || 0));
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  start.setUTCDate(start.getUTCDate() - start.getUTCDay() - (ACTIVITY_WEEKS - 1) * 7); // align to a Sunday (UTC)

  const cells = [];
  const todayKey = isoDate(new Date());
  for (const d = new Date(start); isoDate(d) <= todayKey; d.setUTCDate(d.getUTCDate() + 1)) {
    const key = isoDate(d);
    const entry = byDate.get(key);
    const answers = entry ? entry.answers || 0 : 0;
    const cell = document.createElement('div');
    cell.className = 'activity-cell';
    cell.dataset.level = answers === 0 ? '0' : String(Math.min(4, Math.ceil((answers / max) * 4)));
    cell.title = entry
      ? t('heatmap.cellMatched', { date: key, answers: t('heatmap.answers', { n: answers }), matched: entry.matched || 0 })
      : t('heatmap.cell', { date: key, answers: t('heatmap.answers', { n: answers }) });
    cells.push(cell);
  }
  el.activityGrid.replaceChildren(...cells);
  const total = days.reduce((sum, d) => sum + (d.answers || 0), 0);
  el.activityStatus.textContent = t('heatmap.total', { answers: t('heatmap.answers', { n: total }), weeks: ACTIVITY_WEEKS });
}

// #675: the DnD Save button is translated here (and on locale change).
function translateDndSave() {
  if (el.btnDndSave) el.btnDndSave.textContent = t('dnd.save');
}
translateDndSave();
onLocaleChange(translateDndSave);

async function refreshActivityHeatmap() {
  try {
    const res = await fetch(`${BACKEND_URL}/workers/${state.address}/analytics?days=${ACTIVITY_WEEKS * 7 + 6}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { daily } = await res.json();
    const days = Array.isArray(daily)
      ? daily.map((d) => ({ date: d.date, answers: d.answered || 0, matched: d.matched || 0 }))
      : [];
    renderActivityHeatmap(days);
  } catch {
    el.activityGrid.replaceChildren();
    el.activityStatus.textContent = 'Activity history is not available from this server yet.';
  }
}
