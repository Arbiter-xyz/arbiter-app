// Single source of truth for secret-bearing input ids (issue #198), shared by
// errorReporting.js's SENSITIVE_SELECTORS and sessionReplay.js's
// BLOCKED_SELECTORS so the two redaction lists can't drift apart. Any new
// field holding a secret or the admin token — on any page — goes here.
export const SENSITIVE_FIELD_IDS = [
  // main.js — worker's raw Stellar secret key
  'backup-secret',
  // main.js — payout address the worker types for withdrawTo
  'withdraw-beneficiary-input',
  // admin.js — privileged bearer token entry
  'admin-token-input',
  // demo.js — second admin-token entry on demo.html (same ADMIN_TOKEN)
  'demo-token',
  // checkout.js — revealed plaintext API key on the fiat/API-key checkout page
  'apikey-reveal-input',
  // customer.js — where customers paste their ak_live_… API key (#457)
  'customer-key-input',
  // customer.js — shows a freshly rotated API key once (#608)
  'rotated-key-input',
  // customer.js — shows the webhook signing secret once after saving (#457)
  'webhook-status',
];
