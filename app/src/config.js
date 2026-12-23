// Single source of truth for the endpoints the frontend talks to (issue #633).
// Modules import these instead of repeating `import.meta.env.X || default`,
// so a production build cannot silently ship with a localhost fallback.
//
// This file is also loaded by vite.config.js (via htmlEnvFallback.js) under
// Node, where `import.meta.env` is undefined — hence the `?? {}` guard.

export const DEFAULT_BACKEND_URL = 'http://localhost:4000';
export const DEFAULT_HORIZON_URL = 'https://horizon-testnet.stellar.org';
export const DEFAULT_SOROBAN_RPC_URL = 'https://soroban-testnet.stellar.org';

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]', '0.0.0.0']);

/**
 * Resolves the backend origin from Vite env, then process.env, falling back
 * to the local dev server (matching the runtime JS client default).
 */
export function resolveBackendUrl(env = {}, processEnv = {}) {
  return env.VITE_BACKEND_URL || processEnv.VITE_BACKEND_URL || DEFAULT_BACKEND_URL;
}

const viteEnv = import.meta.env ?? {};

export const BACKEND_URL = viteEnv.VITE_BACKEND_URL || DEFAULT_BACKEND_URL;
export const HORIZON_URL = viteEnv.VITE_HORIZON_URL || DEFAULT_HORIZON_URL;
export const SOROBAN_RPC_URL = viteEnv.VITE_SOROBAN_RPC_URL || DEFAULT_SOROBAN_RPC_URL;

/**
 * Throws if a production build would ship without a real backend URL: either
 * VITE_BACKEND_URL is unset, unparseable, or points at localhost. Set
 * ALLOW_LOCAL_BACKEND=1 to bypass (CI and local production-mode smoke tests).
 */
export function assertProductionConfig(env = {}, mode) {
  if (mode !== 'production') return;
  if (env.ALLOW_LOCAL_BACKEND === '1') return;

  const raw = env.VITE_BACKEND_URL;
  if (!raw) {
    throw new Error(
      'Production build failed: VITE_BACKEND_URL is not set. Set it to the public backend origin, or ALLOW_LOCAL_BACKEND=1 to build against localhost.',
    );
  }

  let hostname;
  try {
    hostname = new URL(raw).hostname;
  } catch {
    throw new Error(`Production build failed: VITE_BACKEND_URL is not a valid URL: ${raw}`);
  }

  if (LOCAL_HOSTNAMES.has(hostname)) {
    throw new Error(
      `Production build failed: VITE_BACKEND_URL points at localhost (${raw}). Set it to the public backend origin, or ALLOW_LOCAL_BACKEND=1 to override.`,
    );
  }
}
