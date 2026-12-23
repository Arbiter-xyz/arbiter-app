import { test, expect } from "@playwright/test";

// #608: the customer page rotates the API key and shows the new one once.
async function mockBackend(page, rotateCalls) {
  await page.route(/localhost:4000\/billing\/account$/, (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ accountId: "acct_1", creditBalance: 5, creditBalanceStroops: 50000000 }),
    }),
  );
  await page.route(/localhost:4000\/webhooks$/, (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify({ webhooks: [] }) }),
  );
  await page.route(/localhost:4000\/billing\/account\/rotate-key$/, (route) => {
    rotateCalls.push(route.request().headers()["authorization"]);
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ accountId: "acct_1", apiKey: "ak_live_new" }),
    });
  });
}

async function signIn(page) {
  await page.goto("/customer.html");
  await page.fill("#customer-key-input", "ak_live_old");
  await page.locator("#form-customer-login").evaluate((f) => f.requestSubmit());
  await expect(page.locator("#panel-account")).toBeVisible();
}

test("rotating the key reveals the new key once and swaps the session copy", async ({ page }) => {
  const rotateCalls = [];
  await mockBackend(page, rotateCalls);
  await signIn(page);

  page.once("dialog", (dialog) => dialog.accept());
  await page.click("#btn-rotate-key");

  await expect(page.locator("#rotated-key-input")).toHaveValue("ak_live_new");
  await expect(page.locator("#rotated-key-row")).toBeVisible();
  await expect(page.locator("#rotate-key-status")).toContainText("no longer works");
  await expect(page.locator("#log")).toContainText("API key rotated.");
  // The rotate call authenticated with the old key, and the new key replaced it.
  expect(rotateCalls).toEqual(["Bearer ak_live_old"]);
  expect(await page.evaluate(() => sessionStorage.getItem("arbiter-customer-api-key"))).toBe("ak_live_new");
  expect(await page.evaluate(() => localStorage.getItem("arbiter-customer-api-key"))).toBeNull();
});

test("cancelling the confirmation does not rotate the key", async ({ page }) => {
  const rotateCalls = [];
  await mockBackend(page, rotateCalls);
  await signIn(page);

  page.once("dialog", (dialog) => dialog.dismiss());
  await page.click("#btn-rotate-key");

  await expect(page.locator("#rotated-key-row")).toBeHidden();
  expect(rotateCalls).toEqual([]);
  expect(await page.evaluate(() => sessionStorage.getItem("arbiter-customer-api-key"))).toBe("ak_live_old");
});
