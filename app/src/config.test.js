import { describe, it, expect } from 'vitest';
import {
  DEFAULT_BACKEND_URL,
  DEFAULT_HORIZON_URL,
  DEFAULT_SOROBAN_RPC_URL,
  resolveBackendUrl,
  assertProductionConfig,
} from './config.js';

describe('config', () => {
  describe('defaults', () => {
    it('keeps the local dev defaults for every endpoint', () => {
      expect(DEFAULT_BACKEND_URL).toBe('http://localhost:4000');
      expect(DEFAULT_HORIZON_URL).toBe('https://horizon-testnet.stellar.org');
      expect(DEFAULT_SOROBAN_RPC_URL).toBe('https://soroban-testnet.stellar.org');
    });
  });

  describe('resolveBackendUrl', () => {
    it('falls back to the dev default when nothing is set', () => {
      expect(resolveBackendUrl({}, {})).toBe(DEFAULT_BACKEND_URL);
    });

    it('prefers the Vite env over process.env', () => {
      expect(
        resolveBackendUrl(
          { VITE_BACKEND_URL: 'https://api.arbiter.example' },
          { VITE_BACKEND_URL: 'https://process.arbiter.example' },
        ),
      ).toBe('https://api.arbiter.example');
    });

    it('falls back to process.env when the Vite env is empty', () => {
      expect(
        resolveBackendUrl({}, { VITE_BACKEND_URL: 'https://process.arbiter.example' }),
      ).toBe('https://process.arbiter.example');
    });
  });

  describe('assertProductionConfig', () => {
    const publicUrl = { VITE_BACKEND_URL: 'https://api.arbiter.example' };

    it('does nothing outside production mode, even with no backend set', () => {
      expect(() => assertProductionConfig({}, 'development')).not.toThrow();
      expect(() => assertProductionConfig({}, 'staging')).not.toThrow();
    });

    it('passes in production with a public backend URL', () => {
      expect(() => assertProductionConfig(publicUrl, 'production')).not.toThrow();
    });

    it('throws in production when VITE_BACKEND_URL is unset or empty', () => {
      expect(() => assertProductionConfig({}, 'production')).toThrow(/VITE_BACKEND_URL is not set/);
      expect(() => assertProductionConfig({ VITE_BACKEND_URL: '' }, 'production')).toThrow(
        /VITE_BACKEND_URL is not set/,
      );
    });

    it('throws in production when VITE_BACKEND_URL points at localhost', () => {
      for (const url of [
        'http://localhost:4000',
        'http://127.0.0.1:4000',
        'http://[::1]:4000',
        'http://0.0.0.0:4000',
      ]) {
        expect(() => assertProductionConfig({ VITE_BACKEND_URL: url }, 'production')).toThrow(
          /points at localhost/,
        );
      }
    });

    it('throws in production when VITE_BACKEND_URL is not a valid URL', () => {
      expect(() => assertProductionConfig({ VITE_BACKEND_URL: '/api' }, 'production')).toThrow(
        /not a valid URL/,
      );
    });

    it('bypasses all checks with ALLOW_LOCAL_BACKEND=1', () => {
      expect(() =>
        assertProductionConfig({ ALLOW_LOCAL_BACKEND: '1' }, 'production'),
      ).not.toThrow();
      expect(() =>
        assertProductionConfig(
          { ALLOW_LOCAL_BACKEND: '1', VITE_BACKEND_URL: 'http://localhost:4000' },
          'production',
        ),
      ).not.toThrow();
    });
  });
});
