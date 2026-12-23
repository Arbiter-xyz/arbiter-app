// Shared client for the backend's /admin routes (issue #632). admin.js and
// demo.js both authenticate with the same bearer token, so the token key and
// the fetch wrapper live here once instead of drifting apart per page.
import { safeGet, safeSet, safeRemove } from './storage.js';

export const ADMIN_TOKEN_KEY = 'arbiter-admin-token';

/**
 * @param {object} opts
 * @param {string} opts.backendUrl
 * @param {string} [opts.tokenKey] session-storage key holding the token
 * @param {() => void} [opts.onUnauthorized] called once on a 401, after the
 *   token has been cleared; the page decides what to show (usually login)
 */
export function createAdminClient({
  backendUrl,
  tokenKey = ADMIN_TOKEN_KEY,
  onUnauthorized = () => {},
}) {
  const getToken = () => safeGet(tokenKey, 'session');
  const setToken = (token) => safeSet(tokenKey, token, 'session');
  const clearToken = () => safeRemove(tokenKey, 'session');

  // `options` follows fetch()'s own shape (method/headers/body) — passing none
  // preserves every existing GET-only call site's behavior exactly.
  async function fetchAdmin(path, options = {}) {
    const res = await fetch(`${backendUrl}${path}`, {
      ...options,
      headers: { Authorization: `Bearer ${getToken()}`, ...(options.headers || {}) },
    });
    if (res.status === 401) {
      clearToken();
      onUnauthorized();
      throw new Error('unauthorized');
    }
    if (!res.ok) {
      let message = `backend returned ${res.status}`;
      try {
        const body = await res.json();
        if (body && body.error) message = body.error;
      } catch {
        // body wasn't JSON (or was empty) — fall back to the generic message.
      }
      throw new Error(message);
    }
    return res.json();
  }

  return { fetchAdmin, getToken, setToken, clearToken };
}
