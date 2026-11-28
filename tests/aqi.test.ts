import { describe, expect, it } from "vitest";
import { categoryFor, indiaAqi, pm10SubIndex, pm25SubIndex } from "../src/services/aqi.js";

describe("India AQI (CPCB)", () => {
  it.each([
    [0, 0],
    [15, 25],
    [30, 50],
    [60, 100],
    [90, 200],
    [120, 300],
    [250, 400],
    [380, 500],
    [999, 500],
  ])("maps PM2.5 %d µg/m³ to sub-index %d", (pm25, expected) => {
    expect(pm25SubIndex(pm25)).toBe(expected);
  });

  it("maps PM10 breakpoints", () => {
    expect(pm10SubIndex(50)).toBe(50);
    expect(pm10SubIndex(250)).toBe(200);
    expect(pm10SubIndex(430)).toBe(400);
  });

  it.each([
    [50, "Good"],
    [51, "Satisfactory"],
    [150, "Moderate"],
    [250, "Poor"],
    [350, "Very Poor"],
    [450, "Severe"],
  ] as const)("categorises index %d as %s", (index, category) => {
    expect(categoryFor(index)).toBe(category);
  });

  it("uses the higher of the PM2.5 and PM10 sub-indices", () => {
    const result = indiaAqi(40, 400);
    expect(result.dominantPollutant).toBe("PM10");
    expect(result.value).toBe(pm10SubIndex(400));
    expect(result.category).toBe("Very Poor");
    expect(result.healthNote).toMatch(/respiratory/i);
  });

  it("treats invalid or negative readings as zero", () => {
    expect(pm25SubIndex(Number.NaN)).toBe(0);
    expect(pm25SubIndex(-5)).toBe(0);
    expect(indiaAqi(10, null).dominantPollutant).toBe("PM2.5");
  });
});
