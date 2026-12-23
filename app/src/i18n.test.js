import { it as test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { availableLocales, isRtl, formatUsdc } from './i18n.js';

test('USDC formatting follows the stored display precision', () => {
  const storage = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, String(value)),
  });
  try {
    assert.match(formatUsdc(1.2345678), /1\.23/);
    storage.set('arbiter:usdc-display-precision', '7');
    assert.match(formatUsdc(1.2345678), /1\.2345678/);
  } finally {
    vi.unstubAllGlobals();
  }
});

// Regression for issue #288: i18n.js's RTL set (ar, he, fa, ur) is
// deliberately broader than the set of locales that ship a catalog
// (currently only en, ar). he/fa/ur are forward-looking entries so that
// isRtl() is already correct the day a catalog for one of them lands;
// they are not reachable today because detectLocale() can only resolve
// to a locale present in CATALOGS. This test locks in that every locale
// that *is* selectable also reports the right RTL-ness, and that the
// forward-looking entries don't blow up when queried directly.
test('every catalog-backed locale has a correct isRtl() result', () => {
  for (const locale of availableLocales()) {
    assert.equal(typeof isRtl(locale), 'boolean');
  }
  assert.equal(isRtl('en'), false);
  assert.equal(isRtl('ar'), true);
});

test('forward-looking RTL locales without a catalog are still queryable', () => {
  // he/fa/ur have no catalog yet (see CATALOGS), so they can never be
  // selected by detectLocale(), but isRtl() should still answer them
  // correctly rather than throwing, since callers may pass an explicit
  // locale that isn't the active one.
  for (const locale of ['he', 'fa', 'ur']) {
    assert.equal(isRtl(locale), true);
    assert.equal(availableLocales().includes(locale), false);
  }
});

// #671: missing/invalid amounts render as the placeholder, not "0.00 USDC".
test('formatUsdc shows a placeholder for missing or invalid amounts', async () => {
  const { formatUsdc } = await import('./i18n.js');
  for (const v of [undefined, null, NaN, 'abc', '']) {
    assert.equal(formatUsdc(v), '—', `for ${String(v)}`);
  }
  assert.equal(formatUsdc(0), '0.00 USDC');
  assert.equal(formatUsdc('12.5'), '12.50 USDC');
});
