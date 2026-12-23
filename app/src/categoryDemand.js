// Live category-demand heatmap (issue #77, extracted for #625).
//
// Reads the smoothed per-category online-worker counts dispatch.js already
// computes via GET /categories/demand, and paints a small bar next to each
// category checkbox so a worker can see which topics are short on workers
// before going online. Degrades gracefully (bars hidden, no broken UI) when
// the backend is unreachable, matching the trustLive pattern in
// landing/script.js.
//
// createCategoryDemand() owns the polling timer, the visibility listener and
// the 404 latch. start() registers both; stop() removes both.

export const DEMAND_REFRESH_MS = 30_000;

export function createCategoryDemand({ picker, backendUrl, t, fetchImpl = fetch, refreshMs = DEMAND_REFRESH_MS }) {
  let refreshHandle = null;
  // Set once the backend reports the endpoint missing (404): polling stops
  // and the heatmap stays hidden for the rest of the session (#489).
  let unavailable = false;

  function demandBarFor(category) {
    const label = picker.querySelector(`label[data-category="${category}"]`);
    return label ? label.querySelector('.category-demand-bar') : null;
  }

  function render(demand) {
    // demand: { [category]: smoothedOnlineWorkerCount }
    const counts = Object.values(demand).filter((n) => Number.isFinite(n));
    const max = counts.length ? Math.max(...counts, 1) : 1;
    for (const input of picker.querySelectorAll('input[type=checkbox]')) {
      const bar = demandBarFor(input.value);
      if (!bar) continue;
      const count = Number.isFinite(demand[input.value]) ? demand[input.value] : 0;
      // Scarcity = demand: fewer online workers means a taller bar.
      const scarcity = 1 - count / max;
      bar.style.width = `${Math.round(scarcity * 100)}%`;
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

  function clear() {
    for (const bar of picker.querySelectorAll('.category-demand-bar')) {
      bar.style.width = '0%';
      bar.removeAttribute('title');
      const tag = bar.parentElement.querySelector('.demand-level');
      if (tag) tag.hidden = true;
    }
  }

  function stopTimer() {
    if (refreshHandle) clearInterval(refreshHandle);
    refreshHandle = null;
  }

  async function refresh() {
    if (unavailable || document.hidden) return;
    try {
      const res = await fetchImpl(`${backendUrl}/categories/demand`);
      if (res.status === 404) {
        unavailable = true;
        stop();
        clear();
        document.querySelectorAll('#category-demand').forEach((n) => n.classList.add('hidden'));
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      render(data.demand || {});
    } catch {
      // Backend unreachable or malformed: hide the heatmap rather than
      // leaving stale or broken bars in the picker.
      clear();
    }
  }

  function onVisibilityChange() {
    if (!refreshHandle) return;
    if (!document.hidden) refresh();
  }

  // Only started once the online panel is shown — never from the connect panel.
  function start() {
    if (refreshHandle || unavailable) return;
    document.addEventListener('visibilitychange', onVisibilityChange);
    refresh();
    refreshHandle = setInterval(refresh, refreshMs);
  }

  function stop() {
    stopTimer();
    document.removeEventListener('visibilitychange', onVisibilityChange);
  }

  return { start, stop, render };
}
