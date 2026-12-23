import { truncateAddress, formatRatio, workerProfileUrl } from './format.js';
// Deliberately using i18n.js's formatUsdc (not units.js's): this is a
// user-facing display surface, and i18n.js's implementation is the
// locale-aware formatter intended for rendered output. units.js's
// variant is for on-chain/base-unit math. See the dx issue tracking the
// three divergent formatUsdc implementations.
import { formatUsdc } from './i18n.js';
import { initA11yControls } from './a11yControls.js';

initA11yControls(); // #685

const BACKEND_URL = import.meta.env.VITE_BACKEND_URL || 'http://localhost:4000';

// Built with createElement/textContent, not innerHTML — workerId is
// whatever a caller passed as GET /app/events's ?worker= param (no auth
// required for a non-address id, see workerAuth.js::requiresAuth), and
// this table is public and unauthenticated. Interpolating it into HTML
// would be a stored-XSS hole on the one page anyone can load with no
// session at all.
function renderRow(row, rank) {
  const tr = document.createElement('tr');

  const rankCell = document.createElement('td');
  rankCell.textContent = rank;

  const idCell = document.createElement('td');
  idCell.title = row.workerId;
  // Link to the worker's public profile page (issue #86).
  const link = document.createElement('a');
  link.href = workerProfileUrl(row.workerId);
  link.textContent = truncateAddress(row.workerId);
  idCell.appendChild(link);

  const ratioCell = document.createElement('td');
  const ratioSpan = document.createElement('span');
  ratioSpan.className = 'muted small';
  ratioSpan.textContent = `(${row.matched}/${row.totalAnswers})`;
  ratioCell.append(`${formatRatio(row.matchRatio)} `, ratioSpan);

  const totalCell = document.createElement('td');
  totalCell.textContent = row.totalAnswers;

  const stakeCell = document.createElement('td');
  stakeCell.textContent = formatUsdc(row.stake);

  tr.append(rankCell, idCell, ratioCell, totalCell, stakeCell);
  return tr;
}

async function loadLeaderboard() {
  const tbody = document.getElementById('leaderboard-body');
  if (!tbody) return;
  tbody.innerHTML = '<tr><td colspan="5" class="muted small">Loading…</td></tr>';

  try {
    const res = await fetch(`${BACKEND_URL}/leaderboard`);
    if (!res.ok) throw new Error(`backend returned ${res.status}`);
    const { leaderboard } = await res.json();

    if (leaderboard.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" class="muted small">No established workers yet.</td></tr>';
      return;
    }

    tbody.innerHTML = '';
    leaderboard.forEach((row, i) => tbody.appendChild(renderRow(row, i + 1)));
  } catch (err) {
    // #463: the message can quote response text, so it's set as text, never HTML.
    tbody.replaceChildren(messageRow(`Failed to load: ${err.message}`));
  }
}

function messageRow(text) {
  const tr = document.createElement('tr');
  const td = document.createElement('td');
  td.colSpan = 5;
  td.className = 'muted small';
  td.textContent = text;
  tr.appendChild(td);
  return tr;
}

// Public, unauthenticated activity feed (issue #78). Consumes the
// anonymized settlement stream from the backend's public channel —
// distinct from the worker-only /app/events SSE channel dispatch.js
// gates. Events carry only category/tier/outcome/amount; never workerId
// or payer address. Rendered with createElement/textContent (not
// innerHTML) for the same reason as renderRow above: this is a public
// surface and the payload is caller-influenced.
function renderActivityItem(event) {
  const li = document.createElement('li');
  li.className = 'activity-item';

  const outcome = document.createElement('span');
  outcome.className = `activity-outcome activity-outcome-${event.outcome}`;
  outcome.textContent = event.outcome;

  const detail = document.createElement('span');
  detail.className = 'muted small';
  detail.textContent = `${event.category} · tier ${event.tier} · ${formatUsdc(event.amount)}`;

  li.append(outcome, ' ', detail);
  return li;
}

function initActivityFeed() {
  const list = document.getElementById('activity-feed');
  if (!list) return;

  // Degrade silently when the backend is unreachable: no error UI, no
  // broken element — just leave the feed empty.
  let source;
  try {
    source = new EventSource(`${BACKEND_URL}/activity`);
  } catch {
    return;
  }

  source.addEventListener('settlement', (msg) => {
    let event;
    try {
      event = JSON.parse(msg.data);
    } catch {
      return;
    }
    // Defensive: never render identifying fields even if a backend
    // regression leaks them into the payload.
    if (event.workerId || event.payer) return;

    list.prepend(renderActivityItem(event));
    while (list.children.length > 20) list.removeChild(list.lastChild);
  });

  source.onerror = () => {
    // Silent degradation — EventSource auto-reconnects; no UI change.
  };
}

// Public route view for the unified app shell (#143). Renders the
// leaderboard and activity feed for any visitor — no session or wallet
// required, matching the previous standalone leaderboard.html. The
// shell mounts this view into its own container, so the DOM ids below
// are looked up lazily at mount time rather than at module load.
export function mountLeaderboard(root) {
  root.innerHTML = `
    <section class="leaderboard-view">
      <header class="leaderboard-header">
        <h1>Leaderboard</h1>
        <button id="btn-refresh" type="button">Refresh</button>
      </header>
      <table class="leaderboard-table">
        <thead>
          <tr>
            <th>#</th>
            <th>Worker</th>
            <th>Match ratio</th>
            <th>Answers</th>
            <th>Stake</th>
          </tr>
        </thead>
        <tbody id="leaderboard-body"></tbody>
      </table>
      <section class="activity-section">
        <h2>Recent settlements</h2>
        <ul id="activity-feed" class="activity-feed"></ul>
      </section>
    </section>
  `;

  const refreshBtn = root.querySelector('#btn-refresh');
  if (refreshBtn) refreshBtn.addEventListener('click', loadLeaderboard);

  loadLeaderboard();
  initActivityFeed();
}

// #461: the standalone leaderboard.html already has the table in its markup
// and nothing calls mountLeaderboard there, so start it here. In the app
// shell the table doesn't exist until mountLeaderboard creates it, so this
// does nothing on import.
if (typeof document !== 'undefined' && document.getElementById('leaderboard-body')) {
  document.getElementById('btn-refresh')?.addEventListener('click', loadLeaderboard);
  loadLeaderboard();
  initActivityFeed();
}
