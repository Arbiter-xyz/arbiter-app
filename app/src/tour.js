// Lightweight first-visit guided tour (issues #60, #61). Non-blocking: the
// page stays fully usable underneath, and "Skip tour" dismisses it at any
// step. Seen-state is a localStorage flag, same pattern as the local wallet.
import { formatNumber, onLocaleChange, t } from './i18n.js';

function seen(key) {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function markSeen(key) {
  try {
    localStorage.setItem(key, '1');
  } catch {
    // storage blocked — the tour may show again, which is harmless
  }
}

/**
 * Show `steps` ({ target: Element|null, titleKey, textKey }) once per browser.
 * Steps whose target is missing are shown centred on screen.
 */
export function startTour(key, steps) {
  if (seen(key) || !steps.length) return;

  const titleId = `tour-title-${Math.random().toString(36).slice(2)}`;
  const box = document.createElement('div');
  box.className = 'tour-tip';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-live', 'polite');
  box.setAttribute('aria-labelledby', titleId);
  document.body.append(box);

  let i = 0;
  let highlighted = null;
  let stopLocaleChange = () => {};

  function close(completed) {
    if (completed) markSeen(key);
    highlighted?.classList.remove('tour-highlight');
    box.remove();
    document.removeEventListener('keydown', onKeydown);
    stopLocaleChange();
  }

  function onKeydown(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  }

  document.addEventListener('keydown', onKeydown);

  function render() {
    const step = steps[i];
    highlighted?.classList.remove('tour-highlight');
    highlighted = step.target && !step.target.closest('.hidden') ? step.target : null;
    highlighted?.classList.add('tour-highlight');
    highlighted?.scrollIntoView({
      block: 'center',
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });

    box.innerHTML = '';
    const h = document.createElement('strong');
    h.id = titleId;
    h.textContent = t(step.titleKey);
    const p = document.createElement('p');
    p.textContent = t(step.textKey);
    const row = document.createElement('div');
    row.className = 'tour-actions';
    const skip = document.createElement('button');
    skip.type = 'button';
    skip.className = 'secondary';
    skip.textContent = t('tour.skip');
    skip.onclick = () => close(true);
    const next = document.createElement('button');
    next.type = 'button';
    next.textContent =
      i === steps.length - 1
        ? t('tour.gotIt')
        : t('tour.next', { current: formatNumber(i + 1), total: formatNumber(steps.length) });
    next.onclick = () => (++i < steps.length ? render() : close(true));
    row.append(skip, next);
    box.append(h, p, row);
    next.focus({ preventScroll: true });
  }

  stopLocaleChange = onLocaleChange(render);
  render();
}
