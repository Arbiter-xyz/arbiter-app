import { test, expect } from '@playwright/test';

// #685 (regression of #488): the leaderboard's text-size and contrast
// controls must actually do something, and survive a reload.
test('leaderboard A+/A− and high contrast work and persist', async ({ page }) => {
  await page.route(/localhost:4000\//, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '{"leaderboard":[]}' }),
  );
  await page.goto('/leaderboard.html');
  const status = page.locator('[data-font-status]');
  const fontScale = () =>
    page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--font-scale').trim());

  await page.click('[data-font-increase]');
  await expect(status).toHaveText('110% text size');
  expect(await fontScale()).toBe('1.1');

  for (let i = 0; i < 10; i++) await page.click('[data-font-decrease]', { force: true }).catch(() => {});
  await expect(status).toHaveText('90% text size');

  const toggle = page.locator('[data-contrast-toggle]');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'high-contrast');

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'high-contrast');
  await expect(status).toHaveText('90% text size');
});
