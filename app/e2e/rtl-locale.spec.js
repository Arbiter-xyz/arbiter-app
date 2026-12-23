import { test, expect } from '@playwright/test';

// #638: src/i18n.js applyTranslations() sets <html lang dir> from the active
// locale. a11y-check.mjs only seeds arbiter_locale=ar and runs axe, which
// would still pass if the page silently stayed LTR. Assert the switch itself.
// Only pages that load i18n.js are covered (index.html, dashboard.html).

const PAGES = ['/index.html', '/dashboard.html'];

// data-i18n="skip" is on the skip link in both pages' markup.
const SKIP_EN = 'Skip to main content';
const SKIP_AR = 'تخطَّ إلى المحتوى الرئيسي';

// Seed once per tab, so a reload after switching to en is not reset to ar.
async function seedLocale(page, value) {
  await page.addInitScript((v) => {
    if (!sessionStorage.getItem('e2e-locale-seeded')) {
      localStorage.setItem('arbiter_locale', v);
      sessionStorage.setItem('e2e-locale-seeded', '1');
    }
  }, value);
}

for (const path of PAGES) {
  test.describe(`locale direction on ${path}`, () => {
    test('stored ar sets html lang=ar dir=rtl and translates the page', async ({ page }) => {
      await seedLocale(page, 'ar');
      await page.goto(path);

      const html = page.locator('html');
      await expect(html).toHaveAttribute('lang', 'ar');
      await expect(html).toHaveAttribute('dir', 'rtl');

      const skip = page.locator('[data-i18n="skip"]');
      await expect(skip).toHaveText(SKIP_AR);
      await expect(skip).not.toHaveText(SKIP_EN);
    });

    test('switching back to en sets html lang=en dir=ltr', async ({ page }) => {
      await seedLocale(page, 'ar');
      await page.goto(path);
      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');

      // Dashboard has no .lang-switch, so change the stored locale and reload;
      // initI18n() reads arbiter_locale at startup.
      await page.evaluate(() => localStorage.setItem('arbiter_locale', 'en'));
      await page.reload();

      const html = page.locator('html');
      await expect(html).toHaveAttribute('lang', 'en');
      await expect(html).toHaveAttribute('dir', 'ltr');
      await expect(page.locator('[data-i18n="skip"]')).toHaveText(SKIP_EN);
    });
  });
}
