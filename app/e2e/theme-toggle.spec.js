import { test, expect } from '@playwright/test';

// #639 (regression guard for #470, #521): src/theme.js is a render-blocking
// classic script in each page's <head>. The stored preference must be on
// <html data-theme> before DOMContentLoaded (so before first paint), and the
// toggle it injects must flip and persist across reloads.

const PAGES = ['/index.html', '/dashboard.html', '/leaderboard.html', '/admin.html'];

// Seed localStorage once per context, not on every navigation, so a reload
// sees whatever the toggle wrote rather than being reset to the seed value.
async function seedTheme(page, value) {
  await page.addInitScript((v) => {
    if (!sessionStorage.getItem('e2e-theme-seeded')) {
      localStorage.setItem('arbiter-theme', v);
      sessionStorage.setItem('e2e-theme-seeded', '1');
    }
    // Registered before theme.js runs; DOMContentLoaded fires after theme.js
    // (a classic head script) has applied the stored preference.
    window.__themeAtDCL = null;
    document.addEventListener(
      'DOMContentLoaded',
      () => {
        window.__themeAtDCL = document.documentElement.getAttribute('data-theme');
      },
      { once: true },
    );
  }, value);
}

// dispatchEvent rather than click(): an unrelated dev-server error overlay
// can't swallow it (same convention as the other e2e specs).
const press = (page, selector) => page.locator(selector).dispatchEvent('click');

for (const path of PAGES) {
  test.describe(`theme toggle on ${path}`, () => {
    test('stored dark theme is applied before DOMContentLoaded', async ({ page }) => {
      await seedTheme(page, 'dark');
      await page.goto(path);

      expect(await page.evaluate(() => window.__themeAtDCL)).toBe('dark');
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      await expect(page.locator('.theme-toggle')).toHaveText('Light mode');
    });

    test('toggle flips data-theme and aria-pressed and persists across reload', async ({ page }) => {
      await seedTheme(page, 'light');
      await page.goto(path);

      const html = page.locator('html');
      const btn = page.locator('.theme-toggle');
      await expect(btn).toHaveCount(1);
      await expect(html).toHaveAttribute('data-theme', 'light');
      await expect(btn).toHaveAttribute('aria-pressed', 'false');

      await press(page, '.theme-toggle');
      await expect(html).toHaveAttribute('data-theme', 'dark');
      await expect(btn).toHaveAttribute('aria-pressed', 'true');
      await expect(btn).toHaveText('Light mode');

      await page.reload();
      await expect(html).toHaveAttribute('data-theme', 'dark');
      await expect(btn).toHaveAttribute('aria-pressed', 'true');
      await expect(btn).toHaveText('Light mode');

      await press(page, '.theme-toggle');
      await expect(html).toHaveAttribute('data-theme', 'light');
      await expect(btn).toHaveAttribute('aria-pressed', 'false');

      await page.reload();
      await expect(html).toHaveAttribute('data-theme', 'light');
      await expect(btn).toHaveAttribute('aria-pressed', 'false');
    });
  });

  test.describe(`no stored preference on ${path}`, () => {
    test.use({ colorScheme: 'dark' });

    test('follows prefers-color-scheme and the button offers Light mode', async ({ page }) => {
      await page.goto(path);

      // No explicit attribute: the page follows the system preference via CSS.
      await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.+/);
      const btn = page.locator('.theme-toggle');
      await expect(btn).toHaveText('Light mode');
      await expect(btn).toHaveAttribute('aria-pressed', 'true');
    });
  });
}
