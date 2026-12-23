import { describe, expect, it } from 'vitest';
import { buildActivityCells, isoDate, normalizeAnalytics } from './activityHeatmap.js';

// Local-midnight Date from a YYYY-MM-DD key, so weekday checks don't depend on TZ.
const localDay = (key) => new Date(`${key}T00:00:00`);

describe('buildActivityCells (#626)', () => {
  it('starts on a Sunday and spans whole weeks up to today', () => {
    // 2026-12-18 is a Friday: 25 full weeks back to the prior Sunday + Sun..Fri.
    const cells = buildActivityCells([], { weeks: 26, today: new Date(2026, 11, 18) });
    expect(localDay(cells[0].date).getDay()).toBe(0);
    expect(cells[0].date).toBe('2026-06-21');
    expect(cells.length).toBe(25 * 7 + 5 + 1);
  });

  it('ends exactly on today, even when today is passed with a time of day', () => {
    const cells = buildActivityCells([], { today: new Date(2026, 11, 18, 15, 30) });
    expect(cells.at(-1).date).toBe('2026-12-18');
  });

  it('aligns correctly across a year boundary', () => {
    // 2027-01-02 is a Saturday; the window reaches back into 2026.
    const cells = buildActivityCells([], { weeks: 2, today: new Date(2027, 0, 2) });
    expect(localDay(cells[0].date).getDay()).toBe(0);
    expect(cells[0].date).toBe('2026-12-20');
    expect(cells.at(-1).date).toBe('2027-01-02');
  });

  it('renders a Sunday as the first cell when today is a Sunday', () => {
    const cells = buildActivityCells([], { weeks: 2, today: new Date(2026, 11, 20) });
    expect(cells[0].date).toBe('2026-12-13');
    expect(localDay(cells[0].date).getDay()).toBe(0);
    expect(cells.length).toBe(8);
  });

  it('renders days the backend does not list as level 0 with zero counts', () => {
    const cells = buildActivityCells([{ date: '2026-12-17', answers: 3, matched: 1 }], {
      weeks: 1,
      today: new Date(2026, 11, 18),
    });
    const missing = cells.find((c) => c.date === '2026-12-16');
    expect(missing).toMatchObject({ answers: 0, matched: 0, level: 0 });
    expect(missing.title).toBe('2026-12-16: 0 answers');
  });

  it('ignores backend days outside the window', () => {
    const cells = buildActivityCells([{ date: '2019-01-01', answers: 9, matched: 9 }], {
      weeks: 1,
      today: new Date(2026, 11, 18),
    });
    expect(cells.every((c) => c.level === 0)).toBe(true);
  });

  it('gives the busiest day level 4 and keeps every level within 0..4', () => {
    const cells = buildActivityCells(
      [
        { date: '2026-12-14', answers: 10, matched: 4 },
        { date: '2026-12-15', answers: 1, matched: 0 },
      ],
      { weeks: 1, today: new Date(2026, 11, 18) },
    );
    expect(cells.find((c) => c.date === '2026-12-14').level).toBe(4);
    expect(cells.find((c) => c.date === '2026-12-15').level).toBe(1);
    expect(cells.every((c) => c.level >= 0 && c.level <= 4)).toBe(true);
  });

  it('builds a title with matched count only for days the backend lists', () => {
    const cells = buildActivityCells([{ date: '2026-12-17', answers: 2, matched: 1 }], {
      weeks: 1,
      today: new Date(2026, 11, 18),
    });
    expect(cells.find((c) => c.date === '2026-12-17').title).toBe('2026-12-17: 2 answers, 1 matched');
  });
});

describe('isoDate (#626)', () => {
  it('formats local calendar days as zero-padded YYYY-MM-DD', () => {
    expect(isoDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });
});

describe('normalizeAnalytics (#626)', () => {
  it('returns [] for an empty or malformed payload', () => {
    expect(normalizeAnalytics({})).toEqual([]);
    expect(normalizeAnalytics({ daily: 'nope' })).toEqual([]);
    expect(normalizeAnalytics(null)).toEqual([]);
  });

  it('maps daily[].answered to answers and defaults missing counts to 0', () => {
    expect(normalizeAnalytics({ daily: [{ date: '2026-12-01', answered: 4, matched: 2 }, { date: '2026-12-02' }] })).toEqual([
      { date: '2026-12-01', answers: 4, matched: 2 },
      { date: '2026-12-02', answers: 0, matched: 0 },
    ]);
  });
});
