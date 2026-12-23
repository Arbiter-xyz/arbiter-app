import { test, expect } from "@playwright/test";

// #637: admin Customize panel (hide and reorder nav views, kept in
// localStorage). Backend calls are stubbed.

async function stubBackend(page) {
  await page.route(/localhost:4000\/admin\//, (route) => {
    const path = new URL(route.request().url()).pathname;
    const bodies = {
      "/admin/whoami": { role: null },
    };
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(bodies[path] ?? {}),
    });
  });
}

// dispatchEvent rather than click(): it doesn't depend on hit-testing, so a
// dev-server error overlay for an unrelated page can't swallow it.
const press = (page, selector) => page.locator(selector).dispatchEvent("click");

const row = (page, label) =>
  page.locator(".admin-customize-row", { hasText: label });

const moveDown = (page, label) =>
  row(page, label).getByRole("button", { name: "↓" }).dispatchEvent("click");

const platformOrder = (page) =>
  page
    .locator('.admin-nav-group[aria-labelledby="nav-platform"] .admin-nav-link')
    .allTextContents();

async function login(page) {
  await page.fill("#admin-token-input", "secret-admin-token");
  await page.locator("#admin-login-form").evaluate((f) => f.requestSubmit());
  await expect(page.locator("#admin-shell")).toBeVisible();
}

test("Customize toggles aria-expanded and shows the panel (#637)", async ({
  page,
}) => {
  await stubBackend(page);
  await page.goto("/admin.html");
  await login(page);

  const button = page.locator("#btn-admin-customize");
  const panel = page.locator("#admin-customize-panel");
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await expect(panel).toBeHidden();

  await press(page, "#btn-admin-customize");
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await expect(panel).toBeVisible();
  await expect(row(page, "Workers")).toBeVisible();

  await press(page, "#btn-admin-customize");
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await expect(panel).toBeHidden();
});

test("unchecking a view hides its nav link, and the hidden state survives reload (#637)", async ({
  page,
}) => {
  await stubBackend(page);
  await page.goto("/admin.html");
  await login(page);

  const workersLink = page.locator('.admin-nav-link[data-view="workers"]');
  await expect(workersLink).toBeVisible();

  await press(page, "#btn-admin-customize");
  await row(page, "Workers").getByRole("checkbox").uncheck();
  await expect(workersLink).toBeHidden();

  await page.reload();
  await expect(page.locator("#admin-shell")).toBeVisible();
  await expect(workersLink).toBeHidden();
});

test("↓ moves a link below its sibling and persists across reload (#637)", async ({
  page,
}) => {
  await stubBackend(page);
  await page.goto("/admin.html");
  await login(page);

  expect(await platformOrder(page)).toEqual(["Overview", "Workers", "Payers"]);

  await press(page, "#btn-admin-customize");
  await moveDown(page, "Overview");
  await expect.poll(() => platformOrder(page)).toEqual(["Workers", "Overview", "Payers"]);

  await page.reload();
  await expect(page.locator("#admin-shell")).toBeVisible();
  await expect.poll(() => platformOrder(page)).toEqual(["Workers", "Overview", "Payers"]);
});

test("Reset to default restores the default order and visibility (#637)", async ({
  page,
}) => {
  await stubBackend(page);
  await page.goto("/admin.html");
  await login(page);

  await press(page, "#btn-admin-customize");
  await moveDown(page, "Overview");
  await row(page, "Workers").getByRole("checkbox").uncheck();
  await expect.poll(() => platformOrder(page)).toEqual(["Workers", "Overview", "Payers"]);

  await Promise.all([
    page.waitForEvent("load"),
    press(page, "#admin-customize-panel >> text=Reset to default"),
  ]);
  await expect(page.locator("#admin-shell")).toBeVisible();

  expect(
    await page.evaluate(() => localStorage.getItem("arbiter-admin-layout")),
  ).toBeNull();
  expect(await platformOrder(page)).toEqual(["Overview", "Workers", "Payers"]);
  await expect(
    page.locator('.admin-nav-link[data-view="workers"]'),
  ).toBeVisible();
});
