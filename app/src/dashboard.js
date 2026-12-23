import { openSecureLocalWallet } from './localWallet.js';
import { createWalletKit, wireConnectButtons } from './wallet.js';
import { subscribeQuestionStatus } from './statusChannel.js';
import { initI18n, onLocaleChange, t, formatUsdc, formatNumber, formatSeconds } from './i18n.js';
import { renderMarkdown } from './markdown.js';
import { describeStatus } from './questionStatus.js';
import { renderFencedCode } from './codeBlocks.js';
import { createStarButton } from './starredQuestions.js';
import { createNotificationCenter } from './notifications.js';
import { ensureSession as ensureSharedSession } from './session.js';
import { startTour } from './tour.js';
import { initSupportChat, setSupportWallet } from './support.js';
import { initErrorReporting } from './errorReporting.js';
import { initSessionReplay } from './sessionReplay.js';

// Client-side telemetry (issues #106/#107) — no-op unless configured;
// PII stays out via errorReporting.js's scrubbers and sessionReplay.js's
// block/mask selector lists.
initErrorReporting('dashboard');
initSessionReplay({ page: 'dashboard' });

const BACKEND_URL = import.meta.env.VITE_BACKEND_URL || 'http://localhost:4000';

// See wallet.js for the module list and the connect/quick-start button
// wiring shared with main.js (issue #19).
const kit = createWalletKit();

const el = {
  connect: document.getElementById('panel-connect'),
  dashboard: document.getElementById('panel-dashboard'),
  btnConnect: document.getElementById('btn-connect'),
  btnQuickStart: document.getElementById('btn-quick-start'),
  btnRefresh: document.getElementById('btn-refresh'),
  btnExportCsv: document.getElementById('btn-export-csv'),
  btnExportJson: document.getElementById('btn-export-json'),
  payerAddress: document.getElementById('payer-address'),
  statSpend: document.getElementById('stat-spend'),
  statCount: document.getElementById('stat-count'),
  statSuccess: document.getElementById('stat-success'),
  spendCalendarGrid: document.getElementById('spend-calendar-grid'),
  spendCalendarTotal: document.getElementById('spend-calendar-total'),
  questionList: document.getElementById('question-list'),
  questionSearch: document.getElementById('question-search'),
  questionStatus: document.getElementById('question-status'),
  log: document.getElementById('log'),
  liveStatus: document.getElementById('live-status'),
  accountSwitcher: document.getElementById('account-switcher'),
  accountSelect: document.getElementById('account-select'),
  btnAddWallet: document.getElementById('btn-add-wallet'),
  btnDisconnect: document.getElementById('btn-disconnect'), // #681
};

initI18n();

const headerEl = document.querySelector('header');
const notify = headerEl
  ? createNotificationCenter({ mount: headerEl, storageKey: 'arbiter-dashboard-notifications' })
  : () => {};

const state = {
  identities: new Map(),
  address: null,
  activeWallet: null,
  sessionToken: null,
  sessionExpiresAt: 0,
  channel: null,
  lastData: null,
  starredOnly: false,
  // questionId -> <li>, so a pushed status change patches one row in place.
  items: new Map(),
  // questionId -> last rendered data and a signature for the visible row.
  itemSnapshots: new Map(),
  get identity() {
    return this.identities.get(this.address) || null;
  },
  // questionId -> setInterval handle for that row's cancel countdown. Kept
  // here (not on the <li>) so render() can clear every live countdown before
  // identity changes or a row is replaced.
  countdowns: new Map(),
};

function log(message) {
  const li = document.createElement('li');
  li.textContent = `[${new Date().toLocaleTimeString()}] ${message}`;
  el.log.prepend(li);
  notify(message);
}

function setConnectButtonsBusy(busy) {
  if (el.btnConnect) el.btnConnect.disabled = busy;
  if (el.btnQuickStart) el.btnQuickStart.disabled = busy;
}

/** Proves control of this address once, same primitive as the worker
 * console's ensureSession() — these questions/balance are only readable
 * with a valid session now, not by anyone who just knows the address. */
async function ensureSession() {
  return ensureSharedSession({
    address: state.address,
    activeWallet: state.activeWallet,
    sessionToken: state.sessionToken,
    sessionExpiresAt: state.sessionExpiresAt,
    onSession: ({ token, expiresAt }) => {
      state.sessionToken = token;
      state.sessionExpiresAt = expiresAt;
      if (state.identity) {
        state.identity.sessionToken = token;
        state.identity.sessionExpiresAt = expiresAt;
      }
    },
    log,
    role: 'payers',
    provingMessage: t('dash.proving'),
    establishedMessage: t('dash.session'),
  });
}

// Module list + button wiring live in wallet.js, shared with main.js
// (issue #19). Quick-start button is wired explicitly below with
// openSecureLocalWallet() so legacy plaintext secrets in localStorage are
// migrated into the hardened worker store (issue #195).
wireConnectButtons({
  kit,
  connectButton: el.btnConnect,
  quickStartButton: null,
  onActivated: activate,
  onError: log,
});

el.btnQuickStart.addEventListener('click', async () => {
  setConnectButtonsBusy(true);
  try {
    const localWallet = await openSecureLocalWallet();
    const { address } = await localWallet.getAddress();
    await activate(localWallet, address);
  } catch (err) {
    setConnectButtonsBusy(false);
    log(t('log.quickStartFailed', { error: err.message }));
  }
});

async function activate(wallet, address, opts = {}) {
  const walletId = typeof opts === 'string' ? opts : opts?.walletId || null;
  state.activeWallet = wallet;
  const existing = state.identities.get(address);
  if (existing) Object.assign(existing, { wallet, walletId });
  else state.identities.set(address, { address, wallet, walletId, sessionToken: null, sessionExpiresAt: 0 });
  el.btnDisconnect?.classList.remove('hidden');
  await switchIdentity(address, wallet);
}

async function switchIdentity(address, wallet = null) {
  state.address = address;
  const identity = state.identity;
  if (wallet) state.activeWallet = wallet;
  else if (identity?.wallet) state.activeWallet = identity.wallet;
  if (identity?.walletId) kit.setWallet(identity.walletId);
  state.sessionToken = identity?.sessionToken || null;
  state.sessionExpiresAt = identity?.sessionExpiresAt || 0;
  el.payerAddress.textContent = address;
  el.connect.classList.add('hidden');
  el.dashboard.classList.remove('hidden');
  if (el.accountSelect && el.accountSwitcher && state.identities.size > 0) {
    el.accountSelect.innerHTML = '';
    for (const addr of state.identities.keys()) {
      const option = document.createElement('option');
      option.value = addr;
      option.textContent = `${addr.slice(0, 6)}…${addr.slice(-4)}`;
      option.selected = addr === address;
      el.accountSelect.append(option);
    }
    el.accountSwitcher.classList.remove('hidden');
  }
  log(`Connected ${address}`);
  setSupportWallet(address);
  // #673: never show the previous wallet's questions, spend or countdowns
  // under the new address while its snapshot loads (or if signing fails).
  clearCountdowns();
  state.lastData = null;
  state.items.clear();
  state.itemSnapshots.clear();
  const loading = document.createElement('li');
  loading.className = 'muted small';
  loading.textContent = t('dash.loading');
  el.questionList.replaceChildren(loading);
  for (const stat of document.querySelectorAll('#panel-dashboard [id^="stat-"]')) stat.textContent = '—';
  startLiveUpdates(); // fetches the initial snapshot
  setConnectButtonsBusy(false);
}

el.accountSelect?.addEventListener('change', () => switchIdentity(el.accountSelect.value));
el.btnAddWallet?.addEventListener('click', () => el.btnConnect.click());
// #674: "+ Add wallet" from the catalog.
function translateAddWallet() {
  if (el.btnAddWallet) el.btnAddWallet.textContent = t('dash.addWallet');
}
translateAddWallet();
onLocaleChange(translateAddWallet);

// Live updates (issue #6): polling via statusChannel.js, which re-fetches the
// snapshot on an interval, on tab refocus, and on Refresh.
function startLiveUpdates() {
  state.channel?.close();
  // Drop the previous address's snapshot so its figures never show under the
  // new one (issue #672).
  state.lastData = null;
  showLoadingState();
  const channel = subscribeQuestionStatus({
    backendUrl: BACKEND_URL,
    address: state.address,
    getToken: ensureSession,
    onSnapshot: (data) => {
      render(data);
      log(`Loaded ${t('dash.questions', { n: data.questions.length })} — ${formatNumber(data.totalTracked)} tracked in total.`);
    },
    onConnection: (connected) => {
      el.liveStatus.textContent = t(connected ? 'dash.live' : 'dash.reconnecting');
    },
  });
  state.channel = channel;
  channel.ready.catch((err) => {
    log(`Could not load questions: ${err.message}`);
    // Polling keeps retrying in the background; only surface the failure while
    // nothing has loaded, and never for a channel we've since replaced.
    if (state.channel === channel && !state.lastData) showLoadError(err);
  });
}

// Before the first snapshot: placeholders for the stats, a loading message in
// the list, and aria-busy so screen readers don't announce a fake empty state.
function showLoadingState() {
  el.statSpend.textContent = '—';
  el.statCount.textContent = '—';
  el.statSuccess.textContent = '—';
  if (el.spendCalendarGrid && el.spendCalendarTotal) {
    el.spendCalendarGrid.replaceChildren();
    el.spendCalendarTotal.textContent = '';
  }
  showListMessage(t('dash.loading'), { busy: true });
}

function showLoadError(err) {
  showListMessage(t('dash.loadFailed', { error: err.message }), { retry: true });
}

// Shared by the loading and error states: a single message item in the list,
// optionally followed by a Retry button that re-runs the snapshot fetch.
function showListMessage(message, { busy = false, retry = false } = {}) {
  clearCountdowns();
  state.items.clear();
  el.questionList.setAttribute('aria-busy', String(busy));
  el.questionList.replaceChildren();
  const li = document.createElement('li');
  li.className = 'muted small';
  li.textContent = message;
  if (retry) {
    const btnRetry = document.createElement('button');
    btnRetry.type = 'button';
    btnRetry.className = 'secondary';
    btnRetry.textContent = t('dash.retry');
    btnRetry.addEventListener('click', retryLoad);
    li.append(' ', btnRetry);
  }
  el.questionList.append(li);
}

async function retryLoad() {
  const channel = state.channel;
  if (!channel) return;
  showListMessage(t('dash.loading'), { busy: true });
  try {
    await channel.resync();
  } catch (err) {
    if (state.channel === channel && !state.lastData) showLoadError(err);
  }
}

// #681: end the in-memory session without a reload. Stops polling, forgets
// every identity's session token and wallet, clears the rendered questions
// and spend, and shows the connect panel again. A quick-start key stays in
// this browser.
async function disconnectWallet() {
  state.channel?.close();
  state.channel = null;
  clearCountdowns();
  try {
    if (typeof kit.disconnect === 'function') await kit.disconnect();
  } catch {
    // Not every wallet module supports disconnect.
  }
  state.identities.clear();
  Object.assign(state, { address: null, activeWallet: null, sessionToken: null, sessionExpiresAt: 0, lastData: null });
  state.items.clear();
  el.payerAddress.textContent = '';
  el.questionList.replaceChildren();
  for (const stat of document.querySelectorAll('#panel-dashboard [id^="stat-"]')) stat.textContent = '—';
  el.dashboard.classList.add('hidden');
  el.accountSwitcher?.classList.add('hidden');
  el.btnDisconnect?.classList.add('hidden');
  el.connect.classList.remove('hidden');
  setConnectButtonsBusy(false);
  log('Disconnected.');
}

el.btnDisconnect?.addEventListener('click', disconnectWallet);

el.btnRefresh.addEventListener('click', async () => {
  if (!state.channel) return;
  el.btnRefresh.disabled = true;
  try {
    // resync() fetches the snapshot once and renders it via onSnapshot.
    await state.channel.resync();
  } catch (err) {
    log(t('dash.loadFailed', { error: err.message }));
  } finally {
    el.btnRefresh.disabled = false;
  }
});

onLocaleChange(() => {
  for (const snapshot of state.itemSnapshots.values()) snapshot.signature = null;
  if (state.lastData) render(state.lastData);
});

// Clear countdowns when an identity changes or the associated row is removed.
function clearCountdowns() {
  for (const handle of state.countdowns.values()) clearInterval(handle);
  state.countdowns.clear();
}

function clearCountdown(questionId) {
  const handle = state.countdowns.get(questionId);
  if (handle) clearInterval(handle);
  state.countdowns.delete(questionId);
}

function render(data) {
  state.lastData = data;
  el.statSpend.textContent = formatUsdc(data.totalSpend);
  el.statCount.textContent = formatNumber(data.totalTracked);
  el.statSuccess.textContent = data.successRate === null ? '—' : formatNumber(data.successRate, { style: 'percent' });
  if (el.spendCalendarGrid && el.spendCalendarTotal) {
    renderSpendCalendar(data.questions || [], data.totalSpend);
  }
  renderQuestionList();
}

function renderQuestionList() {
  const data = state.lastData;
  if (!data) return;
  clearCountdowns();
  el.questionList.setAttribute('aria-busy', 'false');
  el.questionList.innerHTML = '';
  state.items.clear();
  if (data.questions.length === 0) {
    const li = document.createElement('li');
    li.className = 'muted small';
    li.textContent = t('dash.empty');
    li.textContent = t('dash.none');
    el.questionList.appendChild(li);
    return;
  }
  const emptyLabel = t(questions.length ? 'dash.none' : 'dash.empty');
  if (emptyItem.textContent !== emptyLabel) emptyItem.textContent = emptyLabel;
  if (emptyItem.hidden !== (questions.length > 0)) emptyItem.hidden = questions.length > 0;

  const nextIds = new Set(questions.map((q) => q.questionId));
  for (const [questionId, item] of state.items) {
    if (nextIds.has(questionId)) continue;
    clearCountdown(questionId);
    state.itemSnapshots.delete(questionId);
    item.remove();
    state.items.delete(questionId);
  }

  questions.forEach((q, index) => {
    const signature = JSON.stringify(q);
    const snapshot = state.itemSnapshots.get(q.questionId);
    let item = state.items.get(q.questionId);
    if (!item || snapshot?.signature !== signature) {
      const active = item && item.contains(document.activeElement) ? document.activeElement : null;
      const focusSelector = active?.classList.contains('star-toggle')
        ? '.star-toggle'
        : active?.closest('.cancel-controls')
          ? '.cancel-controls button'
          : null;
      if (item) clearCountdown(q.questionId);
      const replacement = renderQuestionItem(q);
      if (item) {
        item.replaceWith(replacement);
        if (focusSelector) replacement.querySelector(focusSelector)?.focus();
        if (snapshot && snapshot.status !== q.status) {
          const { label } = describeStatus(q, t);
          const question = q.question || q.questionId;
          document.getElementById('question-announcement').textContent = `${question}: ${label}`;
        }
      } else {
        el.questionList.append(replacement);
      }
      item = replacement;
      state.items.set(q.questionId, item);
      state.itemSnapshots.set(q.questionId, { status: q.status, signature });
    }

    const rowIndex = index + 1;
    const rowAtIndex = el.questionList.children[rowIndex];
    if (rowAtIndex !== item) el.questionList.insertBefore(item, rowAtIndex || null);
  });
}

// Intensity floor for the spend calendar. A flat floor (e.g. 0.12) makes a
// tiny real spend (say 0.01 USDC against a 1000 USDC max) render almost
// identically to a much larger one near the floor, so the calendar visually
// overstates small days. Instead we scale on a log curve so small spends
// stay distinguishable from each other while still being visible, and only
// fall back to a small floor for a genuinely zero day.
const SPEND_INTENSITY_FLOOR = 0.06;

function spendIntensity(amount, max) {
  if (!Number.isFinite(amount) || amount <= 0) return SPEND_INTENSITY_FLOOR;
  if (!Number.isFinite(max) || max <= 0) return SPEND_INTENSITY_FLOOR;
  const ratio = Math.min(amount / max, 1);
  // log1p keeps small ratios from collapsing onto the floor: 0.001 -> ~0.14,
  // 0.01 -> ~0.29, 0.1 -> ~0.55, 1 -> 1, so a tiny spend no longer reads the
  // same as a much larger one near the floor.
  const scaled = Math.log1p(ratio * 9) / Math.log1p(9);
  return Math.max(SPEND_INTENSITY_FLOOR, scaled);
}

function renderSpendCalendar(questions, totalSpend) {
  const daily = new Map();
  for (const question of questions) {
    const dateValue = question.createdAt || question.created_at || question.timestamp;
    const date = dateValue ? new Date(dateValue) : null;
    const amount = Number(question.amount || 0);
    if (!date || Number.isNaN(date.valueOf()) || !Number.isFinite(amount)) continue;
    const day = date.toISOString().slice(0, 10);
    daily.set(day, (daily.get(day) || 0) + amount);
  }
  const entries = [...daily.entries()].sort(([left], [right]) => left.localeCompare(right)).slice(-84);
  const max = Math.max(...entries.map(([, amount]) => amount), 1);
  el.spendCalendarGrid.replaceChildren();
  for (const [day, amount] of entries) {
    const cell = document.createElement('div');
    cell.className = 'spend-calendar-cell';
    cell.style.setProperty('--spend-intensity', String(spendIntensity(amount, max)));
    cell.setAttribute('role', 'listitem');
    cell.title = `${day}: ${amount.toFixed(2)} USDC`;
    cell.setAttribute('aria-label', cell.title);
    cell.textContent = day.slice(8);
    el.spendCalendarGrid.append(cell);
  }
  if (!entries.length) el.spendCalendarGrid.textContent = 'No dated question records are available yet.';
  el.spendCalendarTotal.textContent = `${Number(totalSpend || 0).toFixed(2)} USDC total`;
}

function renderQuestionItem(q) {
  const li = document.createElement('li');
  li.className = 'question-item';

  const row = document.createElement('div');
  row.className = 'row';

  const left = document.createElement('div');
  const qText = document.createElement('p');
  qText.className = 'q-text';
  // This renderer only creates DOM nodes and assigns textContent to untrusted
  // text. Fenced code is tokenised into isolated safe spans; raw HTML is never
  // interpreted.
  renderFencedCode(qText, q.question || q.questionId);
  const qMeta = document.createElement('div');
  qMeta.className = 'q-meta';
  const parts = [q.tier, q.amount ? formatUsdc(q.amount) : null];
  if (q.status === 'settled' && q.outcome === 'resolved') parts.push(t('dash.confidence', { value: formatNumber(q.confidence) }));
  qMeta.textContent = parts.filter(Boolean).join(' · ');
  left.append(qText, qMeta);

  // Issue #20: show the actual answer a resolved question paid for, not just
  // its metadata. Own element (not folded into qMeta) so it reads as "here's
  // your answer," not another metadata fragment. Defensive against a
  // resolved-but-no-answer-field response, which shouldn't happen per the
  // backend but must not break rendering if it does.
  if (q.status === 'settled' && q.outcome === 'resolved' && q.answer) {
    const answerEl = document.createElement('p');
    answerEl.className = 'q-answer';
    const answerLabel = document.createElement('strong');
    answerLabel.textContent = t('dash.answerLabel');
    answerEl.append(answerLabel, q.answer);
    left.append(answerEl);
  }

  const badge = document.createElement('span');
  const { label, cls } = describeStatus(q, t);
  badge.className = `badge ${cls}`;
  badge.textContent = label;

  // Unstarring while "Starred only" is on should drop the row immediately.
  const star = createStarButton(state.address, q.questionId, () => {
    if (state.starredOnly) renderQuestionList();
  });

  row.append(star, left, badge);
  li.appendChild(row);

  // Issue #32: a question still inside its undo window gets a live
  // countdown and a Cancel button, mirroring the worker console's
  // setInterval-driven timer-bar pattern (main.js's startCountdown()/
  // el.timerBar) rather than inventing a second countdown UI.
  const cancellableUntil = q.cancellableUntil ?? q.cancelableUntil;
  if (q.status !== 'settled' && Number.isFinite(cancellableUntil) && cancellableUntil > Date.now()) {
    li.appendChild(renderCancelControls(q, cancellableUntil));
  }

  return li;
}

/** Renders the countdown + Cancel button for a question still inside its
 * undo window (`q.cancellableUntil`, an epoch-ms timestamp returned in the
 * GET /payers/:address/questions response for an in-progress question —
 * see issue #32 / #203). Wired to
 * POST /payers/:address/questions/:questionId/cancel, reusing the
 * existing payer session token from ensureSession(). */
function renderCancelControls(q, cancellableUntil = q.cancellableUntil ?? q.cancelableUntil) {
  const wrap = document.createElement('div');
  wrap.className = 'cancel-controls';

  const track = document.createElement('div');
  track.className = 'timer-track';
  const bar = document.createElement('div');
  bar.className = 'timer-bar';
  track.appendChild(bar);

  const label = document.createElement('p');
  label.className = 'muted small';

  const btnCancel = document.createElement('button');
  btnCancel.type = 'button';
  btnCancel.className = 'secondary';
  btnCancel.textContent = t('dash.cancel');
  // #674: each Cancel button names its question.
  btnCancel.setAttribute('aria-label', t('dash.cancelQuestion', { question: q.question ?? q.questionId }));

  wrap.append(track, label, btnCancel);

  const total = cancellableUntil - Date.now();
  let handle = null;

  function tick() {
    const remainingMs = cancellableUntil - Date.now();
    if (remainingMs <= 0) {
      clearInterval(handle);
      state.countdowns.delete(q.questionId);
      wrap.remove();
      return;
    }
    const pct = Math.max(0, Math.min(100, (remainingMs / total) * 100));
    bar.style.width = `${pct}%`;
    label.textContent = t('dash.cancelCountdown', { time: formatSeconds(Math.ceil(remainingMs / 1000)) });
  }
  tick();
  handle = setInterval(tick, 250);
  state.countdowns.set(q.questionId, handle);

  btnCancel.addEventListener('click', async () => {
    btnCancel.disabled = true;
    try {
      const token = await ensureSession();
      const res = await fetch(
        `${BACKEND_URL}/payers/${state.address}/questions/${encodeURIComponent(q.questionId)}/cancel`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token }),
        }
      );
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `unexpected status ${res.status}`);
      clearCountdown(q.questionId);
      wrap.remove();
      const li = wrap.closest('.question-item');
      if (li) {
        const badge = li.querySelector('.badge');
        if (badge) {
          badge.className = 'badge badge-refunded';
          badge.textContent = t('status.cancelled');
        }
      }
      log(`Cancelled question ${q.questionId}.`);
    } catch (err) {
      clearCountdown(q.questionId);
      btnCancel.disabled = false;
      log(`Could not cancel question ${q.questionId}: ${err.message}`);
    }
  });

  return wrap;
}

// --- First-visit walkthrough (issue #61) ----------------------------------
// Payers expect a "login"; this page is not one. Explain the read-only,
// address-keyed model and the status badges once, on first connect.
const statsRow = el.statSpend.closest('.row, .stats') || el.statSpend.parentElement;
el.connect.addEventListener(
  'click',
  () =>
    startTour('arbiter_tour_payer_seen', [
      {
        target: null,
        title: 'No account, just your address',
        text: 'This dashboard is read-only. Everything shown is rebuilt from the backend\'s job records for the connected wallet address — nothing is saved, and no account is created.',
      },
      {
        target: statsRow,
        title: 'Your totals',
        text: 'Total spend, number of questions asked, and the share that resolved successfully.',
      },
      {
        target: el.questionList,
        title: 'Status badges',
        text: '"in progress": workers are still answering. "resolved": an answer was settled and paid. "refunded": no valid answer was reached, so your payment was returned.',
      },
    ]),
  { once: true },
);

// --- Live support chat (issue #62) ----------------------------------------
initSupportChat('payer');

window.addEventListener('arbiter:usdc-precision-changed', () => {
  for (const snapshot of state.itemSnapshots.values()) snapshot.signature = null;
  if (state.lastData) render(state.lastData);
});
