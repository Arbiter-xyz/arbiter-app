import { describe, expect, it } from 'vitest';
import { isSafeCheckoutUrl } from './checkoutUrl.js';

describe('isSafeCheckoutUrl', () => {
  it('accepts an https checkout session url', () => {
    expect(isSafeCheckoutUrl('https://checkout.stripe.com/c/pay/cs_test_123#abc')).toBe(true);
  });

  it.each([
    ['javascript:alert(1)'],
    ['data:text/html,<script>alert(1)</script>'],
    ['http://checkout.example.com/session'],
    ['//evil.example/session'],
    ['/relative/path'],
    ['https://user:pass@checkout.example.com/'],
    ['not a url'],
    [''],
    [null],
    [undefined],
    [42],
  ])('rejects %s', (value) => {
    expect(isSafeCheckoutUrl(value)).toBe(false);
  });
});
