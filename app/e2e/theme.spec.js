import { test, expect } from '@playwright/test';

test('saved theme applies before paint and toggle names match their actions', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/worker.html');
  await page.evaluate(() => localStorage.setItem('arbiter-theme', 'dark'));
  await page.addInitScript(() => {
    window.firstTheme = new Promise(resolve => {
      const observer = new MutationObserver(() => {
        if (!document.body) return;
        observer.disconnect();
        requestAnimationFrame(() => resolve(document.documentElement.dataset.theme));
      });
      observer.observe(document, { childList: true, subtree: true });
    });
  });
  await page.reload();
  expect(await page.evaluate(() => window.firstTheme)).toBe('dark');
  const toggle = page.locator('.theme-toggle');
  await expect(toggle).toHaveAccessibleName('Light mode');
  await toggle.click();
  await expect(toggle).toHaveAccessibleName('Dark mode');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});
