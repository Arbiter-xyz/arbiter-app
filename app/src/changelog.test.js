import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { CHANGELOG, getEntriesSince } from './changelog.js';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)));

const parseSemver = (v) => v.split('.').map(Number);
// Negative if a < b, positive if a > b, zero if equal.
const compareSemver = (a, b) => {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
};

describe('CHANGELOG', () => {
  it('newest entry matches package.json version', () => {
    expect(CHANGELOG[0].version).toBe(pkg.version);
  });

  it('entries are newest-first by semver', () => {
    for (let i = 1; i < CHANGELOG.length; i++) {
      expect(compareSemver(CHANGELOG[i - 1].version, CHANGELOG[i].version)).toBeGreaterThan(0);
    }
  });

  it('every date is an ISO YYYY-MM-DD calendar date', () => {
    for (const entry of CHANGELOG) {
      expect(entry.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(new Date(`${entry.date}T00:00:00Z`).toISOString().slice(0, 10)).toBe(entry.date);
    }
  });

  it('every entry has at least one non-empty item', () => {
    for (const entry of CHANGELOG) {
      expect(entry.items.length).toBeGreaterThanOrEqual(1);
      for (const item of entry.items) {
        expect(typeof item === 'string' && item.trim().length > 0).toBe(true);
      }
    }
  });
});

describe('getEntriesSince', () => {
  // Some branches need more than one entry; add a temporary newer release
  // and remove it again so the shared CHANGELOG array is left untouched.
  const extra = { version: '99.0.0', date: '2030-01-01', items: ['temp'] };
  afterEach(() => {
    const i = CHANGELOG.indexOf(extra);
    if (i !== -1) CHANGELOG.splice(i, 1);
  });

  it('returns all entries when sinceVersion is missing', () => {
    expect(getEntriesSince(undefined)).toBe(CHANGELOG);
    expect(getEntriesSince(null)).toBe(CHANGELOG);
    expect(getEntriesSince('')).toBe(CHANGELOG);
  });

  it('returns all entries when sinceVersion is unknown', () => {
    expect(getEntriesSince('9.9.9')).toBe(CHANGELOG);
  });

  it('returns [] when sinceVersion is the newest entry', () => {
    expect(getEntriesSince(CHANGELOG[0].version)).toEqual([]);
  });

  it('returns only entries newer than sinceVersion, newest first', () => {
    CHANGELOG.unshift(extra);
    const older = CHANGELOG[1].version;
    expect(getEntriesSince(older)).toEqual([extra]);
    expect(getEntriesSince(extra.version)).toEqual([]);
  });
});
