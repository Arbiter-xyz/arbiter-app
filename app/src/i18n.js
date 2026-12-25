/**
 * Minimal i18n runtime for the worker console / dashboard (issue #8).
 *
 * - Strings live in per-locale message catalogs (./i18n/*.js), keyed by id.
 * - Static markup opts in with `data-i18n="key"` (textContent),
 *   `data-i18n-attr="placeholder:key,aria-label:key"` (attributes).
 * - Plurals go through Intl.PluralRules, so Arabic's six plural categories
 *   (zero/one/two/few/many/other) are handled rather than an English
 *   "n === 1" shortcut.
 * - USDC amounts, counts and durations are formatted with Intl so digits,
 *   separators and unit placement follow the locale (e.g. "١٢٫٥٠ USDC").
 * - Switching locale sets <html lang dir>; all layout uses CSS logical
 *   properties (margin-inline-start etc.) so RTL is a real mirror, not a
 *   `direction: rtl` overlay on physical left/right rules.
 */
import en from './i18n/en.js';
import ar from './i18n/ar.js';
import { safeGet } from './storage.js';

const CATALOGS = { en, ar };
// RTL is intentionally broader than CATALOGS: he/fa/ur are forward-looking
// entries (so isRtl() is already correct the day a catalog for one of them
// ships) rather than a claim that those locales are currently supported.
// detectLocale() below can only ever resolve to a key present in CATALOGS,
// so he/fa/ur are unreachable as the *active* locale today; see
// i18n.test.js for a regression lock on this behavior.
const RTL = new Set(['ar', 'he', 'fa', 'ur']);
const STORAGE_KEY = 'arbiter_locale';
const DISPLAY_PRECISION_KEY = 'arbiter:usdc-display-precision';

function detectLocale() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && CATALOGS[saved]) return saved;
  } catch {}
  const nav = (navigator.language || 'en').slice(0, 2);
  return CATALOGS[nav] ? nav : 'en';
}

let locale = detectLocale();

export const getLocale = () => locale;
export const isRtl = (l = locale) => RTL.has(l);
export const availableLocales = () => Object.keys(CATALOGS);

/** t('key', {n: 3}) — `{name}` placeholders are interpolated; if the
 * message is an object keyed by plural category, `n` selects the form. */
/** Selects a CLDR plural category for `n` in `loc`, falling back to an
 * English-style rule when Intl.PluralRules is unavailable. */
export function selectPluralCategory(n, loc = locale) {
  const value = n ?? 0;
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.PluralRules === 'function') {
      return new Intl.PluralRules(loc).select(value);
    }
  } catch {}
  return value === 1 ? 'one' : 'other';
}

export function t(key, vars = {}) {
  let msg = CATALOGS[locale][key] ?? en[key] ?? key;
  if (msg && typeof msg === 'object') {
    const cat = selectPluralCategory(vars.n, locale);
    msg = msg[cat] ?? msg.other;
  }
  return String(msg).replace(/\{(\w+)\}/g, (_, k) =>
    k === 'n' && typeof vars.n === 'number' ? formatNumber(vars.n) : vars[k] ?? ''
  );
}

export function formatNumber(n, opts) {
  return new Intl.NumberFormat(locale, opts).format(n);
}

/** USDC isn't an ISO-4217 code, so Intl's currency style can't be used;
 * use the display-only precision preference and the catalog's `usdc` pattern. */
export function formatUsdc(amount) {
  // #671: a missing or unreadable amount is not a zero balance.
  const n = amount === null || amount === undefined || amount === '' ? NaN : Number(amount);
  if (!Number.isFinite(n)) return t('amount.unknown');
  const precision = safeGet(DISPLAY_PRECISION_KEY) === '7' ? 7 : 2;
  const value = formatNumber(n, { minimumFractionDigits: precision, maximumFractionDigits: precision });
  return t('usdc', { amount: value });
}

/** "45s" style durations, localized (e.g. "٤٥ ث"). */
export function formatSeconds(s) {
  return new Intl.NumberFormat(locale, { style: 'unit', unit: 'second', unitDisplay: 'narrow' }).format(s);
}

export function applyTranslations(root = typeof document !== 'undefined' ? document : null) {
  if (!root || typeof document === 'undefined' || !document.documentElement || typeof root.querySelectorAll !== 'function') return;
  document.documentElement.lang = locale;
  document.documentElement.dir = isRtl() ? 'rtl' : 'ltr';
  for (const node of root.querySelectorAll('[data-i18n]')) {
    node.textContent = t(node.dataset.i18n);
  }
  for (const node of root.querySelectorAll('[data-i18n-attr]')) {
    for (const pair of node.dataset.i18nAttr.split(',')) {
      const [attr, key] = pair.split(':');
      node.setAttribute(attr.trim(), t(key.trim()));
    }
  }
  // #674/#675: copy with inline markup (<strong>, <code>). Only catalog
  // strings are rendered this way, never user or backend data. Keys missing
  // from the catalog leave the original markup in place.
  for (const node of root.querySelectorAll('[data-i18n-html]')) {
    const key = node.dataset.i18nHtml;
    const msg = CATALOGS[locale]?.[key] ?? en[key];
    if (typeof msg === 'string') node.innerHTML = msg;
  }
}

const listeners = new Set();
export const onLocaleChange = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export function setLocale(next) {
  if (!CATALOGS[next]) return;
  locale = next;
  try { localStorage.setItem(STORAGE_KEY, next); } catch {}
  applyTranslations();
  listeners.forEach((fn) => fn(next));
}

/** Wires any `<select class="lang-switch">` on the page and applies the
 * detected locale. Call once at startup. */
export function initI18n() {
  for (const select of document.querySelectorAll('select.lang-switch')) {
    select.value = locale;
    select.addEventListener('change', () => setLocale(select.value));
  }
  applyTranslations();
}
