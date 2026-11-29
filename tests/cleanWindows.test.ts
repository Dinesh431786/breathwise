import { describe, expect, it } from "vitest";
import type { HourlyReading } from "../src/services/airQuality.js";
import { findCleanWindows } from "../src/services/cleanWindows.js";
import { diurnalPm25 } from "./helpers.js";

function hourly(values: (number | null)[], start = "2026-11-29T00:00"): HourlyReading[] {
  const base = Date.parse(`${start}:00Z`);
  return values.map((pm25, i) => ({
    time: new Date(base + i * 3_600_000).toISOString().slice(0, 16),
    pm25,
    pm10: null,
  }));
}

const defaults = { durationHours: 2, earliestHour: 6, latestHour: 21, count: 2, intensity: "moderate" as const };

describe("findCleanWindows", () => {
  it("finds the cleanest afternoon window and compares the dose with now", () => {
    const result = findCleanWindows(hourly(diurnalPm25(24)), 260, defaults);
    expect(result.best[0]).toMatchObject({ start: "2026-11-29T13:00", end: "2026-11-29T15:00", avgPm25: 73 });
    expect(result.best[0]!.category).toBe("Moderate");
    expect(result.doseVsNow?.reductionPct).toBeGreaterThan(60);
    expect(result.worst?.avgPm25).toBe(260);
  });

  it("prefers a sooner window when it is nearly as clean as a later one", () => {
    // Day 2's afternoon is 5% cleaner than day 1's — not worth waiting an extra day for.
    const twoDays = [...diurnalPm25(24), ...diurnalPm25(24).map((v) => (v < 100 ? Math.round(v * 0.95) : v))];
    const result = findCleanWindows(hourly(twoDays), 260, defaults);
    expect(result.best[0]!.start).toBe("2026-11-29T13:00");
  });

  it("still waits for a much cleaner window", () => {
    const twoDays = [...diurnalPm25(24), ...diurnalPm25(24).map((v) => (v < 100 ? Math.round(v * 0.5) : v))];
    const result = findCleanWindows(hourly(twoDays), 260, defaults);
    expect(result.best[0]!.start).toBe("2026-11-30T13:00");
  });

  it("returns non-overlapping windows", () => {
    const result = findCleanWindows(hourly(diurnalPm25(24)), 260, defaults);
    const [first, second] = result.best;
    expect(second).toBeDefined();
    expect(first!.end <= second!.start || second!.end <= first!.start).toBe(true);
  });

  it("respects the allowed hours", () => {
    const result = findCleanWindows(hourly(diurnalPm25(24)), 260, { ...defaults, earliestHour: 17, latestHour: 21 });
    for (const w of result.best) {
      expect(Number(w.start.slice(11, 13))).toBeGreaterThanOrEqual(17);
    }
  });

  it("skips windows with missing data", () => {
    const values = diurnalPm25(24).map((v, i) => (i === 13 || i === 14 ? null : v));
    const result = findCleanWindows(hourly(values), 260, defaults);
    expect(result.best[0]!.start).not.toBe("2026-11-29T13:00");
  });

  it("handles an empty forecast safely", () => {
    const result = findCleanWindows([], 200, defaults);
    expect(result.best).toEqual([]);
    expect(result.worst).toBeNull();
    expect(result.doseVsNow).toBeNull();
    expect(result.ventilationAdvice).toMatch(/keep windows closed/i);
  });

  it("tailors ventilation advice to the cleanest level", () => {
    expect(findCleanWindows(hourly(Array(24).fill(40)), 40, defaults).ventilationAdvice).toMatch(/15–20 minutes/);
    expect(findCleanWindows(hourly(Array(24).fill(100)), 100, defaults).ventilationAdvice).toMatch(/5–10 minute/);
    expect(findCleanWindows(hourly(Array(24).fill(300)), 300, defaults).ventilationAdvice).toMatch(/closed all day/);
  });
});
