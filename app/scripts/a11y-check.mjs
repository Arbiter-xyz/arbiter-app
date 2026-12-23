// WCAG 2.1 AA gate (issue #5): loads every page of the built app and the
// landing page in headless Chromium, in both LTR (en) and RTL (ar), and runs
// axe-core against the wcag2a/wcag2aa/wcag21a/wcag21aa rule sets. Any
// violation fails CI. Usage: node scripts/a11y-check.mjs <baseUrl> <landingUrl>
//
// Issue #684: each page is audited in several states, not just whatever
// renders first — signed in (session token + stubbed backend), every admin
// view, and an "all panels" pass that unhides everything behind .hidden /
// [hidden]. Known violations are listed in scripts/a11y-allowlist.json with an
// issue link; they are reported but don't fail the run.
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const allowlist = JSON.parse(readFileSync(new URL('./a11y-allowlist.json', import.meta.url), 'utf8'));
const isAllowed = (page, state, rule) =>
  allowlist.some(
    (a) => (a.page === '*' || a.page === page) && (a.state === '*' || a.state === state) && a.rule === rule,
  );

// Session keys the signed-in pages read from sessionStorage.
const SESSION_TOKENS = {
  'admin.html': ['arbiter-admin-token', 'a11y-audit-token'],
  'demo.html': ['arbiter-admin-token', 'a11y-audit-token'],
  'customer.html': ['arbiter-customer-api-key', 'a11y-audit-key'],
};

// Empty-but-well-formed responses so signed-in views render their shells.
const STUB_BODY = JSON.stringify({
  workers: [], payers: [], questions: [], leaderboard: [], items: [], data: [], events: [],
  creditBalance: '0', totalTracked: 0, owedStroops: '0', meta: { total: 0 },
});

const [base = 'http://localhost:4173', landing = 'http://localhost:4174'] = process.argv.slice(2);
const pages = [
  `${base}/index.html`,
  `${base}/dashboard.html`,
  `${base}/leaderboard.html`,
  `${base}/admin.html`,
  `${base}/worker.html`,
  `${base}/customer.html`,
  `${base}/status.html`,
  `${base}/demo.html`,
  `${landing}/index.html`,
];

const browser = await chromium.launch();
let failures = 0;
let allowed = 0;
const audited = [];

async function audit(page, locale, pageName, state) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  audited.push(`[${locale}] ${pageName}#${state}`);
  let bad = 0;
  for (const v of violations) {
    if (isAllowed(pageName, state, v.id)) {
      allowed++;
      console.warn(`~ [${locale}] ${pageName}#${state} — ${v.id} (allow-listed)`);
      continue;
    }
    bad++;
    failures++;
    console.error(`✗ [${locale}] ${pageName}#${state} — ${v.id} (${v.impact}): ${v.help}`);
    for (const n of v.nodes.slice(0, 5)) console.error(`    ${n.target.join(' ')}`);
  }
  if (!bad) console.log(`✓ [${locale}] ${pageName}#${state}`);
}

async function open(context, url) {
  const page = await context.newPage();
  await page.route(/localhost:4000\//, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: STUB_BODY }),
  );
  await page.goto(url, { waitUntil: 'networkidle' }).catch(() => page.goto(url));
  return page;
}

async function unhideAll(page) {
  await page.evaluate(() => {
    document.querySelectorAll('.hidden').forEach((n) => n.classList.remove('hidden'));
    document.querySelectorAll('[hidden]').forEach((n) => n.removeAttribute('hidden'));
  });
}

for (const locale of ['en', 'ar']) {
  const context = await browser.newContext({ locale });
  await context.addInitScript((l) => localStorage.setItem('arbiter_locale', l), locale);
  for (const url of pages) {
    const pageName = new URL(url).pathname.split('/').pop() || 'index.html';
    const label = url.startsWith(landing) ? `landing/${pageName}` : pageName;

    // 1. First render (signed out).
    let page = await open(context, url);
    await audit(page, locale, label, 'default');
    await page.close();

    // 2. Signed in, for pages that keep a session token.
    const token = !url.startsWith(landing) && SESSION_TOKENS[pageName];
    if (token) {
      const signed = await browser.newContext({ locale });
      await signed.addInitScript(
        ([l, k, v]) => {
          localStorage.setItem('arbiter_locale', l);
          sessionStorage.setItem(k, v);
        },
        [locale, ...token],
      );
      page = await open(signed, url);
      await audit(page, locale, label, 'signed-in');
      // Every admin view, e.g. admin.html#transactions.
      const views = await page.$$eval('.admin-nav-link[data-view]', (links) => links.map((l) => l.dataset.view));
      for (const view of views) {
        await page.click(`.admin-nav-link[data-view="${view}"]`).catch(() => {});
        await audit(page, locale, label, view);
      }
      await page.close();
      await signed.close();
    }

    // 3. Worst case: every panel visible (worker online/earnings, question
    // form, dashboard list, customer account and webhook section, ...).
    page = await open(context, url);
    await unhideAll(page);
    await audit(page, locale, label, 'all-panels');
    await page.close();
  }
  await context.close();
}

console.log(`\nAudited ${audited.length} page states:\n  ${audited.join('\n  ')}`);
if (allowed) console.log(`${allowed} allow-listed violation(s), see scripts/a11y-allowlist.json`);

// Smoke check (issue #379): the landing pricing calculator in landing/script.js
// only renders when a `.pricing-grid` container exists in the markup. Fail CI
// if the script's target selector and the landing HTML diverge again.
{
  const context = await browser.newContext({ locale: 'en' });
  const page = await context.newPage();
  const landingUrl = `${landing}/index.html`;
  await page.goto(landingUrl, { waitUntil: 'networkidle' }).catch(() => page.goto(landingUrl));
  const pricingGrid = await page.$('.pricing-grid');
  if (!pricingGrid) {
    failures++;
    console.error(`✗ ${landingUrl} — missing .pricing-grid container required by landing/script.js pricing calculator`);
  } else {
    console.log(`✓ ${landingUrl} — .pricing-grid present`);
  }
  await page.close();
  await context.close();
}

await browser.close();
if (failures) {
  console.error(`\n${failures} accessibility violation(s).`);
  process.exit(1);
}
