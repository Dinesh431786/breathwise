/**
 * Turns air-quality numbers into impact people can feel.
 *
 * - Breathing rates: approximate adult short-term inhalation rates from the
 *   US EPA Exposure Factors Handbook (2011), Chapter 6.
 * - Cigarette equivalence: Berkeley Earth's rule of thumb that breathing
 *   22 µg/m³ of PM2.5 for 24 hours is comparable to smoking one cigarette.
 */

export type Intensity = "rest" | "light" | "moderate" | "vigorous";

export const BREATHING_RATE_M3_PER_HOUR: Readonly<Record<Intensity, number>> = {
  rest: 0.3,
  light: 0.7,
  moderate: 1.6,
  vigorous: 3.0,
};

export const PM25_PER_CIGARETTE_DAY = 22;

const round1 = (n: number): number => Math.round(n * 10) / 10;

/** Cigarettes-per-day equivalent of breathing this PM2.5 level for 24 hours. */
export function cigarettesPerDay(pm25: number): number {
  return pm25 > 0 ? round1(pm25 / PM25_PER_CIGARETTE_DAY) : 0;
}

/** Micrograms of PM2.5 inhaled for a given concentration, duration and activity level. */
export function inhaledDoseMicrograms(pm25: number, hours: number, intensity: Intensity): number {
  return Math.round(Math.max(0, pm25) * BREATHING_RATE_M3_PER_HOUR[intensity] * Math.max(0, hours));
}

/** Percentage reduction going from `before` to `after` (positive = improvement). */
export function percentReduction(before: number, after: number): number {
  if (before <= 0) return 0;
  return Math.round(((before - after) / before) * 100);
}
