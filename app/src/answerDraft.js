// Per-question answer drafts (#487), with pruning so they don't pile up (#627).
//
// A draft is stored as JSON `{ text, savedAt }` under `arbiter.draft.<id>`.
// Plain-string drafts written before this format are still readable; they
// have no timestamp, so pruning treats them as the oldest entries.
//
// Drafts are cleared on submit, on a 409, and when the question expires;
// pruneDrafts() bounds whatever is left (by age and by count) on console load.
// Every call goes through storage.js, so blocked storage never throws.

import { safeGet, safeKeys, safeRemove, safeSet } from './storage.js';

const DRAFT_KEY_PREFIX = 'arbiter.draft.';
const DEFAULT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const DEFAULT_MAX_COUNT = 20;

/** Parses a stored draft into `{ text, savedAt }`, or null when unusable. */
function parseEntry(raw) {
  if (raw === null) return null;
  try {
    const entry = JSON.parse(raw);
    if (entry && typeof entry.text === 'string' && typeof entry.savedAt === 'number') return entry;
  } catch {
    // Not JSON: a legacy plain-string draft (or corrupt data), handled below.
  }
  return null;
}

/** The saved answer text for a question, or null. */
export function loadDraft(questionId) {
  const raw = safeGet(DRAFT_KEY_PREFIX + questionId);
  if (raw === null) return null;
  const entry = parseEntry(raw);
  if (entry) return entry.text || null;
  return raw || null; // legacy plain string
}

/** Saves the text for a question; empty text clears the draft. */
export function saveDraft(questionId, text) {
  if (!text) return clearDraft(questionId);
  safeSet(DRAFT_KEY_PREFIX + questionId, JSON.stringify({ text, savedAt: Date.now() }));
}

/** Removes the draft for a question. */
export function clearDraft(questionId) {
  safeRemove(DRAFT_KEY_PREFIX + questionId);
}

/**
 * Removes drafts older than `maxAgeMs`, unreadable entries, and legacy
 * drafts (no timestamp), then keeps only the `maxCount` most recent.
 */
export function pruneDrafts({ maxAgeMs = DEFAULT_MAX_AGE_MS, maxCount = DEFAULT_MAX_COUNT } = {}) {
  const cutoff = Date.now() - maxAgeMs;
  const fresh = [];
  for (const key of safeKeys()) {
    if (!key.startsWith(DRAFT_KEY_PREFIX)) continue;
    const entry = parseEntry(safeGet(key));
    if (!entry || entry.savedAt < cutoff) {
      safeRemove(key);
    } else {
      fresh.push({ key, savedAt: entry.savedAt });
    }
  }
  fresh.sort((a, b) => b.savedAt - a.savedAt);
  for (const { key } of fresh.slice(maxCount)) safeRemove(key);
}
