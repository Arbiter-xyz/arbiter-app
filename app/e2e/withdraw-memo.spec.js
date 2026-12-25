import { test, expect } from '@playwright/test';

// #636: invalid withdraw memos / payout addresses must be rejected in the
// withdraw click handler before the wallet is asked to sign and before
// /sponsor/withdraw is called. Backend and Horizon are stubbed; every request
// made after the withdraw button is clicked is recorded and asserted against.

const BACKEND = /localhost:4000/;
const HORIZON_ACCOUNT = /horizon-testnet\.stellar\.org\/accounts\//;
// The USDC issuer from main.js: a real, valid G-address to use as a payout address.
const VALID_PAYOUT = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
const FORBIDDEN = /\/sponsor\/withdraw|\/workers\/[^/]+\/owed/;

test('invalid withdraw input never reaches signing or the withdraw endpoint', async ({ page }) => {
  const requests = [];
  let armed = false;
  page.on('request', (req) => {
    if (armed) requests.push(req.url());
  });

  await page.route(HORIZON_ACCOUNT, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        balances: [{ asset_code: 'USDC', asset_issuer: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5' }],
      }),
    }),
  );
  await page.route(BACKEND, (route) => {
    const url = route.request().url();
    const body = /\/owed/.test(url)
      ? { owed: '1.0000000', owedStroops: '10000000' }
      : { ok: true };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });

  await page.goto('/');
  await page.click('#btn-quick-start');
  await expect(page.locator('#panel-online')).toBeVisible();
  await expect(page.locator('#worker-address')).toHaveText(/^G[A-Z2-7]{55}$/);

  const cases = [
    {
      name: 'memo without a payout address',
      beneficiary: '',
      memo: '12345',
      error: 'needs a payout address',
    },
    {
      name: '29-byte text memo',
      beneficiary: VALID_PAYOUT,
      memo: 'a'.repeat(29),
      error: '28 bytes or fewer',
    },
    {
      name: 'invalid G-address payout',
      beneficiary: 'GNOTAVALIDSTELLARADDRESS',
      memo: '',
      error: 'not a valid Stellar public key',
    },
  ];

  for (const { name, beneficiary, memo, error } of cases) {
    await test.step(name, async () => {
      await page.fill('#withdraw-beneficiary-input', beneficiary);
      await page.fill('#withdraw-memo-input', memo);

      requests.length = 0;
      armed = true;
      await page.click('#btn-withdraw');
      await expect(page.locator('#log')).toContainText(error);
      armed = false;

      // Rejected before any transaction is built (and therefore before signing).
      await expect(page.locator('#log')).not.toContainText('Building withdraw transaction');
      expect(requests.filter((url) => FORBIDDEN.test(url))).toEqual([]);
    });
  }
});
