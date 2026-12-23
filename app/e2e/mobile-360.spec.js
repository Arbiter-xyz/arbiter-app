import { test, expect } from '@playwright/test';

// #686: no built page may scroll horizontally at 360px. Every panel behind
// .hidden / [hidden] is unhidden first so the worst case is measured. Keep
// this list in sync with vite.config.js's rollupOptions.input.
const pages = [
  { name: 'worker console', path: '/' },
  { name: 'buyer dashboard', path: '/dashboard.html' },
  { name: 'leaderboard', path: '/leaderboard.html' },
  { name: 'worker profile', path: '/worker.html' },
  { name: 'admin', path: '/admin.html' },
  { name: 'customer', path: '/customer.html' },
];

// Overflowing at cd10560. Remove an entry once its layout is fixed; the
// test then has to pass.
const KNOWN_FAILING = {
  '/leaderboard.html': 'https://github.com/Arbiter-xyz/arbiter-app/issues/686',
  '/customer.html': 'https://github.com/Arbiter-xyz/arbiter-app/issues/686',
  '/': 'https://github.com/Arbiter-xyz/arbiter-app/issues/686',
};

const WIDTH = 360;

test.use({ viewport: { width: WIDTH, height: 740 } });

for (const { name, path } of pages) {
  test(`${name} has no horizontal overflow at ${WIDTH}px`, async ({ page }) => {
    test.fail(Boolean(KNOWN_FAILING[path]), `known overflow, see ${KNOWN_FAILING[path]}`);

    await page.route(/localhost:4000\//, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }),
    );
    await page.goto(path);
    await page.waitForLoadState('networkidle');

    const { scrollWidth, offenders } = await page.evaluate((width) => {
      document.querySelectorAll('.hidden').forEach((n) => n.classList.remove('hidden'));
      document.querySelectorAll('[hidden]').forEach((n) => n.removeAttribute('hidden'));

      // Content inside a horizontally scrollable container (tables, admin
      // nav) is allowed to be wider than the viewport.
      const inScroller = (node) => {
        for (let p = node.parentElement; p; p = p.parentElement) {
          const ox = getComputedStyle(p).overflowX;
          if (ox === 'auto' || ox === 'scroll') return true;
        }
        return false;
      };
      const describe = (n) =>
        n.id ? `#${n.id}` : `${n.tagName.toLowerCase()}${n.className ? `.${String(n.className).trim().split(/\s+/).join('.')}` : ''}`;

      const offenders = [...document.body.querySelectorAll('*')]
        .filter((n) => n.getBoundingClientRect().right > width + 0.5 && !inScroller(n))
        .map(describe);
      return { scrollWidth: document.documentElement.scrollWidth, offenders: [...new Set(offenders)].slice(0, 20) };
    }, WIDTH);

    expect(scrollWidth, `elements past ${WIDTH}px: ${offenders.join(', ')}`).toBeLessThanOrEqual(WIDTH);
  });
}
