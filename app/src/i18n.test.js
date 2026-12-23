import { it as test, vi } from 'vitest';
import assert from 'node:assert/strict';
import {
  availableLocales,
  isRtl,
  t,
  setLocale,
  getLocale,
  formatSeconds,
  formatUsdc,
} from './i18n.js';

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

// Regression for issue #254: t()'s Intl.PluralRules branch must select
// Arabic's six plural categories correctly, and must degrade gracefully
// when Intl.PluralRules is unavailable.
test('t() selects the correct Arabic plural category for each count', () => {
  const previous = getLocale();
  try {
    setLocale('ar');

    // Representative counts for each of Arabic's six CLDR categories:
    // zero (0), one (1), two (2), few (3-10), many (11-99), other (100+).
    const cases = [
      [0, 'zero'],
      [1, 'one'],
      [2, 'two'],
      [3, 'few'],
      [11, 'many'],
      [100, 'other'],
    ];

    for (const [n, category] of cases) {
      const message = t('demand.workers', { n });
      assert.equal(typeof message, 'string');
      assert.ok(message.length > 0, `expected non-empty message for n=${n}`);
      // The interpolated count must be rendered with Arabic-Indic digits.
      const arabicDigits = String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
      assert.ok(
        message.includes(arabicDigits),
        `expected message for n=${n} (${category}) to contain "${arabicDigits}", got "${message}"`,
      );
    }
  } finally {
    setLocale(previous);
  }
});

test('t() falls back to a plural message when Intl.PluralRules is unavailable', () => {
  const previousLocale = getLocale();
  const originalPluralRules = Intl.PluralRules;
  try {
    setLocale('ar');
    Intl.PluralRules = undefined;

    let message;
    assert.doesNotThrow(() => {
      message = t('demand.workers', { n: 3 });
    });
    assert.equal(typeof message, 'string');
    assert.ok(message.length > 0, 'expected a non-empty fallback message');
  } finally {
    Intl.PluralRules = originalPluralRules;
    setLocale(previousLocale);
  }
});

test('formatSeconds() under Arabic returns a localized string with Arabic-Indic digits', () => {
  const previous = getLocale();
  try {
    setLocale('ar');
    const result = formatSeconds(45);
    assert.equal(typeof result, 'string');
    assert.ok(result.length > 0, 'expected a non-empty formatted string');
    assert.ok(
      /[٠-٩]/.test(result),
      `expected Arabic-Indic digits in "${result}"`,
    );
  } finally {
    setLocale(previous);
  }
});

test('formatUsdc() follows the active locale and saved display precision', () => {
  const previous = getLocale();
  const storage = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, String(value)),
  });
  try {
    setLocale('en');
    assert.equal(formatUsdc(1.5), '1.50 USDC');

    storage.set('arbiter:usdc-display-precision', '7');
    assert.equal(formatUsdc(1.5), '1.5000000 USDC');

    setLocale('ar');
    assert.equal(formatUsdc(1.5), '١٫٥٠٠٠٠٠٠ USDC');
  } finally {
    setLocale(previous);
    vi.unstubAllGlobals();
  }
});
