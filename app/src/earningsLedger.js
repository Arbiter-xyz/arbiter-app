// Browser-local earnings ledger: storage, validation, totals and CSV export.
// Kept free of DOM access so it can be unit-tested; earningsHistory.js owns
// the form and export wiring. This is intentionally browser-local: without a
// server ledger it cannot claim to reconstruct activity from other devices.
import { toCsv } from './csv.js';

export const STORAGE_KEY = 'arbiter:local-earnings-history:v1';
// Cap the local record list so a long-running worker session cannot grow
// localStorage without bound. Oldest records are pruned first; the CSV export
// and total reflect whatever is currently retained.
export const MAX_RECORDS = 500;
export const CSV_COLUMNS = ['Date', 'Type', 'Amount (USDC)', 'Question reference', 'Transaction reference'];

const MICRO_PER_USDC = 1e7;

export function loadRecords(storage) {
  try {
    const parsed = JSON.parse(storage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// Returns the stored record list after the append, or null when the amount is
// not a positive number (nothing is written in that case).
export function addRecord(storage, record) {
  const amount = Number(record.amount);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const records = loadRecords(storage);
  records.push({
    date: record.date || new Date().toISOString().slice(0, 10),
    type: record.type,
    amount: amount.toFixed(7),
    question: record.question || '',
    transaction: record.transaction || '',
  });
  const kept = records.length > MAX_RECORDS ? records.slice(records.length - MAX_RECORDS) : records;
  storage.setItem(STORAGE_KEY, JSON.stringify(kept));
  return kept;
}

export function recordsToCsv(records) {
  return toCsv(CSV_COLUMNS, records.map((r) => [r.date, r.type, r.amount, r.question, r.transaction]));
}

// Sums in whole units of 1e-7 USDC so 7-decimal strings add without
// binary floating-point drift (0.1 + 0.2 must total 0.3, not 0.30000000000000004).
export function totalUsdc(records) {
  const micro = records.reduce((sum, record) => {
    const value = Number(record.amount || 0);
    return Number.isFinite(value) ? sum + Math.round(value * MICRO_PER_USDC) : sum;
  }, 0);
  return micro / MICRO_PER_USDC;
}
