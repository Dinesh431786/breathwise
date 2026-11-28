import { describe, expect, it } from "vitest";
import { cigarettesPerDay, inhaledDoseMicrograms, percentReduction } from "../src/services/exposure.js";
import { ACTION_IMPACTS, HOME_ACTIONS, compareCommute, describeActions } from "../src/services/impact.js";

describe("exposure maths", () => {
  it("converts PM2.5 into cigarette equivalents (22 µg/m³ ≈ 1 cigarette/day)", () => {
    expect(cigarettesPerDay(22)).toBe(1);
    expect(cigarettesPerDay(198)).toBe(9);
    expect(cigarettesPerDay(0)).toBe(0);
  });

  it("computes inhaled dose from concentration, time and breathing rate", () => {
    expect(inhaledDoseMicrograms(100, 2, "moderate")).toBe(320);
    expect(inhaledDoseMicrograms(-10, 2, "rest")).toBe(0);
  });

  it("computes percentage reduction", () => {
    expect(percentReduction(200, 50)).toBe(75);
    expect(percentReduction(0, 10)).toBe(0);
  });
});

describe("commute comparison", () => {
  it("shows CO2 saved and lower exposure when switching from two-wheeler to metro", () => {
    const result = compareCommute("two_wheeler", "metro", 12, 200);
    expect(result.roundTripKm).toBe(24);
    expect(result.co2SavedKgPerDay).toBeCloseTo(0.5, 1);
    expect(result.co2SavedKgPerMonth).toBeCloseTo(10.6, 0);
    expect(result.inhaledPm25ChangePct).toBeLessThan(-50);
    expect(result.inhaledMicrogramsPerDay.to).toBeLessThan(result.inhaledMicrogramsPerDay.from);
    expect(result.note).toMatch(/estimates/i);
  });

  it("reports higher exposure honestly for a car-to-cycle switch", () => {
    const result = compareCommute("car", "cycle", 5, 200);
    expect(result.co2SavedKgPerDay).toBeGreaterThan(0);
    expect(result.inhaledPm25ChangePct).toBeGreaterThan(0);
  });
});

describe("home action impacts", () => {
  it("has a cited, explained entry for every action", () => {
    for (const action of HOME_ACTIONS) {
      const entry = ACTION_IMPACTS[action];
      expect(entry.title.length).toBeGreaterThan(5);
      expect(entry.impact.length).toBeGreaterThan(10);
      expect(entry.source.length).toBeGreaterThan(5);
    }
  });

  it("describes requested actions once each", () => {
    const result = describeActions(["hepa_purifier", "hepa_purifier", "skip_incense_and_coils"]);
    expect(result.map((r) => r.action)).toEqual(["hepa_purifier", "skip_incense_and_coils"]);
    expect(result[1]!.impact).toMatch(/cigarettes/);
  });
});
