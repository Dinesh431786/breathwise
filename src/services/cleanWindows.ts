import { indiaAqi, type AqiCategory } from "./aqi.js";
import type { HourlyReading } from "./airQuality.js";
import { inhaledDoseMicrograms, percentReduction, type Intensity } from "./exposure.js";

export interface CleanWindowOptions {
  /** Length of the activity in whole hours (1–6). */
  durationHours: number;
  /** Earliest local hour the activity may start (0–23). */
  earliestHour: number;
  /** Latest local hour the activity may end (1–24). */
  latestHour: number;
  /** Number of non-overlapping best windows to return. */
  count: number;
  intensity: Intensity;
}

export interface TimeWindow {
  /** Local start time, "YYYY-MM-DDTHH:00". */
  start: string;
  /** Local end time (exclusive). */
  end: string;
  avgPm25: number;
  indiaAqi: number;
  category: AqiCategory;
}

export interface CleanWindowResult {
  best: TimeWindow[];
  worst: TimeWindow | null;
  /** How much less PM2.5 is inhaled doing the activity in the best window instead of right now. */
  doseVsNow: { nowMicrograms: number; bestMicrograms: number; reductionPct: number } | null;
  ventilationAdvice: string;
}

const HOUR_MS = 60 * 60 * 1000;
/** A window up to 10% dirtier than the cleanest is preferred if it comes sooner. */
const SOONER_TOLERANCE = 0.1;

/** Parse a local "YYYY-MM-DDTHH:mm" stamp as if it were UTC so arithmetic never shifts with server time zones. */
function toEpoch(localTime: string): number {
  return Date.parse(`${localTime.slice(0, 16)}:00Z`);
}

function fromEpoch(epoch: number): string {
  return new Date(epoch).toISOString().slice(0, 16);
}

function hourOf(localTime: string): number {
  return Number.parseInt(localTime.slice(11, 13), 10);
}

/** True when every hour has a PM2.5 value and the hours follow each other with no gaps. */
function isUsableRun(readings: HourlyReading[]): boolean {
  const startEpoch = toEpoch(readings[0]?.time ?? "");
  return readings.every((r, j) => r.pm25 != null && toEpoch(r.time) === startEpoch + j * HOUR_MS);
}

function makeWindow(readings: HourlyReading[]): TimeWindow {
  const values = readings.map((r) => r.pm25 ?? 0);
  const avg = values.reduce((sum, v) => sum + v, 0) / values.length;
  const aqi = indiaAqi(avg);
  const first = readings.at(0);
  const last = readings.at(-1);
  if (!first || !last) throw new RangeError("A time window needs at least one hourly reading");
  return {
    start: first.time.slice(0, 16),
    end: fromEpoch(toEpoch(last.time) + HOUR_MS),
    avgPm25: Math.round(avg),
    indiaAqi: aqi.value,
    category: aqi.category,
  };
}

function ventilationAdviceFor(bestPm25: number | undefined): string {
  if (bestPm25 === undefined) return "No forecast available — keep windows closed during visible haze.";
  if (bestPm25 <= 60) return "Air out the home for 15–20 minutes during the cleanest window.";
  if (bestPm25 <= 120)
    return "Only a brief 5–10 minute cross-ventilation during the cleanest window; keep windows shut otherwise.";
  return "Keep windows closed all day; use kitchen/bathroom exhaust fans for fresh air instead.";
}

/**
 * Finds the cleanest contiguous time windows in the hourly forecast — the core
 * "when should we go out / exercise / open windows" answer.
 */
export function findCleanWindows(
  hourly: HourlyReading[],
  currentPm25: number,
  options: CleanWindowOptions,
): CleanWindowResult {
  const { durationHours, earliestHour, latestHour, count, intensity } = options;
  const candidates: TimeWindow[] = [];

  for (let i = 0; i + durationHours <= hourly.length; i++) {
    const slice = hourly.slice(i, i + durationHours);
    const first = slice[0];
    if (!first || !isUsableRun(slice)) continue;
    const startHour = hourOf(first.time);
    const endHour = startHour + durationHours;
    if (startHour < earliestHour || endHour > latestHour) continue;
    candidates.push(makeWindow(slice));
  }

  const ascending = [...candidates].sort((a, b) => a.avgPm25 - b.avgPm25 || a.start.localeCompare(b.start));
  // Sooner beats marginally cleaner: a family can act on today or tomorrow, not the day after.
  const cleanestAvg = ascending[0]?.avgPm25 ?? 0;
  const nearlyAsClean = ascending.filter((w) => w.avgPm25 <= cleanestAvg * (1 + SOONER_TOLERANCE));
  const soonest = nearlyAsClean.sort((a, b) => a.start.localeCompare(b.start))[0];
  const ordered = soonest ? [soonest, ...ascending.filter((w) => w !== soonest)] : ascending;

  const best: TimeWindow[] = [];
  for (const window of ordered) {
    if (best.length >= count) break;
    const overlaps = best.some((b) => window.start < b.end && b.start < window.end);
    if (!overlaps) best.push(window);
  }
  const worst = ascending.at(-1) ?? null;

  const top = best[0];
  const doseVsNow = top
    ? (() => {
        const nowMicrograms = inhaledDoseMicrograms(currentPm25, durationHours, intensity);
        const bestMicrograms = inhaledDoseMicrograms(top.avgPm25, durationHours, intensity);
        return { nowMicrograms, bestMicrograms, reductionPct: percentReduction(nowMicrograms, bestMicrograms) };
      })()
    : null;

  return { best, worst, doseVsNow, ventilationAdvice: ventilationAdviceFor(top?.avgPm25) };
}
