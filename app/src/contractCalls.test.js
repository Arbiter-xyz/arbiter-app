import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// contractCalls.js reads CONTRACT_ID from import.meta.env at import time (#600).
// Stub the env before importing the module so the import does not fail.
vi.stubEnv('VITE_CONTRACT_ID', 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM');

const { buildMemo } = await import('./contractCalls.js');

// Stellar's Memo helpers are used by buildMemo; import them for assertions.
const { Memo } = await import('@stellar/stellar-sdk');

describe('buildMemo', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('returns null for null', () => {
    expect(buildMemo(null)).toBeNull();
  });

  it('returns null for an empty object', () => {
    expect(buildMemo({})).toBeNull();
  });

  it('returns null when value is empty', () => {
    expect(buildMemo({ type: 'text', value: '' })).toBeNull();
    expect(buildMemo({ type: 'id', value: '' })).toBeNull();
    expect(buildMemo({ type: 'hash', value: '' })).toBeNull();
    expect(buildMemo({ type: 'return', value: '' })).toBeNull();
  });

  it('returns Memo.id for {type:"id", value:"0"}', () => {
    const memo = buildMemo({ type: 'id', value: '0' });
    expect(memo).toBeInstanceOf(Memo);
    expect(memo.type).toBe('id');
    expect(memo.value).toBe('0');
  });

  it('returns Memo.id for u64 max', () => {
    const u64Max = '18446744073709551615';
    const memo = buildMemo({ type: 'id', value: u64Max });
    expect(memo).toBeInstanceOf(Memo);
    expect(memo.type).toBe('id');
    expect(memo.value).toBe(u64Max);
  });

  it('returns Memo.hash for a 32-byte Buffer', () => {
    const buf = Buffer.alloc(32, 0xab);
    const memo = buildMemo({ type: 'hash', value: buf });
    expect(memo).toBeInstanceOf(Memo);
    expect(memo.type).toBe('hash');
    expect(Buffer.from(memo.value).equals(buf)).toBe(true);
  });

  it('returns Memo.return for a 32-byte Buffer', () => {
    const buf = Buffer.alloc(32, 0xcd);
    const memo = buildMemo({ type: 'return', value: buf });
    expect(memo).toBeInstanceOf(Memo);
    expect(memo.type).toBe('return');
    expect(Buffer.from(memo.value).equals(buf)).toBe(true);
  });

  it('returns Memo.text for {type:"text", value:"hello"}', () => {
    const memo = buildMemo({ type: 'text', value: 'hello' });
    expect(memo).toBeInstanceOf(Memo);
    expect(memo.type).toBe('text');
    expect(memo.value).toBe('hello');
  });

  it('throws for an unknown memo type', () => {
    // Pinned behaviour: unknown types must not silently fall back to Memo.text,
    // which could attach the wrong memo kind to a payout to an exchange.
    expect(() => buildMemo({ type: 'unknown', value: 'x' })).toThrow();
  });
});