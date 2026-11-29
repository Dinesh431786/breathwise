import { BREATHING_RATE_M3_PER_HOUR, PM25_PER_CIGARETTE_DAY, percentReduction, type Intensity } from "./exposure.js";
import { COMMUTE, commuteDose, type CommuteMode } from "./impact.js";

/**
 * Daily smog-dose budget: estimates how much PM2.5 one adult in the household
 * inhales over 24 hours on a usual day versus a day that follows the plan.
 *
 * Model (deliberately simple and transparent, shown to the user as an estimate):
 * - Indoor air: indoor/outdoor PM2.5 ratio of 0.9 for a typical home with windows
 *   open, 0.5 when windows stay shut through peak hours and the home is aired only
 *   in the cleanest window; a bedroom HEPA purifier removes ~65% while sleeping.
 * - Commute: same in-vehicle exposure factors as the commute comparison.
 * - Outdoor activity: usual = at the 24-hour average level, plan = in the cleanest window.
 * - Cigarettes: dose ÷ air breathed gives the day's equivalent concentration;
 *   Berkeley Earth's 22 µg/m³ ≈ 1 cigarette converts it.
 */

export const INDOOR_RATIO = { usual: 0.9, plan: 0.5 } as const;
export const PURIFIER_FACTOR = 0.35;
const SLEEP_HOURS = 8;
/** Awake time at home: between EPA "sedentary" and "light" activity. */
const AWAKE_INDOOR_RATE = 0.5;

export interface DayExposureInput {
  /** Average outdoor PM2.5 over the next 24 hours. */
  ambientAvgPm25: number;
  hasPurifier: boolean;
  commute?: { mode: CommuteMode; planMode?: CommuteMode; oneWayKm: number };
  activity?: { label: string; hours: number; intensity: Intensity; usualPm25: number; planPm25: number };
}

export interface DoseLine {
  label: string;
  usual: number;
  plan: number;
}

export interface DayExposureResult {
  usual: { micrograms: number; cigarettes: number };
  plan: { micrograms: number; cigarettes: number };
  reductionPct: number;
  breakdown: DoseLine[];
  note: string;
}

interface Scenario {
  dose: number;
  volume: number;
}

const round1 = (n: number): number => Math.round(n * 10) / 10;

function cigarettes({ dose, volume }: Scenario): number {
  return volume > 0 ? round1(dose / volume / PM25_PER_CIGARETTE_DAY) : 0;
}

export function estimateDayExposure(input: DayExposureInput): DayExposureResult {
  const ambient = Math.max(0, input.ambientAvgPm25);
  const breakdown: DoseLine[] = [];
  const usual: Scenario = { dose: 0, volume: 0 };
  const plan: Scenario = { dose: 0, volume: 0 };
  const add = (label: string, u: { dose: number; volume: number }, p: { dose: number; volume: number }) => {
    usual.dose += u.dose;
    usual.volume += u.volume;
    plan.dose += p.dose;
    plan.volume += p.volume;
    breakdown.push({ label, usual: Math.round(u.dose), plan: Math.round(p.dose) });
  };

  // Commute (round trip).
  let usualAwayHours = 0;
  let planAwayHours = 0;
  const commute = input.commute;
  if (commute && commute.oneWayKm > 0) {
    const km = commute.oneWayKm * 2;
    const planMode = commute.planMode ?? commute.mode;
    const u = commuteDose(commute.mode, km, ambient);
    const p = commuteDose(planMode, km, ambient);
    usualAwayHours += u.minutes / 60;
    planAwayHours += p.minutes / 60;
    const rate = (mode: CommuteMode) => BREATHING_RATE_M3_PER_HOUR[COMMUTE[mode].intensity];
    add(
      planMode === commute.mode
        ? `Commute (${COMMUTE[commute.mode].label})`
        : `Commute (${COMMUTE[commute.mode].label} → ${COMMUTE[planMode].label})`,
      { dose: u.micrograms, volume: rate(commute.mode) * (u.minutes / 60) },
      { dose: p.micrograms, volume: rate(planMode) * (p.minutes / 60) },
    );
  }

  // Outdoor activity.
  const activity = input.activity;
  if (activity && activity.hours > 0) {
    const rate = BREATHING_RATE_M3_PER_HOUR[activity.intensity];
    const volume = rate * activity.hours;
    usualAwayHours += activity.hours;
    planAwayHours += activity.hours;
    add(
      `Outdoor: ${activity.label}`,
      { dose: activity.usualPm25 * volume, volume },
      { dose: activity.planPm25 * volume, volume },
    );
  }

  // Sleep (bedroom air, purifier if they own one).
  const sleepVolume = BREATHING_RATE_M3_PER_HOUR.rest * SLEEP_HOURS;
  const purifier = input.hasPurifier ? PURIFIER_FACTOR : 1;
  add(
    input.hasPurifier ? "Sleep (purifier on)" : "Sleep",
    { dose: ambient * INDOOR_RATIO.usual * purifier * sleepVolume, volume: sleepVolume },
    { dose: ambient * INDOOR_RATIO.plan * purifier * sleepVolume, volume: sleepVolume },
  );

  // Rest of the day at home.
  const usualHome = Math.max(0, 24 - SLEEP_HOURS - usualAwayHours) * AWAKE_INDOOR_RATE;
  const planHome = Math.max(0, 24 - SLEEP_HOURS - planAwayHours) * AWAKE_INDOOR_RATE;
  add(
    "At home, awake",
    { dose: ambient * INDOOR_RATIO.usual * usualHome, volume: usualHome },
    { dose: ambient * INDOOR_RATIO.plan * planHome, volume: planHome },
  );

  return {
    usual: { micrograms: Math.round(usual.dose), cigarettes: cigarettes(usual) },
    plan: { micrograms: Math.round(plan.dose), cigarettes: cigarettes(plan) },
    reductionPct: percentReduction(usual.dose, plan.dose),
    breakdown,
    note:
      "Estimate for one adult over 24 hours. Indoor PM2.5 assumed 90% of outdoor with windows open vs 50% when kept shut through peaks; " +
      "bedroom purifier removes ~65%; breathing rates from the US EPA Exposure Factors Handbook; 22 µg/m³ for a day ≈ 1 cigarette (Berkeley Earth).",
  };
}
