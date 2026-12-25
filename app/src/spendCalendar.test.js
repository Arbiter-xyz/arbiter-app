import { describe, expect, it } from "vitest";
import {
  SPEND_INTENSITY_FLOOR,
  aggregateDailySpend,
  spendIntensity,
} from "./spendCalendar.js";

describe("spendIntensity", () => {
  it("floors zero, negative and non-finite amounts", () => {
    expect(spendIntensity(0, 10)).toBe(SPEND_INTENSITY_FLOOR);
    expect(spendIntensity(-5, 10)).toBe(SPEND_INTENSITY_FLOOR);
    expect(spendIntensity(NaN, 10)).toBe(SPEND_INTENSITY_FLOOR);
    expect(spendIntensity(Infinity, 10)).toBe(SPEND_INTENSITY_FLOOR);
  });

  it("floors when max is zero, negative or non-finite", () => {
    expect(spendIntensity(5, 0)).toBe(SPEND_INTENSITY_FLOOR);
    expect(spendIntensity(5, -1)).toBe(SPEND_INTENSITY_FLOOR);
    expect(spendIntensity(5, NaN)).toBe(SPEND_INTENSITY_FLOOR);
  });

  it("maps the max amount to 1 and clamps amounts above max", () => {
    expect(spendIntensity(10, 10)).toBeCloseTo(1);
    expect(spendIntensity(25, 10)).toBeCloseTo(1);
  });

  it("is monotonic for increasing amounts", () => {
    const amounts = [0.5, 1, 2, 5, 10];
    const values = amounts.map((amount) => spendIntensity(amount, 10));
    expect(values[0]).toBeGreaterThan(SPEND_INTENSITY_FLOOR);
    for (let i = 1; i < values.length; i++) {
      expect(values[i]).toBeGreaterThan(values[i - 1]);
    }
  });

  it("keeps small but real spends above the floor", () => {
    expect(spendIntensity(0.5, 10)).toBeGreaterThan(SPEND_INTENSITY_FLOOR);
  });
});

describe("aggregateDailySpend", () => {
  it("sums same-day entries across the supported date fields", () => {
    const result = aggregateDailySpend([
      { createdAt: "2026-01-02T08:00:00Z", amount: 1 },
      { created_at: "2026-01-02T20:00:00Z", amount: "2.5" },
      { timestamp: "2026-01-03T00:00:00Z", amount: 4 },
    ]);
    expect(result).toEqual([
      ["2026-01-02", 3.5],
      ["2026-01-03", 4],
    ]);
  });

  it("skips records with missing, invalid or non-finite data", () => {
    const result = aggregateDailySpend([
      { amount: 1 },
      { createdAt: "not a date", amount: 1 },
      { createdAt: "2026-01-02T00:00:00Z", amount: "abc" },
      { createdAt: "2026-01-02T00:00:00Z", amount: 2 },
    ]);
    expect(result).toEqual([["2026-01-02", 2]]);
  });

  it("returns entries sorted oldest-first", () => {
    const result = aggregateDailySpend([
      { createdAt: "2026-03-01T00:00:00Z", amount: 1 },
      { createdAt: "2026-01-01T00:00:00Z", amount: 1 },
      { createdAt: "2026-02-01T00:00:00Z", amount: 1 },
    ]);
    expect(result.map(([day]) => day)).toEqual(["2026-01-01", "2026-02-01", "2026-03-01"]);
  });

  it("keeps only the last 84 days by default", () => {
    const questions = [];
    for (let i = 0; i < 100; i++) {
      const date = new Date(Date.UTC(2026, 0, 1 + i));
      questions.push({ createdAt: date.toISOString(), amount: 1 });
    }
    const result = aggregateDailySpend(questions);
    expect(result).toHaveLength(84);
    expect(result[0][0]).toBe("2026-01-17");
    expect(result.at(-1)[0]).toBe("2026-04-10");
  });

  it("honours an explicit days window", () => {
    const result = aggregateDailySpend(
      [
        { createdAt: "2026-01-01T00:00:00Z", amount: 1 },
        { createdAt: "2026-01-02T00:00:00Z", amount: 1 },
        { createdAt: "2026-01-03T00:00:00Z", amount: 1 },
      ],
      { days: 2 },
    );
    expect(result.map(([day]) => day)).toEqual(["2026-01-02", "2026-01-03"]);
  });
});
