// Payer spend calendar math: daily aggregation and intensity scaling. Kept
// free of DOM access so it can be unit-tested; dashboard.js owns rendering.

// Intensity floor for the spend calendar. A flat floor (e.g. 0.12) makes a
// tiny real spend (say 0.01 USDC against a 1000 USDC max) render almost
// identically to a much larger one near the floor, so the calendar visually
// overstates small days. Instead we scale on a log curve so small spends
// stay distinguishable from each other while still being visible, and only
// fall back to a small floor for a genuinely zero day.
export const SPEND_INTENSITY_FLOOR = 0.06;

export function spendIntensity(amount, max) {
  if (!Number.isFinite(amount) || amount <= 0) return SPEND_INTENSITY_FLOOR;
  if (!Number.isFinite(max) || max <= 0) return SPEND_INTENSITY_FLOOR;
  const ratio = Math.min(amount / max, 1);
  // log1p keeps small ratios from collapsing onto the floor: 0.1 -> ~0.28,
  // 0.5 -> ~0.74, 1 -> 1. Ratios below ~0.017 still clamp to the floor.
  const scaled = Math.log1p(ratio * 9) / Math.log1p(9);
  return Math.max(SPEND_INTENSITY_FLOOR, scaled);
}

// Sums question amounts per UTC day and returns the most recent `days` days
// as [day, amount] pairs sorted oldest-first. Records without a parseable
// date or with a non-finite amount are skipped.
export function aggregateDailySpend(questions, { days = 84 } = {}) {
  const daily = new Map();
  for (const question of questions) {
    const dateValue = question.createdAt || question.created_at || question.timestamp;
    const date = dateValue ? new Date(dateValue) : null;
    const amount = Number(question.amount || 0);
    if (!date || Number.isNaN(date.valueOf()) || !Number.isFinite(amount)) continue;
    const day = date.toISOString().slice(0, 10);
    daily.set(day, (daily.get(day) || 0) + amount);
  }
  const sorted = [...daily.entries()].sort(([left], [right]) => left.localeCompare(right));
  return sorted.slice(Math.max(0, sorted.length - days));
}
