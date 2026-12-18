import { test, expect } from "@playwright/test";

// #641: the customer page only accepts https:// webhook URLs client-side.
// Non-https or malformed URLs must never reach the backend. Backend calls
// are stubbed; server-side SSRF validation is tracked in #264.

async function loggedInCustomer(page) {
  await page.route(/localhost:4000\//, (route) => {
    const { pathname } = new URL(route.request().url());
    const bodies = {
      "/billing/account": {
        accountId: "acct_1",
        creditBalance: "10",
        creditBalanceStroops: "100000000",
      },
      "/webhooks": { webhooks: [] },
    };
    if (route.request().method() === "POST" && pathname === "/webhooks") {
      return route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ id: "wh_1", url: route.request().postDataJSON().url, secret: "whsec_1" }),
      });
    }
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(bodies[pathname] ?? {}),
    });
  });
  await page.goto("/customer.html");
  await page.fill("#customer-key-input", "ak_live_test");
  await page.locator("#form-customer-login").evaluate((f) => f.requestSubmit());
  await expect(page.locator("#btn-webhook-save")).toBeEnabled();
}

// Records every write (POST/PUT/PATCH/DELETE) the page sends to the backend.
function trackWebhookWrites(page) {
  const writes = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (request.url().startsWith("http://localhost:4000/") && pathname.startsWith("/webhooks") && request.method() !== "GET") {
      writes.push({ method: request.method(), url: request.url(), body: request.postData() });
    }
  });
  return writes;
}

test("http:// webhook URL is rejected client-side and never sent (#641)", async ({ page }) => {
  await loggedInCustomer(page);
  const writes = trackWebhookWrites(page);

  await page.fill("#webhook-url-input", "http://example.com/hook");
  await page.click("#btn-webhook-save");

  await expect(page.locator("#webhook-status")).toHaveText("Enter a valid https:// webhook URL before saving.");
  await page.waitForTimeout(200);
  expect(writes).toHaveLength(0);
});

test("malformed webhook URL is rejected and never sent (#641)", async ({ page }) => {
  await loggedInCustomer(page);
  const writes = trackWebhookWrites(page);

  // type=url blocks the browser's own submit for this value, so the JS
  // handler never runs and no status message is shown; either way nothing
  // is sent. Bypass native validation to exercise the JS check too.
  await page.locator("#form-webhook").evaluate((f) => f.setAttribute("novalidate", ""));
  await page.fill("#webhook-url-input", "not a url");
  await page.click("#btn-webhook-save");

  await expect(page.locator("#webhook-status")).toHaveText("Enter a valid https:// webhook URL before saving.");
  await page.waitForTimeout(200);
  expect(writes).toHaveLength(0);
});

test("https:// webhook URL is saved with exactly one POST (#641)", async ({ page }) => {
  await loggedInCustomer(page);
  const writes = trackWebhookWrites(page);

  await page.fill("#webhook-url-input", "https://example.com/hook");
  await page.click("#btn-webhook-save");

  await expect(page.locator("#webhook-status")).toContainText("Saved");
  expect(writes).toHaveLength(1);
  expect(writes[0].method).toBe("POST");
  expect(writes[0].url).toBe("http://localhost:4000/webhooks");
  expect(JSON.parse(writes[0].body).url).toBe("https://example.com/hook");
});
