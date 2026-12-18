import { truncateAddress, formatRatio } from './format.js';
import { safeGet, safeSet, safeRemove } from './storage.js';
import { snapshotViews } from './viewReset.js';

const BACKEND_URL = import.meta.env.VITE_BACKEND_URL || 'http://localhost:4000';
const TOKEN_KEY = 'arbiter-admin-token';
const DENSITY_KEY = 'arbiter-admin-density';
const LAYOUT_KEY = 'arbiter-admin-layout';

// Views each role may open. A role missing from this map (or no role system
// on the backend at all) keeps today's single-token full access.
const ROLE_VIEWS = {
  readonly: ['overview', 'transactions', 'workers', 'payers', 'pools', 'blockchain', 'fraud'],
};
let allowedViews = null; // null = unrestricted

function applyDensity(compact) {
  document.getElementById('admin-shell')?.classList.toggle('density-compact', compact);
  const toggle = document.getElementById('density-toggle');
  if (toggle) {
    toggle.classList.toggle('active', compact);
    toggle.setAttribute('aria-pressed', String(compact));
  }
}

applyDensity(safeGet(DENSITY_KEY) === 'compact');
document.getElementById('density-toggle')?.addEventListener('click', () => {
  const compact = !document.getElementById('admin-shell')?.classList.contains('density-compact');
  safeSet(DENSITY_KEY, compact ? 'compact' : 'comfortable');
  applyDensity(compact);
});

// Low-balance thresholds for the treasury / fiat-pool figures. These are the
// numbers that page someone when they dip — the whole point of the admin
// console's overview. Kept here (not inline in the HTML) so the renderers
// below can flag them consistently.
const LOW_BALANCE_USDC = 100;
const LOW_BALANCE_XLM = 50;

// Fraud-flag match-ratio cutoff. This used to be a hardcoded constant with
// no admin-facing config surface; it's now backed by localStorage (same
// pattern as DENSITY_KEY above) so an operator can tune it per-browser
// without a redeploy, while still defaulting to the original 0.5 policy.
const FRAUD_THRESHOLD_KEY = 'arbiter-admin-fraud-threshold';
const DEFAULT_FRAUD_THRESHOLD = 0.5;

function getFraudThreshold() {
  const raw = Number(safeGet(FRAUD_THRESHOLD_KEY));
  return Number.isFinite(raw) && raw >= 0 && raw <= 1 ? raw : DEFAULT_FRAUD_THRESHOLD;
}

// Every table below renders data that traces back to caller-controlled
// input somewhere upstream — a non-address workerId (no auth required,
// see workerAuth.js::requiresAuth), or the fully self-reported fields
// POST /anchor/report accepts from any session holder (status/tier/
// amount/assetCode, rendered in the KYC/Payouts views below). This is the
// admin console, holding a privileged bearer token in sessionStorage — the
// one page where an innerHTML-based stored XSS would matter most. Built
// with createElement/textContent throughout instead.
function td(text, { className, title } = {}) {
  const cell = document.createElement('td');
  if (className) cell.className = className;
  if (title !== undefined) cell.title = title;
  cell.textContent = text;
  return cell;
}

function row(cells) {
  const tr = document.createElement('tr');
  tr.append(...cells);
  return tr;
}

function emptyRow(colspan, text) {
  const cell = document.createElement('td');
  cell.colSpan = colspan;
  cell.className = 'muted small';
  cell.textContent = text;
  return row([cell]);
}

function replaceRows(tbody, rows) {
  tbody.replaceChildren(...rows);
}

// `options` follows fetch()'s own shape (method/headers/body) — passing none
// preserves every existing GET-only call site's behavior exactly.
async function fetchAdmin(path, options = {}) {
  const token = safeGet(TOKEN_KEY, 'session');
  const res = await fetch(`${BACKEND_URL}${path}`, {
    ...options,
    headers: { Authorization: `Bearer ${token}`, ...(options.headers || {}) },
  });
  if (res.status === 401) {
    safeRemove(TOKEN_KEY, 'session');
    loaded.clear();
    restoreViews(); // #453: don't leave the rejected session's data in the DOM
    showLogin('That token was rejected — try again.');
    throw new Error('unauthorized');
  }
  if (!res.ok) {
    let message = `backend returned ${res.status}`;
    try {
      const body = await res.json();
      if (body && body.error) message = body.error;
    } catch {
      // body wasn't JSON (or was empty) — fall back to the generic message.
    }
    throw new Error(message);
  }
  return res.json();
}

function showLogin(message = '') {
  document.getElementById('panel-login').classList.remove('hidden');
  document.getElementById('admin-shell').classList.add('hidden');
  document.getElementById('admin-login-status').textContent = message;
}

function showShell() {
  document.getElementById('panel-login').classList.add('hidden');
  document.getElementById('admin-shell').classList.remove('hidden');
}

// ---------------------------------------------------------------------
// Per-view renderers. Each is loaded lazily the first time its nav item
// is selected, so opening the console doesn't fire five requests at once.
// ---------------------------------------------------------------------

const loaded = new Set();
// Captured before any view renders: the markup each view starts with.
const restoreViews = snapshotViews(document, '.admin-view');

async function renderOverview() {
  const canFees = canView('fees');
  const canTreasury = canView('treasury');
  const [fees, treasury, workers, payers] = await Promise.all([
    canFees ? fetchAdmin('/admin/fees') : null,
    canTreasury ? fetchAdmin('/admin/treasury') : null,
    fetchAdmin('/admin/workers'),
    fetchAdmin('/admin/payers'),
  ]);
  document.getElementById('ov-fees').textContent = fees ? `${fees.totalFeeRevenue} USDC (${fees.resolvedCount})` : 'restricted';
  document.getElementById('ov-treasury-usdc').textContent = !treasury ? 'restricted' : treasury.configured ? `${treasury.usdcBalance}` : 'not configured';
  document.getElementById('ov-treasury-xlm').textContent = !treasury ? 'restricted' : treasury.configured ? `${treasury.xlmBalance}` : 'not configured';
  document.getElementById('ov-workers').textContent = workers.workers.length;
  document.getElementById('ov-payers').textContent = payers.payers.length;
}

// Pagination (issue #18): the backend's listTransactions({ limit, offset })
// already supports paging past the first page — this view just never
// passed offset. Only Transactions gets this treatment for now; /admin/
// workers and /admin/payers haven't been confirmed to support offset the
// same way, so don't guess at that here.
const TX_PAGE_SIZE = 100;
let txOffset = 0;

function renderTransactionRow(t) {
  const badge = document.createElement('span');
  badge.className = `badge badge-${t.status === 'settled' ? 'resolved' : 'pending'}`;
  badge.textContent = t.status || '—';
  const statusCell = document.createElement('td');
  statusCell.appendChild(badge);

  return row([
    td(truncateAddress(String(t.questionId)), { title: t.questionId }),
    td(truncateAddress(t.payer), { title: t.payer || '' }),
    td(`${formatStroopsUsdc(t.amountStroops)} USDC`),
    statusCell,
    td(t.outcome || '—'),
    td(t.createdAt ? new Date(t.createdAt).toLocaleString() : '—', { className: 'muted small' }),
  ]);
}

function updateTxLoadMoreVisibility(lastPageCount) {
  const btn = document.getElementById('btn-tx-load-more');
  if (!btn) return;
  // A page shorter than the page size means there's nothing left to page
  // through.
  btn.classList.toggle('hidden', lastPageCount < TX_PAGE_SIZE);
}

async function renderTransactions() {
  txOffset = 0;
  const tbody = document.getElementById('tx-body');
  const { transactions } = await fetchAdmin(`/admin/transactions?limit=${TX_PAGE_SIZE}&offset=0`);
  if (transactions.length === 0) {
    replaceRows(tbody, [emptyRow(6, 'No transactions yet.')]);
  } else {
    replaceRows(tbody, transactions.map(renderTransactionRow));
  }
  txOffset = transactions.length;
  updateTxLoadMoreVisibility(transactions.length);
}

async function loadMoreTransactions() {
  const btn = document.getElementById('btn-tx-load-more');
  const tbody = document.getElementById('tx-body');
  btn.disabled = true;
  try {
    const { transactions } = await fetchAdmin(`/admin/transactions?limit=${TX_PAGE_SIZE}&offset=${txOffset}`);
    // Append rather than re-rendering the whole table, so already-rendered
    // rows and scroll position aren't disturbed.
    for (const t of transactions) tbody.appendChild(renderTransactionRow(t));
    txOffset += transactions.length;
    updateTxLoadMoreVisibility(transactions.length);
  } catch (err) {
    if (err.message !== 'unauthorized') console.error('failed to load more transactions:', err);
  } finally {
    btn.disabled = false;
  }
}

document.getElementById('btn-tx-load-more')?.addEventListener('click', loadMoreTransactions);

async function renderWorkers() {
  const tbody = document.getElementById('workers-body');
  const { workers } = await fetchAdmin('/admin/workers');
  if (workers.length === 0) {
    replaceRows(tbody, [emptyRow(6, 'No workers recorded yet.')]);
    return;
  }
  replaceRows(
    tbody,
    workers.map((w) =>
      row([
        td(truncateAddress(w.workerId), { title: w.workerId }),
        td(formatRatio(w.matchRatio)),
        td(w.totalAnswers),
        td(w.established ? 'yes' : 'no'),
        td(`${w.stake} USDC`),
        td(`${w.owed} USDC`),
      ]),
    ),
  );
}

async function renderPayers() {
  const tbody = document.getElementById('payers-body');
  const { payers } = await fetchAdmin('/admin/payers');
  if (payers.length === 0) {
    replaceRows(tbody, [emptyRow(5, 'No payers recorded yet.')]);
    return;
  }
  replaceRows(
    tbody,
    payers.map((p) =>
      row([
        td(truncateAddress(p.payerAddress), { title: p.payerAddress }),
        td(`${p.totalSpend} USDC`),
        td(p.totalTracked),
        td(p.settled),
        td(formatRatio(p.successRate)),
      ]),
    ),
  );
}

async function renderFees() {
  const { resolvedCount, totalFeeRevenue } = await fetchAdmin('/admin/fees');
  document.getElementById('fees-count').textContent = resolvedCount;
  document.getElementById('fees-total').textContent = totalFeeRevenue;
}

async function renderTreasury() {
  const panel = document.getElementById('treasury-panel');
  const treasury = await fetchAdmin('/admin/treasury');
  if (!treasury.configured) {
    panel.replaceChildren();
    const note = document.createElement('p');
    note.className = 'muted small';
    note.textContent = 'PLATFORM_ADDRESS is not configured on the backend.';
    panel.appendChild(note);
    return;
  }

  const nodes = [];

  const platformLine = document.createElement('p');
  platformLine.append('Platform address: ');
  const platformAddr = document.createElement('span');
  platformAddr.title = treasury.platformAddress;
  platformAddr.textContent = truncateAddress(treasury.platformAddress);
  platformLine.appendChild(platformAddr);
  nodes.push(platformLine);

  const usdcLine = document.createElement('p');
  usdcLine.append('USDC balance: ');
  usdcLine.appendChild(
    balanceFigure(treasury.usdcBalance, { low: Number(treasury.usdcBalance) < LOW_BALANCE_USDC }),
  );
  nodes.push(usdcLine);

  const xlmLine = document.createElement('p');
  xlmLine.append('XLM balance: ');
  xlmLine.appendChild(
    balanceFigure(treasury.xlmBalance, { low: Number(treasury.xlmBalance) < LOW_BALANCE_XLM, unit: 'XLM' }),
  );
  xlmLine.append(' (network fee reserve)');
  nodes.push(xlmLine);

  const horizonNote = document.createElement('p');
  horizonNote.className = 'muted small';
  horizonNote.textContent =
    "Read live from Horizon — this is where resolve() sends its platform fee cut directly, so it's independently verifiable on-chain.";
  nodes.push(horizonNote);

  nodes.push(document.createElement('hr'));

  if (treasury.fiatPool) {
    const poolLine = document.createElement('p');
    poolLine.append('Fiat pool address: ');
    const poolAddr = document.createElement('span');
    poolAddr.title = treasury.fiatPool.address;
    poolAddr.textContent = truncateAddress(treasury.fiatPool.address);
    poolLine.appendChild(poolAddr);
    nodes.push(poolLine);

    const poolUsdcLine = document.createElement('p');
    poolUsdcLine.append('USDC balance: ');
    poolUsdcLine.appendChild(
      balanceFigure(treasury.fiatPool.usdcBalance, {
        low: Number(treasury.fiatPool.usdcBalance) < LOW_BALANCE_USDC,
      }),
    );
    nodes.push(poolUsdcLine);

    const poolNote = document.createElement('p');
    poolNote.className = 'muted small';
    poolNote.textContent =
      'Backs every API-key/Stripe question (billing.js) — watch this for low-float 503s before customers hit them.';
    nodes.push(poolNote);
  } else {
    const noPool = document.createElement('p');
    noPool.className = 'muted small';
    noPool.textContent =
      'Fiat pool not configured (FIAT_POOL_ADDRESS unset) — the API-key onramp is disabled.';
    nodes.push(noPool);
  }

  panel.replaceChildren(...nodes);
}

function renderBlockchain() {
  const panel = document.getElementById('blockchain-panel');
  const note = document.createElement('p');
  note.className = 'muted small';
  note.textContent = 'Static config this backend was started with — not a live query.';
  const backendLine = document.createElement('p');
  backendLine.append('Backend: ');
  const backendVal = document.createElement('span');
  backendVal.className = 'muted small';
  backendVal.textContent = BACKEND_URL;
  backendLine.appendChild(backendVal);
  panel.replaceChildren(note, backendLine);
}

// Inline-SVG histogram of established workers' match ratios (10 buckets of
// 10%). Colors come only from CSS classes backed by the --chart-* custom
// properties in style.css, so the chart follows the light/dark theme.
function svgEl(tag, attrs) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

function renderMatchRatioChart(container, ratios, flagBelow = 0.5) {
  const buckets = new Array(10).fill(0);
  ratios.forEach((r) => buckets[Math.min(9, Math.floor(r * 10))]++);
  const max = Math.max(1, ...buckets);
  const W = 400;
  const H = 140;
  const pad = { top: 10, bottom: 20, left: 24 };
  const plotH = H - pad.top - pad.bottom;
  const bw = (W - pad.left) / 10;

  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Worker match-ratio distribution' });
  svg.append(svgEl('line', { class: 'grid', x1: pad.left, x2: W, y1: pad.top + plotH, y2: pad.top + plotH }));
  svg.append(svgEl('line', { class: 'grid', x1: pad.left, x2: W, y1: pad.top, y2: pad.top }));
  const maxLabel = svgEl('text', { x: pad.left - 4, y: pad.top + 4, 'text-anchor': 'end' });
  maxLabel.textContent = max;
  svg.append(maxLabel);

  buckets.forEach((count, i) => {
    const h = (count / max) * plotH;
    const x = pad.left + i * bw + 2;
    const bar = svgEl('rect', {
      class: (i + 1) / 10 <= flagBelow ? 'bar flag' : 'bar',
      x,
      y: pad.top + plotH - h,
      width: bw - 4,
      height: h,
    });
    const tip = svgEl('title', {});
    tip.textContent = `${i * 10}–${(i + 1) * 10}%: ${count} worker(s)`;
    bar.append(tip);
    svg.append(bar);
    if (i % 2 === 0) {
      const label = svgEl('text', { x: x + (bw - 4) / 2, y: H - 6, 'text-anchor': 'middle' });
      label.textContent = `${i * 10}%`;
      svg.append(label);
    }
  });
  container.replaceChildren(svg);
}

let fraudWorkersCache = null;

async function renderFraud() {
  fraudWorkersCache = (await fetchAdmin('/admin/workers')).workers;
  renderFraudView();
}

function renderFraudView() {
  const tbody = document.getElementById('fraud-body');
  const thresholdInput = document.getElementById('fraud-threshold');
  thresholdInput.value = getFraudThreshold();
  thresholdInput.onchange = () => {
    const v = Number(thresholdInput.value);
    if (Number.isFinite(v) && v >= 0 && v <= 1) {
      safeSet(FRAUD_THRESHOLD_KEY, String(v));
      renderFraud();
    }
  };
  const workers = fraudWorkersCache || [];
  renderMatchRatioChart(
    document.getElementById('fraud-chart'),
    workers.filter((w) => w.established && w.matchRatio !== null).map((w) => w.matchRatio),
    getFraudThreshold(),
  );
  const flagged = fraudCandidates(workers, getFraudThreshold());
  if (flagged.length === 0) {
    replaceRows(tbody, [emptyRow(4, 'No established workers below the threshold.')]);
    return;
  }
  replaceRows(
    tbody,
    flagged.map((w) =>
      row([
        td(truncateAddress(w.workerId), { title: w.workerId }),
        td(formatRatio(w.matchRatio)),
        td(w.totalAnswers),
        td(`${w.stake} USDC`),
      ]),
    ),
  );
}

async function renderKyc() {
  const tbody = document.getElementById('kyc-body');
  const { customers } = await fetchAdmin('/admin/kyc');
  if (customers.length === 0) {
    replaceRows(tbody, [emptyRow(4, 'No self-reported KYC status yet.')]);
    return;
  }
  // status/tier are fully self-reported via POST /anchor/report by any
  // session-holding caller — the single most attacker-reachable data this
  // console renders. Never interpolated into HTML.
  replaceRows(
    tbody,
    customers.map((c) =>
      row([
        td(truncateAddress(c.address), { title: c.address }),
        td(c.status || '—'),
        td(c.tier || '—'),
        td(new Date(c.reportedAt).toLocaleString(), { className: 'muted small' }),
      ]),
    ),
  );
}

async function renderPayouts() {
  const tbody = document.getElementById('payouts-body');
  const { payouts } = await fetchAdmin('/admin/payouts');
  if (payouts.length === 0) {
    replaceRows(tbody, [emptyRow(4, 'No self-reported payouts yet.')]);
    return;
  }
  // amount/assetCode/status are also fully self-reported via POST
  // /anchor/report — same reasoning as renderKyc above.
  replaceRows(
    tbody,
    payouts.map((p) =>
      row([
        td(truncateAddress(p.address), { title: p.address }),
        td(`${p.amount || '—'} ${p.assetCode || ''}`),
        td(p.status || '—'),
        td(new Date(p.reportedAt).toLocaleString(), { className: 'muted small' }),
      ]),
    ),
  );
}

async function renderAuditLog() {
  const tbody = document.getElementById('audit-body');
  if (!tbody) return;
  let entries;
  try {
    ({ entries } = await fetchAdmin('/admin/audit'));
  } catch (err) {
    if (err.message === 'unauthorized') throw err;
    replaceRows(tbody, [emptyRow(5, 'Audit log unavailable — this backend does not expose GET /admin/audit yet.')]);
    return;
  }
  if (!entries || entries.length === 0) {
    replaceRows(tbody, [emptyRow(5, 'No admin actions recorded yet.')]);
    return;
  }
  replaceRows(
    tbody,
    entries.map((e) =>
      row([
        td(e.at ? new Date(e.at).toLocaleString() : '—', { className: 'muted small' }),
        td(e.actor || '—'),
        td(e.action || '—'),
        td(truncateAddress(e.target), { title: e.target || '' }),
        td(e.detail === undefined ? '—' : typeof e.detail === 'string' ? e.detail : JSON.stringify(e.detail)),
      ]),
    ),
  );
}

const VIEWS = {
  overview: renderOverview,
  transactions: renderTransactions,
  workers: renderWorkers,
  payers: renderPayers,
  fees: renderFees,
  treasury: renderTreasury,
  kyc: renderKyc,
  payouts: renderPayouts,
  blockchain: renderBlockchain,
  fraud: renderFraud,
  audit: renderAuditLog,
};

function canView(name) {
  return allowedViews === null || allowedViews.includes(name);
}

// ---------------------------------------------------------------------
// Role-based access. GET /admin/whoami returning { role } narrows the nav;
// a backend without it (404) keeps single-token full access unchanged.
// ---------------------------------------------------------------------

async function loadRole() {
  const token = safeGet(TOKEN_KEY, 'session');
  let role = null;
  try {
    const res = await fetch(`${BACKEND_URL}/admin/whoami`, { headers: { Authorization: `Bearer ${token}` } });
    if (res.ok) ({ role } = await res.json());
  } catch {
    // no role system reachable — fall through to full access
  }
  allowedViews = role && ROLE_VIEWS[role] ? ROLE_VIEWS[role] : null;
  const label = document.getElementById('admin-role');
  if (label) {
    label.textContent = role ? `Role: ${role}` : '';
    label.classList.toggle('hidden', !role);
  }
}

// ---------------------------------------------------------------------
// Layout preference: per-group order and hidden views, in localStorage.
// No saved preference = the static default order from admin.html.
// ---------------------------------------------------------------------

function loadLayout() {
  try {
    const saved = JSON.parse(safeGet(LAYOUT_KEY));
    return { order: saved?.order || [], hidden: saved?.hidden || [] };
  } catch {
    return { order: [], hidden: [] };
  }
}

function saveLayout(layout) {
  safeSet(LAYOUT_KEY, JSON.stringify(layout));
}

function navLinks() {
  return [...document.querySelectorAll('.admin-nav-link[data-view]')];
}

function applyLayout() {
  const { order, hidden } = loadLayout();
  document.querySelectorAll('.admin-nav-group').forEach((group) => {
    const links = [...group.querySelectorAll('.admin-nav-link[data-view]')];
    const rank = (el) => {
      const i = order.indexOf(el.dataset.view);
      return i === -1 ? order.length + links.indexOf(el) : i;
    };
    links.sort((a, b) => rank(a) - rank(b));
    const anchor = group.querySelector('a.admin-nav-link');
    links.forEach((el) => group.insertBefore(el, anchor));
  });
  navLinks().forEach((el) => {
    el.classList.toggle('hidden', !canView(el.dataset.view) || hidden.includes(el.dataset.view));
  });
}

function renderCustomizePanel() {
  const panel = document.getElementById('admin-customize-panel');
  if (!panel) return;
  const layout = loadLayout();
  const links = navLinks().filter((el) => canView(el.dataset.view));
  const rows = links.map((el) => {
    const view = el.dataset.view;
    const wrap = document.createElement('div');
    wrap.className = 'admin-customize-row';
    const label = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = !layout.hidden.includes(view);
    box.addEventListener('change', () => {
      layout.hidden = box.checked ? layout.hidden.filter((v) => v !== view) : [...layout.hidden, view];
      saveLayout(layout);
      applyLayout();
    });
    label.append(box, ` ${el.textContent}`);
    const move = (dir) => {
      const current = navLinks().map((l) => l.dataset.view);
      const siblings = [...el.parentElement.querySelectorAll('.admin-nav-link[data-view]')].map((l) => l.dataset.view);
      const i = siblings.indexOf(view);
      const j = i + dir;
      if (j < 0 || j >= siblings.length) return;
      [siblings[i], siblings[j]] = [siblings[j], siblings[i]];
      layout.order = [...siblings, ...current.filter((v) => !siblings.includes(v))];
      saveLayout(layout);
      applyLayout();
      renderCustomizePanel();
    };
    const up = document.createElement('button');
    up.type = 'button';
    up.textContent = '↑';
    up.addEventListener('click', () => move(-1));
    const down = document.createElement('button');
    down.type = 'button';
    down.textContent = '↓';
    down.addEventListener('click', () => move(1));
    wrap.append(label, up, down);
    return wrap;
  });
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'admin-nav-customize';
  reset.textContent = 'Reset to default';
  reset.addEventListener('click', () => {
    safeRemove(LAYOUT_KEY);
    window.location.reload();
  });
  panel.replaceChildren(...rows, reset);
}

document.getElementById('btn-admin-customize')?.addEventListener('click', (e) => {
  const panel = document.getElementById('admin-customize-panel');
  if (!panel) return;
  const open = panel.classList.toggle('hidden') === false;
  e.currentTarget.setAttribute('aria-expanded', String(open));
  if (open) renderCustomizePanel();
});

function firstVisibleView() {
  return navLinks().find((el) => !el.classList.contains('hidden'))?.dataset.view || 'overview';
}

async function enterConsole() {
  showShell();
  await loadRole();
  applyLayout();
  selectView(canView('overview') && !loadLayout().hidden.includes('overview') ? 'overview' : firstVisibleView());
}

// `moveFocus` is true only for user-initiated switches (#55), so the initial
// overview render after login doesn't yank focus away from the page start.
async function selectView(name, moveFocus = false) {
  // Fail closed: a role without access never triggers the view's fetches.
  if (!canView(name)) return;
  document.querySelectorAll('.admin-nav-link[data-view]').forEach((el) => {
    const active = el.dataset.view === name;
    el.classList.toggle('active', active);
    el.setAttribute('aria-selected', String(active));
    el.tabIndex = active ? 0 : -1;
  });
  document.querySelectorAll('.admin-view').forEach((el) => el.classList.toggle('active', el.id === `view-${name}`));
  if (moveFocus) document.querySelector(`#view-${name} h2`)?.focus();

  if (!loaded.has(name)) {
    loaded.add(name);
    clearViewLoadError(name);
    try {
      await VIEWS[name]?.();
    } catch (err) {
      loaded.delete(name);
      if (err.message === 'unauthorized') return;
      console.error(`failed to load ${name}:`, err);
      showViewLoadError(name);
    }
  }
}

// Without this, a failed fetch leaves the view's "Loading…" placeholder up
// forever with nothing but a console line. The retry button re-runs the load
// (the view is no longer in `loaded`, so it refetches).
function clearViewLoadError(name) {
  document.querySelector(`#view-${name} .view-load-error`)?.remove();
}

function showViewLoadError(name) {
  const section = document.getElementById(`view-${name}`);
  if (!section) return;
  clearViewLoadError(name);
  const p = document.createElement('p');
  p.className = 'view-load-error muted small';
  p.setAttribute('role', 'alert');
  p.append("Couldn't load this view. ");
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.textContent = 'Retry';
  retry.addEventListener('click', () => selectView(name));
  p.append(retry);
  const heading = section.querySelector('h2');
  if (heading) heading.after(p);
  else section.prepend(p);
}

// Tab semantics (#54) with a roving tabindex (#55): Tab enters the tablist
// once, arrow keys / Home / End move between views, Enter/Space activates.
const navTabs = [...document.querySelectorAll('.admin-nav-link[data-view]')];
navTabs.forEach((el, i) => {
  el.setAttribute('role', 'tab');
  el.setAttribute('aria-controls', `view-${el.dataset.view}`);
  document.getElementById(`view-${el.dataset.view}`)?.setAttribute('role', 'tabpanel');
  el.addEventListener('click', () => selectView(el.dataset.view, true));
  el.addEventListener('keydown', (e) => {
    const next = { ArrowDown: i + 1, ArrowRight: i + 1, ArrowUp: i - 1, ArrowLeft: i - 1, Home: 0, End: navTabs.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    const target = navTabs[(next + navTabs.length) % navTabs.length];
    navTabs.forEach((t) => (t.tabIndex = t === target ? 0 : -1));
    target.focus();
  });
});
document.querySelectorAll('.admin-view h2').forEach((h) => (h.tabIndex = -1));

document.getElementById('admin-login-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const token = document.getElementById('admin-token-input').value.trim();
  if (!token) return;
  if (!safeSet(TOKEN_KEY, token, 'session')) {
    showLogin("Couldn't save the token — browser storage is blocked or full. Allow site data and try again.");
    return;
  }
  enterConsole();
});

// Issue #17: this console holds a real, privileged bearer token — give it
// an in-app way to end that session, instead of the token persisting in
// browser storage forever with no way to clear it short of devtools.
// #453: logging out also puts every view back to its pre-login markup
// ("Loading…" rows, "—" figures), so the previous session's KYC, payout,
// worker and treasury data doesn't stay readable in the DOM.
document.getElementById('btn-admin-logout')?.addEventListener('click', () => {
  safeRemove(TOKEN_KEY, 'session');
  loaded.clear(); // so a previously-loaded view is refetched, not shown stale, next login
  restoreViews();
  showLogin();
});

// #454: the token lives in sessionStorage now. Clear any copy an older build
// left in localStorage, where it would have survived browser restarts.
safeRemove(TOKEN_KEY);

if (safeGet(TOKEN_KEY, 'session')) {
  enterConsole();
} else {
  showLogin();
}
