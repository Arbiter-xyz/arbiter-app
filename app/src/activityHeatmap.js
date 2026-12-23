// Earnings activity heatmap (issue #67, extracted for #626).
//
// GitHub-contributions style: one cell per day, columns are weeks. The grid
// is built by pure functions so the date math can be unit-tested with a fixed
// `today`; only renderActivityHeatmap touches the DOM.
//
// Days the backend doesn't list are rendered as zero, never interpolated.

export const ACTIVITY_WEEKS = 26;

/** Local-time YYYY-MM-DD key for a Date. */
export function isoDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Normalise the analytics response `{ daily: [{ date, answered, matched }] }`
 * into `[{ date, answers, matched }]`. Anything unexpected yields `[]`.
 */
export function normalizeAnalytics(json) {
  const daily = json?.daily;
  if (!Array.isArray(daily)) return [];
  return daily.map((d) => ({ date: d.date, answers: d.answered || 0, matched: d.matched || 0 }));
}

/**
 * Build one cell per local day from the Sunday starting the oldest week
 * through `today` (inclusive). Returns `[{ date, answers, matched, level, title }]`
 * where level is 0 for no answers and 1..4 otherwise, scaled to the busiest day.
 */
export function buildActivityCells(days, { weeks = ACTIVITY_WEEKS, today = new Date() } = {}) {
  const byDate = new Map(days.map((d) => [d.date, d]));
  const end = new Date(today);
  end.setHours(0, 0, 0, 0);
  const start = new Date(end);
  start.setDate(start.getDate() - start.getDay() - (weeks - 1) * 7); // align to a Sunday

  const span = [];
  for (const d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    const date = isoDate(d);
    const entry = byDate.get(date);
    span.push({ date, answers: entry ? entry.answers || 0 : 0, matched: entry ? entry.matched || 0 : 0, entry });
  }

  const max = Math.max(1, ...span.map((c) => c.answers));
  return span.map(({ date, answers, matched, entry }) => ({
    date,
    answers,
    matched,
    level: answers === 0 ? 0 : Math.min(4, Math.ceil((answers / max) * 4)),
    title: `${date}: ${answers} answer${answers === 1 ? '' : 's'}${entry ? `, ${matched} matched` : ''}`,
  }));
}

/** Replace the grid's cells and set the summary line from the built cells. */
export function renderActivityHeatmap(gridEl, statusEl, cells, { weeks = ACTIVITY_WEEKS } = {}) {
  const nodes = cells.map((c) => {
    const cell = document.createElement('div');
    cell.className = 'activity-cell';
    cell.dataset.level = String(c.level);
    cell.title = c.title;
    return cell;
  });
  gridEl.replaceChildren(...nodes);
  const total = cells.reduce((sum, c) => sum + c.answers, 0);
  statusEl.textContent = `${total} answer${total === 1 ? '' : 's'} in the last ${weeks} weeks`;
}
