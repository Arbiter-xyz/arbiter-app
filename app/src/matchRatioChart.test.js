import { describe, it, expect } from 'vitest';
import { bucketRatios, isFlaggedBucket } from './matchRatioChart.js';

describe('bucketRatios (#630)', () => {
  it('places bucket edges in the bucket they start', () => {
    expect(bucketRatios([0])[0]).toBe(1);
    expect(bucketRatios([0.1])[1]).toBe(1);
    expect(bucketRatios([0.999])[9]).toBe(1);
  });

  it('puts a ratio of exactly 1 in the last bucket', () => {
    expect(bucketRatios([1])).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
  });

  it('returns 10 zeroed buckets for no ratios', () => {
    expect(bucketRatios([])).toEqual(new Array(10).fill(0));
  });
});

describe('isFlaggedBucket (#630)', () => {
  const flagged = (t) => [...Array(10).keys()].filter((i) => isFlaggedBucket(i, t));

  it('flags buckets 0–4 for a 0.5 threshold', () => {
    expect(flagged(0.5)).toEqual([0, 1, 2, 3, 4]);
  });

  it('flags the partly-covered bucket for a 0.55 threshold', () => {
    expect(flagged(0.55)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('flags nothing for a 0 threshold', () => {
    expect(flagged(0)).toEqual([]);
  });
});
