import { expect, it } from 'vitest';
import { formatRatio, truncateAddress } from './format.js';

it.each([null, undefined])('renders missing worker data (%s) as a dash', (value) => {
  expect(truncateAddress(value)).toBe('—');
  expect(formatRatio(value)).toBe('—');
});

it('distinguishes a zero match ratio from a missing ratio', () => {
  expect(formatRatio(0)).toBe('0.0%');
  expect(truncateAddress('')).toBe('—');
});
