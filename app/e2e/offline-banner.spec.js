import { test, expect } from '@playwright/test';

// The worker console shows #offline-banner while navigator.onLine is false
// (src/pwa.js syncOnline). Toggle the browser's network state and check the
// banner follows it.
test.describe('worker console offline banner', () => {
  test('shows when offline and hides again on reconnect', async ({ page, context }) => {
    await page.route('**/api/**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({}),
      }),
    );
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const banner = page.locator('#offline-banner');
    await expect(banner).toBeHidden();

    await context.setOffline(true);
    await expect(banner).toBeVisible();
    await expect(banner).not.toBeEmpty();

    await context.setOffline(false);
    await expect(banner).toBeHidden();
  });
});
