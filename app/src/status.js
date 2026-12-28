const DEFAULT_BACKEND_URL =
  (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_BACKEND_URL) ||
  'http://localhost:4000';
const POLL_MS = 30_000;
const TIMEOUT_MS = 8_000;
// A reachable backend that takes this long to answer is reported as
// degraded rather than up — slow is a real, observable signal.
const SLOW_MS = 2_000;

const STATES = {
  up: 'Operational',
  degraded: 'Degraded',
  down: "Can't reach backend",
};

export function createStatusChecker({
  doc = document,
  fetchFn = fetch,
  now = () => performance.now(),
  backendUrl = DEFAULT_BACKEND_URL,
  timeoutMs = TIMEOUT_MS,
  slowMs = SLOW_MS,
} = {}) {
  let inFlight = null;
  let latestSeq = 0;

  function setBusy(busy) {
    const indicator = doc.getElementById('status-indicator');
    if (indicator) {
      indicator.setAttribute('aria-busy', busy ? 'true' : 'false');
    }
    const refreshBtn = doc.getElementById('btn-refresh');
    if (refreshBtn) {
      refreshBtn.disabled = busy;
    }
  }

  function setState(state, detail) {
    const indicator = doc.getElementById('status-indicator');
    indicator.className = `status-indicator status-${state}`;
    doc.getElementById('status-label').textContent = STATES[state];
    doc.getElementById('status-detail').textContent = detail;
  }

  function formatCount(n) {
    return Number.isFinite(n) ? n.toLocaleString() : '—';
  }

  function renderStats(stats) {
    doc.getElementById('stat-resolved').textContent = formatCount(stats.totalResolved);
    doc.getElementById('stat-refunded').textContent = formatCount(stats.totalRefunded);
    doc.getElementById('stat-workers').textContent = formatCount(stats.onlineWorkers);
    doc.getElementById('status-stats').hidden = false;
  }

  // State is derived only from this live check, the same honest way
  // landing/script.js's trustLive does it: on failure we say so, and hide
  // the numbers rather than leaving stale ones looking current.
  function checkStatus() {
    if (inFlight) return inFlight;

    const seq = ++latestSeq;
    const checkedAt = new Date().toLocaleTimeString();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const started = now();

    setBusy(true);

    const run = (async () => {
      try {
        const res = await fetchFn(`${backendUrl}/stats`, { signal: controller.signal });
        if (seq !== latestSeq) return;
        const elapsed = Math.round(now() - started);

        if (!res.ok) {
          doc.getElementById('status-stats').hidden = true;
          setState('degraded', `Backend responded with HTTP ${res.status} (checked ${checkedAt}).`);
          return;
        }

        const stats = await res.json();
        if (seq !== latestSeq) return;

        renderStats(stats);
        if (elapsed > slowMs) {
          setState('degraded', `Backend is slow to respond: ${elapsed} ms (checked ${checkedAt}).`);
        } else {
          setState('up', `Backend responded in ${elapsed} ms (checked ${checkedAt}).`);
        }
      } catch (err) {
        if (seq !== latestSeq) return;
        doc.getElementById('status-stats').hidden = true;
        const reason = err.name === 'AbortError' ? `no response within ${TIMEOUT_MS / 1000}s` : err.message;
        setState('down', `Could not reach ${backendUrl}: ${reason} (checked ${checkedAt}).`);
      } finally {
        clearTimeout(timer);
        if (inFlight === run) {
          inFlight = null;
          setBusy(false);
        }
      }
    })();

    inFlight = run;
    return run;
  }

  return {
    checkStatus,
    invalidate: () => {
      latestSeq += 1;
      inFlight = null;
    },
  };
}

if (typeof document !== 'undefined') {
  const { checkStatus } = createStatusChecker();

  // Polling only while the tab is visible: a hidden tab has no one reading
  // the status, so the interval is paused to avoid pointless network/CPU
  // churn. On return we check immediately so the displayed state is fresh
  // rather than up to POLL_MS stale.
  let pollTimer = null;

  function startPolling() {
    if (pollTimer !== null) return;
    pollTimer = setInterval(checkStatus, POLL_MS);
  }

  function stopPolling() {
    if (pollTimer === null) return;
    clearInterval(pollTimer);
    pollTimer = null;
  }

  document.getElementById('btn-refresh').addEventListener('click', checkStatus);
  checkStatus();
  if (document.visibilityState === 'visible') {
    startPolling();
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      checkStatus();
      startPolling();
    } else {
      stopPolling();
    }
  });
}
