import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/leaderboard', route => route.fulfill({ json: { leaderboard: [{ workerId: 'other' }] } }));
});

test('an unranked worker still sees their profile', async ({ page }) => {
  await page.route('**/workers/alice/reputation', route => route.fulfill({ json: { matched: 1, total: 2 } }));
  await page.route('**/workers/alice/stake', route => route.fulfill({ json: { stake: 3 } }));
  await page.goto('/worker.html?address=alice');
  await expect(page.locator('#profile-status')).toContainText('Not yet ranked');
  await expect(page.locator('#profile-rank')).toHaveText('—');
  await expect(page.locator('#profile-ratio')).toHaveText('50.0% (1/2)');
  await expect(page.locator('#profile-stake')).toHaveText('3 USDC');
});

test('reputation and stake failures take precedence over missing rank', async ({ page }) => {
  await page.route('**/workers/alice/*', route => route.fulfill({ status: 503 }));
  await page.goto('/worker.html?address=alice');
  await expect(page.locator('#profile-status')).toHaveText('Failed to load: backend returned 503');
});
