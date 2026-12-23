import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isNativeShell, webPushSupported } from './platform.js';

// Node test environment: stub just the window/navigator surface platform.js reads.
beforeEach(() => {
  vi.stubGlobal('window', {});
  vi.stubGlobal('navigator', {});
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('platform (#620)', () => {
  it('is not native when window.Capacitor is absent', () => {
    expect(isNativeShell()).toBe(false);
    expect(webPushSupported()).toBe(false);
  });

  it('is native and push-unsupported inside the Capacitor shell', () => {
    window.Capacitor = { isNativePlatform: () => true };
    navigator.serviceWorker = {};
    window.PushManager = function PushManager() {};

    expect(isNativeShell()).toBe(true);
    expect(webPushSupported()).toBe(false);
  });

  it('reports push unsupported in a browser without PushManager', () => {
    navigator.serviceWorker = {};

    expect(isNativeShell()).toBe(false);
    expect(webPushSupported()).toBe(false);
  });

  it('reports push supported in a browser with service worker and PushManager', () => {
    navigator.serviceWorker = {};
    window.PushManager = function PushManager() {};

    expect(isNativeShell()).toBe(false);
    expect(webPushSupported()).toBe(true);
  });

  it('treats a Capacitor object without isNativePlatform as not native, without throwing', () => {
    window.Capacitor = {};
    navigator.serviceWorker = {};
    window.PushManager = function PushManager() {};

    expect(() => isNativeShell()).not.toThrow();
    expect(isNativeShell()).toBe(false);
    expect(webPushSupported()).toBe(true);
  });
});
