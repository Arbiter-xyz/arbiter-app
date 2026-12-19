import { describe, expect, it } from 'vitest';
import { clampScale, MAX_SCALE, MIN_SCALE } from './a11yControls.js';

describe('clampScale (#685)', () => {
  it('keeps the scale inside 0.9–1.5 in tenths', () => {
    expect(clampScale(0.5)).toBe(MIN_SCALE);
    expect(clampScale(2)).toBe(MAX_SCALE);
    expect(clampScale(1 + 0.1 + 0.1)).toBe(1.2);
    expect(clampScale('nope')).toBe(1);
  });
});
