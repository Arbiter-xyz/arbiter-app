import { describe, it, expect } from 'vitest';
import {
  scrubString,
  scrubValue,
  scrubBreadcrumb,
  scrubEvent,
} from './errorReporting.js';

// 56-char Stellar secret seed (S...)
const SECRET_SEED = 'S' + 'A'.repeat(55);
// 69-char muxed address (M...)
const MUXED_ADDRESS = 'M' + 'B'.repeat(68);
// JWT: eyJ...x.y.z
const JWT =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U';
// Two-segment arbiter-backend session token: base64url(JSON).base64url(hmac)
const SESSION_TOKEN =
  'eyJhZGRyIjoiR0FCQ0RFRiIsImV4cCI6MTc2NjY0MDAwMH0.c2lnbmF0dXJlX2htYWNfc2hhMjU2X2Jhc2U2NHVybF90YWc';
const LIVE_API_KEY = 'ak_live_' + 'a1b2c3d4'.repeat(8);
const TEST_API_KEY = 'ak_test_' + 'e5f60718'.repeat(4);

describe('scrubString', () => {
  it('redacts a 56-character Stellar secret seed', () => {
    const out = scrubString(`seed is ${SECRET_SEED} here`);
    expect(out).not.toContain(SECRET_SEED);
    expect(out).toContain('[redacted]');
  });

  it('redacts a 69-character muxed address', () => {
    const out = scrubString(`muxed ${MUXED_ADDRESS} end`);
    expect(out).not.toContain(MUXED_ADDRESS);
    expect(out).toContain('[redacted]');
  });

  it('redacts bearer tokens', () => {
    const out = scrubString('Authorization: Bearer abc.def');
    expect(out).not.toContain('abc.def');
    expect(out).toContain('[redacted]');
  });

  it('redacts JWTs', () => {
    const out = scrubString(`token=${JWT}`);
    expect(out).not.toContain(JWT);
    expect(out).toContain('[redacted]');
  });

  it('redacts bare and query-embedded two-segment backend session tokens (#587)', () => {
    expect(scrubString(`session ${SESSION_TOKEN} expired`)).toBe('session [redacted] expired');
    expect(scrubString(`https://api.example.com/v1/stream?token=${SESSION_TOKEN}`)).toBe(
      'https://api.example.com/v1/stream?token=[redacted]',
    );
  });

  it('redacts customer ak_live_ and ak_test_ API keys (#587)', () => {
    expect(scrubString(`key=${LIVE_API_KEY} and ${TEST_API_KEY}`)).toBe(
      'key=[redacted] and [redacted]',
    );
    expect(scrubString(`header ${LIVE_API_KEY.toUpperCase()}`)).toBe('header [redacted]');
  });

  it('redacts ?token=, ?apiKey=, and ?key= query values while keeping siblings and #fragments (#587)', () => {
    expect(scrubString('https://api.example.com/v1/feed?token=opaque_sess_99&x=1#live')).toBe(
      'https://api.example.com/v1/feed?token=[redacted]&x=1#live',
    );
    expect(scrubString(`https://api.example.com/v1/q?apiKey=${LIVE_API_KEY}&x=1`)).toBe(
      'https://api.example.com/v1/q?apiKey=[redacted]&x=1',
    );
    expect(scrubString('https://api.example.com/v1/q?x=1&key=short_key_42#frag')).toBe(
      'https://api.example.com/v1/q?x=1&key=[redacted]#frag',
    );
  });
});

describe('scrubValue', () => {
  it('redacts values under sensitive keys at depth', () => {
    const input = {
      ok: 'visible',
      nested: {
        secret: 'my-secret-value',
        token: 'my-token-value',
        password: 'my-password-value',
        keep: 'still-here',
      },
    };
    const out = scrubValue(input);
    expect(out.ok).toBe('visible');
    expect(out.nested.secret).toBe('[redacted]');
    expect(out.nested.token).toBe('[redacted]');
    expect(out.nested.password).toBe('[redacted]');
    expect(out.nested.keep).toBe('still-here');
  });
});

describe('scrubBreadcrumb', () => {
  it('drops ui.input breadcrumbs', () => {
    expect(scrubBreadcrumb({ category: 'ui.input', message: 'typed' })).toBeNull();
  });

  it('drops breadcrumbs targeting the backup secret', () => {
    expect(
      scrubBreadcrumb({ category: 'ui.click', data: { target: '#backup-secret' } }),
    ).toBeNull();
  });

  it('redacts tokenized fetch breadcrumb URLs while preserving other params and #fragments (#587)', () => {
    const crumb = scrubBreadcrumb({
      category: 'fetch',
      type: 'http',
      data: {
        method: 'GET',
        url: `https://api.example.com/v1/events?token=${SESSION_TOKEN}&limit=10#tail`,
        status_code: 200,
      },
    });
    expect(crumb.data.url).toBe('https://api.example.com/v1/events?token=[redacted]&limit=10#tail');
  });
});

describe('scrubEvent', () => {
  it('removes request headers/cookies/data and user', () => {
    const event = {
      user: { id: 'u1' },
      request: {
        url: 'https://example.com/path#frag',
        headers: { Authorization: 'Bearer abc.def' },
        cookies: { session: 'x' },
        data: { password: 'p' },
      },
    };
    const out = scrubEvent(event);
    expect(out.user).toBeUndefined();
    expect(out.request.headers).toBeUndefined();
    expect(out.request.cookies).toBeUndefined();
    expect(out.request.data).toBeUndefined();
    expect(out.request.url).toBe('https://example.com/path');
  });
});
