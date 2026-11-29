import { indiaAqi, type AqiCategory, type AqiResult } from "../services/aqi.js";
import { estimateDayExposure, type DayExposureResult } from "../services/dayExposure.js";
import { cigarettesPerDay } from "../services/exposure.js";
import type { CommuteMode } from "../services/impact.js";
import type { HouseholdProfile } from "./prompt.js";
import type { ToolContext } from "./tools.js";

/**
 * Turns what the agent gathered (tool context) into the data the UI renders:
 * the live air card and the daily smog-dose budget. Pure functions — no model calls.
 */

export interface AirCard {
  place: string | null;
  observedAt: string;
  aqi: AqiResult;
  pm25: number;
  pm10: number | null;
  no2: number | null;
  cigarettesToday: number;
  hourly: { time: string; pm25: number; aqi: number; category: AqiCategory }[];
}

/** The live air card: current India AQI, pollutants and the 48-hour hourly forecast. */
export function toAirCard(ctx: ToolContext): AirCard | null {
  const air = ctx.air;
  if (!air) return null;
  // The full 48-hour forecast the agent searches, so every clean window it picks is visible.
  const hourly = air.hourly
    .slice(0, 48)
    .filter((h): h is typeof h & { pm25: number } => h.pm25 != null)
    .map((h) => {
      const aqi = indiaAqi(h.pm25, h.pm10);
      return { time: h.time, pm25: Math.round(h.pm25), aqi: aqi.value, category: aqi.category };
    });
  // "Breathing this air for a day" uses the next 24 hours only.
  const next24 = hourly.slice(0, 24);
  const avg = next24.length ? next24.reduce((s, h) => s + h.pm25, 0) / next24.length : air.current.pm25;
  const place = ctx.place ? `${ctx.place.name}${ctx.place.region ? `, ${ctx.place.region}` : ""}` : null;
  return {
    place,
    observedAt: air.observedAt,
    aqi: air.indiaAqi,
    pm25: Math.round(air.current.pm25),
    pm10: air.current.pm10 == null ? null : Math.round(air.current.pm10),
    no2: air.current.no2 == null ? null : Math.round(air.current.no2),
    cigarettesToday: cigarettesPerDay(avg),
    hourly,
  };
}

const AIRING_ACTIVITY = /\b(air(ing)?|ventilat\w*|windows?)\b/i;

/**
 * Builds the daily smog-dose budget for a finished plan from the household
 * profile and the tool results (live forecast, clean windows, chosen commute swap).
 */
export function toDayExposure(ctx: ToolContext, profile: HouseholdProfile | undefined): DayExposureResult | null {
  if (!ctx.plan || !ctx.air || !profile) return null;
  const next24 = ctx.air.hourly
    .slice(0, 24)
    .map((h) => h.pm25)
    .filter((v): v is number => v != null);
  if (next24.length === 0) return null;
  const ambientAvgPm25 = next24.reduce((sum, v) => sum + v, 0) / next24.length;

  const activity = ctx.windows.find((w) => w.best.length > 0 && !AIRING_ACTIVITY.test(w.activity));
  const activityBest = activity?.best[0];
  const commuteMode: CommuteMode | undefined =
    profile.commuteMode && profile.commuteMode !== "work_from_home" ? profile.commuteMode : undefined;
  const planMode = ctx.commuteSwap && ctx.commuteSwap.from === commuteMode ? ctx.commuteSwap.to : undefined;

  return estimateDayExposure({
    ambientAvgPm25,
    hasPurifier: profile.hasPurifier,
    commute:
      commuteMode && profile.commuteKm ? { mode: commuteMode, planMode, oneWayKm: profile.commuteKm } : undefined,
    activity:
      activity && activityBest
        ? {
            label: activity.activity,
            hours: activity.durationHours,
            intensity: activity.intensity,
            usualPm25: ambientAvgPm25,
            planPm25: activityBest.avgPm25,
          }
        : undefined,
  });
}
