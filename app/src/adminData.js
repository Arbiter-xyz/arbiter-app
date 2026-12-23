// Pure helpers for the admin console (admin.js touches the DOM on import, so
// the data shaping it relies on lives here where it can be unit-tested).
import { usdcFromStroops } from './units.js';

export const DEFAULT_FRAUD_THRESHOLD = 0.5;

export function formatTimestamp(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

/**
 * Exact USDC text for a stroop amount, for the Transactions table (issue #451).
 * Never rounds: 1 stroop is `0.0000001`. Trailing zeros beyond two decimals are
 * trimmed (`12.5000000` → `12.50`). Missing amounts render as `—`.
 */
export function formatStroopsUsdc(amountStroops) {
  if (amountStroops === undefined || amountStroops === null || amountStroops === '') return '—';
  let text;
  try {
    text = usdcFromStroops(amountStroops);
  } catch {
    return '—';
  }
  const [whole, frac] = text.split('.');
  const trimmed = frac.replace(/0+$/, '').padEnd(2, '0');
  return `${whole}.${trimmed}`;
}

/**
 * Parse a stored or user-entered fraud threshold (issue #728).
 *
 * `null`, `undefined`, and blank/whitespace-only strings are treated as
 * "unset" and resolve to `fallback` (the default threshold) rather than being
 * coerced to `0` by `Number(...)`. Numeric strings and numbers are accepted
 * when finite and within `[0, 1]`; anything else returns `fallback`.
 */
export function parseFraudThreshold(raw, fallback = DEFAULT_FRAUD_THRESHOLD) {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === 'string') {
    if (raw.trim() === '') return fallback;
  } else if (typeof raw !== 'number') {
    return fallback;
  }
  const value = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(value)) return fallback;
  if (value < 0 || value > 1) return fallback;
  return value;
}

/**
 * Workers to list in the Fraud & Trust table (issue #450): established workers
 * with a match ratio strictly below `threshold`, lowest ratio first.
 */
export function fraudCandidates(workers, threshold) {
  return workers
    .filter((w) => w.established && w.matchRatio !== null && w.matchRatio !== undefined && w.matchRatio < threshold)
    .sort((a, b) => a.matchRatio - b.matchRatio);
}