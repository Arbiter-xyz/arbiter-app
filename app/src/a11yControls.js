// #685: text size (A− / A+) and high-contrast controls on the leaderboard.
// Steps --font-scale from 0.9 to 1.5 in 0.1 increments, toggles
// data-theme="high-contrast" with aria-pressed, and keeps both across
// reloads. Applied as soon as the module loads, before the page renders
// its data.
import { safeGet, safeSet } from './storage.js';

export const FONT_SCALE_KEY = 'arbiter-font-scale';
export const CONTRAST_KEY = 'arbiter-high-contrast';
export const MIN_SCALE = 0.9;
export const MAX_SCALE = 1.5;
const STEP = 0.1;

export function clampScale(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 1;
  return Math.round(Math.min(MAX_SCALE, Math.max(MIN_SCALE, n)) * 10) / 10;
}

function applyScale(root, scale) {
  root.style.setProperty('--font-scale', String(scale));
  root.ownerDocument
    .querySelectorAll('[data-font-status]')
    .forEach((out) => (out.textContent = `${Math.round(scale * 100)}% text size`));
  root.ownerDocument
    .querySelectorAll('[data-font-decrease]')
    .forEach((b) => (b.disabled = scale <= MIN_SCALE));
  root.ownerDocument
    .querySelectorAll('[data-font-increase]')
    .forEach((b) => (b.disabled = scale >= MAX_SCALE));
}

function applyContrast(root, on) {
  if (on) root.setAttribute('data-theme', 'high-contrast');
  else if (root.getAttribute('data-theme') === 'high-contrast') root.removeAttribute('data-theme');
  root.ownerDocument
    .querySelectorAll('[data-contrast-toggle]')
    .forEach((b) => b.setAttribute('aria-pressed', String(on)));
}

export function initA11yControls(doc = document) {
  const root = doc.documentElement;
  let scale = clampScale(safeGet(FONT_SCALE_KEY) ?? 1);
  let contrast = safeGet(CONTRAST_KEY) === '1';
  applyScale(root, scale);
  applyContrast(root, contrast);

  const step = (delta) => {
    scale = clampScale(scale + delta);
    safeSet(FONT_SCALE_KEY, String(scale));
    applyScale(root, scale);
  };
  doc.querySelectorAll('[data-font-decrease]').forEach((b) => b.addEventListener('click', () => step(-STEP)));
  doc.querySelectorAll('[data-font-increase]').forEach((b) => b.addEventListener('click', () => step(STEP)));
  doc.querySelectorAll('[data-contrast-toggle]').forEach((b) =>
    b.addEventListener('click', () => {
      contrast = !contrast;
      safeSet(CONTRAST_KEY, contrast ? '1' : '0');
      applyContrast(root, contrast);
    }),
  );
  return { get scale() { return scale; }, get contrast() { return contrast; } };
}
