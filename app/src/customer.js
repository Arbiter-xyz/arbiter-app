// API-key/fiat customer account page (issues #30, #37).
//
// #30 hadn't landed on `main` when this was picked up, so this file stands
// up the minimal page/login shell itself, per that issue's own text
// ("the two are expected to merge cleanly either order"): a "paste your API
// key" gate structurally identical to admin.js's showLogin()/showShell()/
// token-in-sessionStorage pattern, plus the account-balance view and a "top
// up" affordance against the existing POST /billing/checkout endpoint.
//
// #37 is the webhook registration/management section below. Wired against
// arbiter-backend's real contracts (issue #201):
//   GET    /webhooks                       -> { webhooks: [{ id, url, ... }] }
//   POST   /webhooks { url, description }  -> 201 { id, url, secret, ... }
//   DELETE /webhooks/:id
//   POST   /billing/checkout { successUrl, cancelUrl } -> { checkoutUrl }
// Auth: `Authorization: Bearer ak_live_…` (the API key itself), same scheme
// as the admin console's bearer token.

import { formatUsdc } from './format.js';
import { RequestTimeoutError } from './fetchTimeout.js';
import { safeGet, safeSet, safeRemove } from './storage.js';
import { fetchWithTimeout } from './fetchTimeout.js';
import { isSafeCheckoutUrl } from './checkoutUrl.js';

import { BACKEND_URL } from './config.js';
// #456: after a successful checkout, re-fetch the balance once more after
// this long, since it's credited by the payment webhook, not the redirect.
const CHECKOUT_REFRESH_MS = 5000;
const KEY_STORAGE = 'arbiter-customer-api-key';
// #283: a hung backend connection previously left buttons disabled forever
// with no escape path. Mirror status.js's AbortController timeout so every
// billing fetch fails fast and the loading state resets.
const REQUEST_TIMEOUT_MS = 15000;

const el = {
  login: document.getElementById('panel-login'),
  account: document.getElementById('panel-account'),
  loginForm: document.getElementById('form-customer-login'),
  keyInput: document.getElementById('customer-key-input'),
  btnLogin: document.getElementById('btn-customer-login'),
  loginStatus: document.getElementById('customer-login-status'),
  btnLogout: document.getElementById('btn-customer-logout'),
  accountId: document.getElementById('account-id'),
  creditBalance: document.getElementById('credit-balance'),
  creditBalanceStroops: document.getElementById('credit-balance-stroops'),
  btnTopUp: document.getElementById('btn-top-up'),
  btnRotateKey: document.getElementById('btn-rotate-key'),
  rotateKeyStatus: document.getElementById('rotate-key-status'),
  rotatedKeyRow: document.getElementById('rotated-key-row'),
  rotatedKey: document.getElementById('rotated-key-input'),
  btnRotatedKeyCopy: document.getElementById('btn-rotated-key-copy'),
  rotatedKeyCopyStatus: document.getElementById('rotated-key-copy-status'),
  webhookForm: document.getElementById('form-webhook'),
  webhookInput: document.getElementById('webhook-url-input'),
  btnWebhookSave: document.getElementById('btn-webhook-save'),
  btnWebhookDelete: document.getElementById('btn-webhook-delete'),
  webhookStatus: document.getElementById('webhook-status'),
  webhookSecretRow: document.getElementById('webhook-secret-row'),
  webhookSecret: document.getElementById('webhook-secret'),
  btnWebhookSecretCopy: document.getElementById('btn-webhook-secret-copy'),
  webhookSecretCopyStatus: document.getElementById('webhook-secret-copy-status'),
  log: document.getElementById('log'),
};

function log(message) {
  const li = document.createElement('li');
  li.textContent = `[${new Date().toLocaleTimeString()}] ${message}`;
  el.log.prepend(li);
}

function showLogin(message = '') {
  el.login.classList.remove('hidden');
  el.account.classList.add('hidden');
  el.loginStatus.textContent = message;
}

function showAccount() {
  el.login.classList.add('hidden');
  el.account.classList.remove('hidden');
}

async function fetchCustomer(path, options = {}) {
  const key = safeGet(KEY_STORAGE, 'session');
  // #455: every request gets the #283 deadline, so a hung connection rejects
  // and the callers' finally blocks re-enable their buttons.
  const res = await fetchWithTimeout(
    `${BACKEND_URL}${path}`,
    { ...options, headers: { Authorization: `Bearer ${key}`, ...(options.headers || {}) } },
    REQUEST_TIMEOUT_MS,
  );
  if (res.status === 401) {
    safeRemove(KEY_STORAGE, 'session');
    showLogin('That API key was rejected — try again.');
    throw new Error('unauthorized');
  }
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `backend returned ${res.status}`);
  return res.status === 204 ? null : res.json();
}

async function loadAccount() {
  try {
    const account = await fetchCustomer('/billing/account');
    el.accountId.textContent = account.accountId;
    // #677: formatted, and — rather than "undefined USDC" when absent.
    const balance = formatUsdc(account.creditBalance);
    el.creditBalance.textContent = balance === '—' ? '—' : `${balance} USDC`;
    el.creditBalanceStroops.textContent =
      account.creditBalanceStroops === undefined || account.creditBalanceStroops === null
        ? '—'
        : `${account.creditBalanceStroops} stroops`;
    showAccount();
    await loadWebhook();
  } catch (err) {
    if (err.message === 'unauthorized') return; // fetchCustomer already showed the login message
    log(`Could not load account: ${err.message}`);
    // #677: a failed sign-in must be visible where the user is looking.
    if (el.account.classList.contains('hidden')) {
      showLogin(
        err instanceof RequestTimeoutError || err.name === 'RequestTimeoutError'
          ? "Couldn't reach Arbiter — try again."
          : `Couldn't sign in: ${err.message}`,
      );
    }
  }
}

// The backend keeps a list of webhooks per account; this page manages the
// most recent one, so remember its id for DELETE /webhooks/:id.
let currentWebhookId = null;

async function loadWebhook() {
  try {
    const { webhooks = [] } = await fetchCustomer('/webhooks');
    const current = webhooks[webhooks.length - 1];
    currentWebhookId = current?.id ?? null;
    const url = current?.url;
    el.webhookInput.value = url || '';
    el.webhookStatus.textContent = url ? `Currently registered: ${url}` : 'No webhook registered yet.';
  } catch (err) {
    if (err.message !== 'unauthorized') el.webhookStatus.textContent = `Could not load webhook: ${err.message}`;
  }
}

// #264: this is a UX pre-check only — the backend is the real SSRF
// enforcement point (it must reject loopback/private/link-local targets
// before ever dialing them). Still, reject obviously non-public hosts here
// so the user gets immediate feedback instead of a round-trip rejection.
function isPrivateOrLoopbackHost(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost')) return true;
  if (host === '::1' || host === '::' || host === '0.0.0.0') return true;
  // IPv6 unique-local (fc00::/7) and link-local (fe80::/10).
  if (/^f[cd][0-9a-f]{2}:/.test(host) || /^fe[89ab][0-9a-f]:/.test(host)) return true;
  // IPv4 literal: loopback, private, link-local, CGNAT, and 0.0.0.0/8.
  const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 169 && b === 254) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  return false;
}

// Same allowed-origin-style caution billing.js's isAllowedRedirectUrl()
// already applies to successUrl/cancelUrl — don't silently accept a URL the
// backend will just reject. Client-side, we can only check shape: https-only,
// well-formed, and not an obviously internal host.
function isPlausibleWebhookUrl(value) {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:') return false;
    if (!parsed.hostname) return false;
    if (isPrivateOrLoopbackHost(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

async function login() {
  const key = el.keyInput.value.trim();
  if (!key || el.btnLogin.disabled) return;
  el.btnLogin.disabled = true;
  try {
    if (!safeSet(KEY_STORAGE, key, 'session')) {
      showLogin("Couldn't keep the API key — browser storage is blocked. Allow site data and try again.");
      return;
    }
    el.loginStatus.textContent = '';
    await loadAccount();
  } finally {
    el.btnLogin.disabled = false;
  }
}

async function saveWebhook() {
  if (el.btnWebhookSave.disabled) return;
  const url = el.webhookInput.value.trim();
  if (!isPlausibleWebhookUrl(url)) {
    el.webhookStatus.textContent = 'Enter a valid public https:// webhook URL before saving.';
    return;
  }
  el.btnWebhookSave.disabled = true;
  try {
    const previousId = currentWebhookId;
    const created = await fetchCustomer('/webhooks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, description: 'Settlement webhook (customer page)' }),
    });
    currentWebhookId = created.id;
    if (created.secret) {
      el.webhookSecret.value = created.secret;
      el.webhookSecretRow.hidden = false;
      el.webhookSecretCopyStatus.textContent = '';
    }
    // Replace rather than accumulate: drop the one this page was showing.
    if (previousId) await fetchCustomer(`/webhooks/${encodeURIComponent(previousId)}`, { method: 'DELETE' });
    el.webhookStatus.textContent = `Saved — Arbiter will call ${url} on settlement.`;
    log('Webhook saved.');
  } catch (err) {
    if (err.message !== 'unauthorized') el.webhookStatus.textContent = `Could not save webhook: ${err.message}`;
  } finally {
    el.btnWebhookSave.disabled = false;
  }
}

// #518: the login and webhook rows are now <form>s so Enter submits them.
// Their buttons are type=submit, so the form submit handler covers clicks too.
el.loginForm.addEventListener('submit', (event) => {
  event.preventDefault();
  login();
});

el.webhookForm.addEventListener('submit', (event) => {
  event.preventDefault();
  saveWebhook();
});

el.btnWebhookSecretCopy.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(el.webhookSecret.value);
    el.webhookSecretCopyStatus.textContent = 'Signing secret copied.';
  } catch (err) {
    el.webhookSecretCopyStatus.textContent = 'Could not copy — select and copy manually.';
  }
});

el.btnWebhookDelete.addEventListener('click', async () => {
  if (!currentWebhookId || el.btnWebhookDelete.disabled) return;
  el.btnWebhookDelete.disabled = true;
  try {
    await fetchCustomer(`/webhooks/${encodeURIComponent(currentWebhookId)}`, { method: 'DELETE' });
    currentWebhookId = null;
    el.webhookInput.value = '';
    el.webhookSecretRow.hidden = true;
    el.webhookStatus.textContent = 'Webhook removed.';
    log('Webhook deleted.');
  } catch (err) {
    if (err.message !== 'unauthorized') el.webhookStatus.textContent = `Could not delete webhook: ${err.message}`;
  } finally {
    el.btnWebhookDelete.disabled = false;
  }
});

// #608: rotating replaces the key server-side, so the old one stops working
// at once. The new key is shown here once and kept only in sessionStorage.
async function rotateKey() {
  if (el.btnRotateKey.disabled) return;
  if (!window.confirm('Rotate your API key? The current key stops working immediately. Update any integration that uses it.')) return;
  el.btnRotateKey.disabled = true;
  try {
    const { apiKey } = await fetchCustomer('/billing/account/rotate-key', { method: 'POST' });
    if (!apiKey) throw new Error('backend returned no new key');
    // Reveal before storing, so the new key stays visible even if storage is blocked.
    el.rotatedKey.value = apiKey;
    el.rotatedKeyRow.hidden = false;
    el.rotatedKeyCopyStatus.textContent = '';
    const stored = safeSet(KEY_STORAGE, apiKey, 'session');
    el.rotateKeyStatus.textContent = stored
      ? 'Key rotated. Copy the new key now — it will not be shown again. The old key no longer works.'
      : "Key rotated, but this browser couldn't keep the new key. Copy it now — you'll need it to sign in again.";
    log('API key rotated.');
  } catch (err) {
    if (err.message !== 'unauthorized') el.rotateKeyStatus.textContent = `Could not rotate key: ${err.message}`;
  } finally {
    el.btnRotateKey.disabled = false;
  }
}

el.btnRotateKey.addEventListener('click', rotateKey);

el.btnRotatedKeyCopy.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(el.rotatedKey.value);
    el.rotatedKeyCopyStatus.textContent = 'API key copied.';
  } catch (err) {
    el.rotatedKey.focus();
    el.rotatedKey.select();
    el.rotatedKeyCopyStatus.textContent = `Could not copy: ${err.message}. Select and copy the key manually.`;
  }
});

el.btnLogout.addEventListener('click', () => {
  safeRemove(KEY_STORAGE, 'session');
  currentWebhookId = null;
  el.keyInput.value = '';
  el.rotatedKey.value = '';
  el.rotatedKeyRow.hidden = true;
  el.rotateKeyStatus.textContent = '';
  showLogin();
});

el.btnTopUp.addEventListener('click', async () => {
  if (el.btnTopUp.disabled) return;
  el.btnTopUp.disabled = true;
  try {
    const { checkoutUrl } = await fetchCustomer('/billing/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        successUrl: `${window.location.origin}${window.location.pathname}`,
        cancelUrl: `${window.location.origin}${window.location.pathname}`,
      }),
    });
    if (checkoutUrl) window.location.href = checkoutUrl;
  } catch (err) {
    if (err.message !== 'unauthorized') log(`Could not start checkout: ${err.message}`);
  } finally {
    el.btnTopUp.disabled = false;
  }
});

// #456: after returning from checkout, poll once for the webhook-credited balance.
if (new URLSearchParams(window.location.search).has('checkout')) {
  setTimeout(() => {
    if (safeGet(KEY_STORAGE, 'session')) loadAccount();
  }, CHECKOUT_REFRESH_MS);
}

if (safeGet(KEY_STORAGE, 'session')) {
  loadAccount();
} else {
  showLogin();
}
