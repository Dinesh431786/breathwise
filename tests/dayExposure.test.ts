import { describe, expect, it } from "vitest";
import { toDayExposure } from "../src/agent/results.js";
import type { ToolContext } from "../src/agent/tools.js";
import { INDOOR_RATIO, PURIFIER_FACTOR, estimateDayExposure } from "../src/services/dayExposure.js";
import { validPlan } from "./fixtures.js";

describe("estimateDayExposure", () => {
  it("shows a lower dose when the plan keeps windows shut, swaps the commute and moves the activity", () => {
    const result = estimateDayExposure({
      ambientAvgPm25: 200,
      hasPurifier: false,
      commute: { mode: "two_wheeler", planMode: "metro", oneWayKm: 12 },
      activity: { label: "evening walk", hours: 1, intensity: "light", usualPm25: 200, planPm25: 80 },
    });
    expect(result.plan.micrograms).toBeLessThan(result.usual.micrograms);
    expect(result.reductionPct).toBeGreaterThan(30);
    expect(result.reductionPct).toBeLessThan(70);
    expect(result.breakdown.map((b) => b.label)).toEqual([
      "Commute (Two-wheeler → Metro)",
      "Outdoor: evening walk",
      "Sleep",
      "At home, awake",
    ]);
    expect(result.note).toMatch(/Estimate/);
  });

  it("converts the dose back to cigarette equivalents consistently", () => {
    // Staying home all day: equivalent concentration = ambient × indoor ratio.
    const result = estimateDayExposure({ ambientAvgPm25: 220, hasPurifier: false });
    expect(result.usual.cigarettes).toBeCloseTo((220 * INDOOR_RATIO.usual) / 22, 1);
    expect(result.plan.cigarettes).toBeCloseTo((220 * INDOOR_RATIO.plan) / 22, 1);
  });

  it("credits a purifier during sleep in both scenarios", () => {
    const without = estimateDayExposure({ ambientAvgPm25: 200, hasPurifier: false });
    const withPurifier = estimateDayExposure({ ambientAvgPm25: 200, hasPurifier: true });
    const sleep = (r: typeof without) => r.breakdown.find((b) => b.label.startsWith("Sleep"))!;
    expect(sleep(withPurifier).usual).toBe(Math.round(sleep(without).usual * PURIFIER_FACTOR));
    expect(withPurifier.usual.micrograms).toBeLessThan(without.usual.micrograms);
  });

  it("handles clean air without dividing by zero", () => {
    const result = estimateDayExposure({ ambientAvgPm25: 0, hasPurifier: false });
    expect(result).toMatchObject({ reductionPct: 0, usual: { micrograms: 0, cigarettes: 0 } });
  });
});

describe("toDayExposure", () => {
  const hourly = Array.from({ length: 24 }, (_, i) => ({
    time: `2026-11-29T${String(i).padStart(2, "0")}:00`,
    pm25: i >= 14 && i <= 16 ? 80 : 240,
    pm10: null,
  }));
  const baseCtx = (): ToolContext => ({
    air: {
      latitude: 28.6,
      longitude: 77.2,
      timezone: "Asia/Kolkata",
      observedAt: "2026-11-29T00:00",
      current: { pm25: 240, pm10: null, no2: null, ozone: null, carbonMonoxide: null, usAqi: null },
      indiaAqi: { value: 400, category: "Very Poor", dominantPollutant: "PM2.5", healthNote: "" },
      hourly,
    },
    windows: [
      {
        activity: "airing the home",
        durationHours: 1,
        intensity: "rest",
        best: [
          { start: "2026-11-29T14:00", end: "2026-11-29T15:00", avgPm25: 80, indiaAqi: 166, category: "Moderate" },
        ],
        worst: null,
        doseVsNow: null,
        ventilationAdvice: "",
      },
      {
        activity: "evening walk",
        durationHours: 1,
        intensity: "light",
        best: [
          { start: "2026-11-29T15:00", end: "2026-11-29T16:00", avgPm25: 80, indiaAqi: 166, category: "Moderate" },
        ],
        worst: null,
        doseVsNow: null,
        ventilationAdvice: "",
      },
    ],
    commuteSwap: { from: "two_wheeler", to: "metro", oneWayKm: 12 },
    plan: validPlan as ToolContext["plan"],
  });

  it("uses the profile, the chosen commute swap and the activity window (not the airing window)", () => {
    const result = toDayExposure(baseCtx(), {
      city: "Noida",
      members: [],
      hasPurifier: false,
      commuteMode: "two_wheeler",
      commuteKm: 12,
    });
    expect(result?.breakdown.map((b) => b.label)).toContain("Commute (Two-wheeler → Metro)");
    expect(result?.breakdown.map((b) => b.label)).toContain("Outdoor: evening walk");
    expect(result!.reductionPct).toBeGreaterThan(0);
  });

  it("ignores a swap that does not start from the household's own commute", () => {
    const result = toDayExposure(baseCtx(), {
      city: "Noida",
      members: [],
      hasPurifier: false,
      commuteMode: "bus",
      commuteKm: 5,
    });
    expect(result?.breakdown[0]!.label).toBe("Commute (Bus)");
  });

  it("returns null without a plan, air data or profile", () => {
    const ctx = baseCtx();
    expect(toDayExposure(ctx, undefined)).toBeNull();
    expect(toDayExposure({ ...ctx, plan: undefined }, { city: "Noida", members: [], hasPurifier: false })).toBeNull();
    expect(toDayExposure({ ...ctx, air: undefined }, { city: "Noida", members: [], hasPurifier: false })).toBeNull();
  });
});
