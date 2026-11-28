/**
 * India National Air Quality Index (NAQI, CPCB) for particulate matter.
 *
 * CPCB defines breakpoints on 24-hour averages; we apply them to hourly
 * readings to give an *indicative* "right now" value, which is the same
 * approach most consumer AQI apps take. Values are clamped to 0–500.
 */

export type AqiCategory = "Good" | "Satisfactory" | "Moderate" | "Poor" | "Very Poor" | "Severe";

export interface AqiResult {
  value: number;
  category: AqiCategory;
  dominantPollutant: "PM2.5" | "PM10";
  /** Short CPCB-style health statement for the category. */
  healthNote: string;
}

type Breakpoint = readonly [concLow: number, concHigh: number, indexLow: number, indexHigh: number];

const PM25_BREAKPOINTS: readonly Breakpoint[] = [
  [0, 30, 0, 50],
  [30, 60, 50, 100],
  [60, 90, 100, 200],
  [90, 120, 200, 300],
  [120, 250, 300, 400],
  [250, 380, 400, 500],
];

const PM10_BREAKPOINTS: readonly Breakpoint[] = [
  [0, 50, 0, 50],
  [50, 100, 50, 100],
  [100, 250, 100, 200],
  [250, 350, 200, 300],
  [350, 430, 300, 400],
  [430, 510, 400, 500],
];

const HEALTH_NOTES: Record<AqiCategory, string> = {
  Good: "Minimal impact.",
  Satisfactory: "Minor breathing discomfort for sensitive people.",
  Moderate: "Breathing discomfort for people with lung or heart disease, children and older adults.",
  Poor: "Breathing discomfort for most people on prolonged exposure.",
  "Very Poor": "Respiratory illness on prolonged exposure.",
  Severe: "Affects healthy people and seriously impacts those with existing diseases.",
};

/** Linear interpolation of a pollutant concentration onto the 0–500 index scale. */
export function subIndex(concentration: number, breakpoints: readonly Breakpoint[]): number {
  if (!Number.isFinite(concentration) || concentration <= 0) return 0;
  for (const [cLow, cHigh, iLow, iHigh] of breakpoints) {
    if (concentration <= cHigh) {
      return Math.round(iLow + ((concentration - cLow) * (iHigh - iLow)) / (cHigh - cLow));
    }
  }
  return 500;
}

export function categoryFor(index: number): AqiCategory {
  if (index <= 50) return "Good";
  if (index <= 100) return "Satisfactory";
  if (index <= 200) return "Moderate";
  if (index <= 300) return "Poor";
  if (index <= 400) return "Very Poor";
  return "Severe";
}

export function pm25SubIndex(pm25: number): number {
  return subIndex(pm25, PM25_BREAKPOINTS);
}

export function pm10SubIndex(pm10: number): number {
  return subIndex(pm10, PM10_BREAKPOINTS);
}

/** Indian AQI from PM2.5 and (optionally) PM10 — the higher sub-index wins, as in CPCB methodology. */
export function indiaAqi(pm25: number, pm10?: number | null): AqiResult {
  const pm25Index = pm25SubIndex(pm25);
  const pm10Index = pm10 == null ? 0 : pm10SubIndex(pm10);
  const value = Math.min(500, Math.max(pm25Index, pm10Index));
  const category = categoryFor(value);
  return {
    value,
    category,
    dominantPollutant: pm10Index > pm25Index ? "PM10" : "PM2.5",
    healthNote: HEALTH_NOTES[category],
  };
}
