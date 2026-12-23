import { test, expect } from '@playwright/test';
import { Account, Networks, Operation, TransactionBuilder } from '@stellar/stellar-sdk';

// #635: the buyer dashboard's question list. Covers resolved answers (#20),
// the star toggle persisted per payer address (#115), and the empty state.
// The backend is stubbed with page.route; no live server is contacted.

const BACKEND = /localhost:4000\/payers\//;

const QUESTIONS = [
  {
    questionId: 'q-resolved',
    question: 'Resolved question?',
    tier: 'standard',
    amount: 0.5,
    status: 'settled',
    outcome: 'resolved',
    confidence: 0.92,
    answer: 'Paris',
    createdAt: '2026-12-01T00:00:00Z',
  },
  {
    questionId: 'q-refunded',
    question: 'Refunded question?',
    tier: 'standard',
    amount: 0.25,
    status: 'settled',
    outcome: 'refunded',
    createdAt: '2026-12-02T00:00:00Z',
  },
  {
    questionId: 'q-progress',
    question: 'In-progress question?',
    tier: 'standard',
    amount: 0.1,
    status: 'awaiting_workers',
    createdAt: '2026-12-03T00:00:00Z',
  },
];

const json = (body) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

// Serves /payers/:address/session/challenge, /payers/:address/session and
// /payers/:address/questions. The challenge is a real transaction XDR so the
// local wallet can sign it; anything else is a 404 so nothing leaks through.
async function stubBackend(page, questions, { questionsGate = Promise.resolve() } = {}) {
  await page.route(BACKEND, async (route) => {
    const { pathname } = new URL(route.request().url());
    const [, , address, resource, sub] = pathname.split('/');
    if (resource === 'session' && sub === 'challenge') {
      const xdr = new TransactionBuilder(new Account(address, '0'), {
        fee: '100',
        networkPassphrase: Networks.TESTNET,
      })
        .addOperation(Operation.manageData({ name: 'arbiter-session', value: 'stub' }))
        .setTimeout(60)
        .build()
        .toXDR();
      return route.fulfill(json({ xdr }));
    }
    if (resource === 'session') {
      return route.fulfill(json({ token: 'stub-token', expiresAt: Date.now() + 3_600_000 }));
    }
    if (resource === 'questions') {
      await questionsGate;
      return route.fulfill(json({ totalSpend: 0.85, totalTracked: questions.length, successRate: 0.5, questions }));
    }
    return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
  });
}

async function connect(page) {
  await page.goto('/dashboard.html');
  await page.click('#btn-quick-start');
  await expect(page.locator('#payer-address')).toHaveText(/^G[A-Z2-7]{55}$/);
}

test.describe('buyer dashboard question list', () => {
  let pageErrors;

  test.beforeEach(async ({ page }) => {
    pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    // Mark the first-visit tour as seen so its overlay can't cover the list.
    await page.addInitScript(() => {
      try {
        localStorage.setItem('arbiter_tour_payer_seen', '1');
      } catch {
        // Some initial documents have no storage origin; nothing to mark there.
      }
    });
  });

  test('resolved row shows its answer and badge; other statuses show theirs', async ({ page }) => {
    await stubBackend(page, QUESTIONS);
    await connect(page);
    await expect(page.locator('.question-item')).toHaveCount(3);

    const resolved = page.locator('.question-item', { hasText: 'Resolved question?' });
    await expect(resolved.locator('.q-answer')).toHaveText('Answer: Paris');
    await expect(resolved.locator('.badge')).toHaveText('resolved');

    const refunded = page.locator('.question-item', { hasText: 'Refunded question?' });
    await expect(refunded.locator('.q-answer')).toHaveCount(0);
    await expect(refunded.locator('.badge')).toHaveText('refunded');

    await expect(page.locator('.question-item', { hasText: 'In-progress question?' }).locator('.badge')).toHaveText(
      'awaiting workers',
    );
    expect(pageErrors).toEqual([]);
  });

  test('star flips aria-pressed and survives reload for the same address', async ({ page }) => {
    await stubBackend(page, QUESTIONS);
    await connect(page);

    const star = page.locator('.question-item', { hasText: 'Resolved question?' }).locator('.star-toggle');
    await expect(star).toHaveAttribute('aria-pressed', 'false');
    await star.click();
    await expect(star).toHaveAttribute('aria-pressed', 'true');
    const address = await page.locator('#payer-address').textContent();

    await page.reload();
    await connect(page);
    await expect(page.locator('#payer-address')).toHaveText(address);

    const reloaded = page.locator('.question-item', { hasText: 'Resolved question?' }).locator('.star-toggle');
    await expect(reloaded).toHaveAttribute('aria-pressed', 'true');
    expect(pageErrors).toEqual([]);
  });

  test('zero questions renders the empty message', async ({ page }) => {
    await stubBackend(page, []);
    await connect(page);
    // The static empty <li> in dashboard.html already reads "No questions yet.",
    // so wait for the snapshot to be applied before asserting on it.
    await expect(page.locator('#log')).toContainText('Loaded');

    await expect(page.locator('.question-item')).toHaveCount(0);
    await expect(page.locator('#question-list')).toHaveText('No questions yet.');
    expect(pageErrors).toEqual([]);
  });

  test('Arabic localizes the spend calendar and payer tour; precision toggle updates amounts', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('arbiter_locale', 'ar');
    });
    await stubBackend(page, QUESTIONS);
    await page.goto('/dashboard.html');
    await page.evaluate(() => localStorage.removeItem('arbiter_tour_payer_seen'));
    await page.click('#btn-quick-start');

    await expect(page.locator('.tour-tip strong')).toHaveText('لا حساب، بل عنوانك فقط');
    await expect(page.locator('.tour-tip .tour-actions .secondary')).toHaveText('تخطَّ الجولة');
    await expect(page.locator('#spend-calendar-heading')).toHaveText('الإنفاق حسب اليوم');
    await expect(page.locator('#spend-calendar-grid')).toHaveAttribute('aria-label', 'تقويم الإنفاق اليومي');
    await expect(page.locator('[data-usdc-precision-toggle]')).toHaveText('تبديل منازل USDC العشرية');
    await expect(page.locator('#spend-calendar-total')).toContainText('٠٫٨٥ USDC');
    await expect(page.locator('.spend-calendar-cell').first()).toHaveAttribute(
      'title',
      /٠٫٥٠ USDC/,
    );

    await page.locator('.tour-tip .tour-actions .secondary').click();
    await page.locator('[data-usdc-precision-toggle]').click();
    await expect(page.locator('#spend-calendar-total')).toContainText('٠٫٨٥٠٠٠٠٠ USDC');
    await expect(page.locator('.spend-calendar-cell').first()).toHaveAttribute(
      'title',
      /٠٫٥٠٠٠٠٠٠ USDC/,
    );
    expect(pageErrors).toEqual([]);
  });

  test('payer tour waits for a successful snapshot and highlights visible targets', async ({ page }) => {
    let releaseSnapshot;
    const questionsGate = new Promise((resolve) => {
      releaseSnapshot = resolve;
    });
    await stubBackend(page, QUESTIONS, { questionsGate });
    await page.goto('/dashboard.html');
    await page.evaluate(() => localStorage.removeItem('arbiter_tour_payer_seen'));

    await page.locator('#panel-connect').click({ position: { x: 2, y: 2 } });
    await expect(page.locator('.tour-tip')).toHaveCount(0);

    await page.click('#btn-quick-start');
    await expect(page.locator('#payer-address')).toHaveText(/^G[A-Z2-7]{55}$/);
    await expect(page.locator('.tour-tip')).toHaveCount(0);

    releaseSnapshot();
    await expect(page.locator('.tour-tip strong')).toHaveText('No account, just your address');
    await page.locator('.tour-tip button:not(.secondary)').click();
    await expect(page.locator('#stat-spend').locator('xpath=..')).toHaveClass(/tour-highlight/);
    await page.locator('.tour-tip button:not(.secondary)').click();
    await expect(page.locator('#question-list')).toHaveClass(/tour-highlight/);

    await page.locator('.tour-tip .secondary').click();
    await expect(page.locator('.tour-tip')).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('arbiter_tour_payer_seen'))).toBe('1');

    const refreshed = page.waitForResponse((response) => response.url().includes('/questions?'));
    await page.click('#btn-refresh');
    await refreshed;
    await expect(page.locator('.tour-tip')).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });
});
