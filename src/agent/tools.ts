import type { FunctionDeclaration } from "@google/genai";
import { z } from "zod";
import type { FetchLike } from "../lib/http.js";
import { getAirQuality, type AirSnapshot } from "../services/airQuality.js";
import { indiaAqi } from "../services/aqi.js";
import { findCleanWindows, type CleanWindowResult } from "../services/cleanWindows.js";
import { cigarettesPerDay, type Intensity } from "../services/exposure.js";
import { geocode, type Place } from "../services/geocode.js";
import { COMMUTE_MODES, HOME_ACTIONS, compareCommute, describeActions, type CommuteMode } from "../services/impact.js";
import { planJsonSchema, planSchema, type Plan } from "./plan.js";

/** State collected while the agent works, returned to the UI alongside the reply. */
export interface ToolContext {
  place?: Place;
  air?: AirSnapshot;
  windows: (CleanWindowResult & { activity: string; durationHours: number; intensity: Intensity })[];
  /** The commute swap the agent evaluated, reused for the daily dose budget. */
  commuteSwap?: { from: CommuteMode; to: CommuteMode; oneWayKm: number };
  plan?: Plan;
}

export interface ToolDeps {
  timeoutMs: number;
  fetchImpl?: FetchLike;
}

/** Switch a "today" search to the next 48 hours when that is more than 20% cleaner. */
const LOOK_AHEAD_THRESHOLD = 1.2;

const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);

const schemas = {
  find_location: z.object({ place: z.string().trim().min(2).max(120) }),
  get_air_quality: z.object({ latitude, longitude }),
  find_clean_windows: z.object({
    latitude,
    longitude,
    activity: z.string().trim().min(2).max(80),
    duration_hours: z.number().int().min(1).max(6),
    intensity: z.enum(["rest", "light", "moderate", "vigorous"]),
    day: z.enum(["today", "tomorrow", "next_48h"]).default("next_48h"),
    earliest_hour: z.number().int().min(0).max(23).default(6),
    latest_hour: z.number().int().min(1).max(24).default(21),
  }),
  estimate_impact: z.object({
    latitude,
    longitude,
    actions: z.array(z.enum(HOME_ACTIONS)).max(11).default([]),
    commute: z
      .object({
        from_mode: z.enum(COMMUTE_MODES),
        to_mode: z.enum(COMMUTE_MODES),
        one_way_km: z.number().min(0.5).max(100),
      })
      .optional(),
  }),
  show_plan: planSchema,
} as const;

export type ToolName = keyof typeof schemas;
export const TOOL_NAMES = Object.keys(schemas) as ToolName[];

export const toolDeclarations: FunctionDeclaration[] = [
  {
    name: "find_location",
    description:
      "Resolve a city, town or locality name to coordinates. Call this first whenever the user mentions a place.",
    parametersJsonSchema: {
      type: "object",
      properties: { place: { type: "string", description: "City or town name, e.g. 'Noida' or 'Lucknow'." } },
      required: ["place"],
    },
  },
  {
    name: "get_air_quality",
    description:
      "Live air quality at coordinates: PM2.5, PM10, NO2, India AQI (CPCB scale) with category, cigarette-equivalent of breathing today's air, and a 24-hour outlook (cleanest and dirtiest hour).",
    parametersJsonSchema: {
      type: "object",
      properties: { latitude: { type: "number" }, longitude: { type: "number" } },
      required: ["latitude", "longitude"],
    },
  },
  {
    name: "find_clean_windows",
    description:
      "Search the hourly forecast for the cleanest time windows for an activity (outdoor play, exercise, errands, school run, airing the home) and compare the PM2.5 dose against doing it right now.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        latitude: { type: "number" },
        longitude: { type: "number" },
        activity: {
          type: "string",
          description: "Short label, e.g. 'kids outdoor play', 'morning jog', 'airing the home'.",
        },
        duration_hours: { type: "integer", minimum: 1, maximum: 6 },
        intensity: {
          type: "string",
          enum: ["rest", "light", "moderate", "vigorous"],
          description: "Breathing intensity of the activity.",
        },
        day: { type: "string", enum: ["today", "tomorrow", "next_48h"] },
        earliest_hour: {
          type: "integer",
          minimum: 0,
          maximum: 23,
          description: "Earliest local start hour (default 6).",
        },
        latest_hour: { type: "integer", minimum: 1, maximum: 24, description: "Latest local end hour (default 21)." },
      },
      required: ["latitude", "longitude", "activity", "duration_hours", "intensity"],
    },
  },
  {
    name: "estimate_impact",
    description:
      "Grounded impact numbers for choices: commute mode swaps (CO2 saved and change in PM2.5 inhaled) and home actions (indoor air hacks, clean cooking/heating). Use these numbers when explaining impact — never invent figures.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        latitude: { type: "number" },
        longitude: { type: "number" },
        actions: {
          type: "array",
          description: "Home actions relevant to this household (pick 3–6).",
          items: { type: "string", enum: [...HOME_ACTIONS] },
        },
        commute: {
          type: "object",
          properties: {
            from_mode: { type: "string", enum: [...COMMUTE_MODES] },
            to_mode: { type: "string", enum: [...COMMUTE_MODES] },
            one_way_km: { type: "number" },
          },
          required: ["from_mode", "to_mode", "one_way_km"],
        },
      },
      required: ["latitude", "longitude"],
    },
  },
  {
    name: "show_plan",
    description:
      "Display the final personalised plan to the user as cards. Call exactly once per plan request, after gathering data. Do not call it for simple follow-up questions.",
    parametersJsonSchema: planJsonSchema,
  },
];

/** A string tool argument, or the fallback when the model sent something else. */
function textArg(args: Record<string, unknown>, key: string, fallback: string): string {
  const value = args[key];
  return typeof value === "string" && value.trim() !== "" ? value : fallback;
}

/** Human-readable progress label shown in the UI for each tool step. */
export function stepLabel(name: string, args: Record<string, unknown>): string {
  switch (name) {
    case "find_location":
      return `Located “${textArg(args, "place", "")}”`;
    case "get_air_quality":
      return "Fetched live air quality and 48-hour forecast";
    case "find_clean_windows":
      return `Found the cleanest hours for ${textArg(args, "activity", "the activity")}`;
    case "estimate_impact":
      return "Calculated the impact of each choice";
    case "show_plan":
      return "Built your personalised plan";
    default:
      return name;
  }
}

/** Mean of the values, or the fallback when there are none. */
function averageOr(values: number[], fallback: number): number {
  return values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : fallback;
}

/** Direction of the next six hours versus now (within ±10% counts as steady). */
function trendOf(next6Avg: number, currentPm25: number): "improving" | "worsening" | "steady" {
  if (next6Avg < currentPm25 * 0.9) return "improving";
  if (next6Avg > currentPm25 * 1.1) return "worsening";
  return "steady";
}

interface Pm25Reading {
  time: string;
  pm25: number;
}

const hourSummary = (r: Pm25Reading) => ({ time: r.time, pm25: r.pm25, india_aqi: indiaAqi(r.pm25).value });

/** Average, cleanest hour, dirtiest hour and trend of the next 24 hours; null without forecast data. */
function summariseNext24h(readings: Pm25Reading[], currentPm25: number) {
  const [first] = readings;
  if (!first) return null;
  const cleanest = readings.reduce((a, b) => (b.pm25 < a.pm25 ? b : a), first);
  const dirtiest = readings.reduce((a, b) => (b.pm25 > a.pm25 ? b : a), first);
  const next6Avg = averageOr(
    readings.slice(1, 7).map((r) => r.pm25),
    currentPm25,
  );
  return {
    average_pm25: Math.round(
      averageOr(
        readings.map((r) => r.pm25),
        currentPm25,
      ),
    ),
    cleanest_hour: hourSummary(cleanest),
    dirtiest_hour: hourSummary(dirtiest),
    next_6h_trend: trendOf(next6Avg, currentPm25),
  };
}

function summariseAir(air: AirSnapshot, place?: Place) {
  const next24 = air.hourly.slice(0, 24).flatMap((h) => (h.pm25 == null ? [] : [{ time: h.time, pm25: h.pm25 }]));
  const avg24 = averageOr(
    next24.map((r) => r.pm25),
    air.current.pm25,
  );
  return {
    place: place ? `${place.name}${place.region ? `, ${place.region}` : ""}` : undefined,
    observed_at_local: air.observedAt,
    india_aqi: air.indiaAqi,
    pm25: air.current.pm25,
    pm10: air.current.pm10,
    no2: air.current.no2,
    us_aqi: air.current.usAqi,
    cigarettes_equivalent_if_breathed_24h: cigarettesPerDay(avg24),
    next_24h: summariseNext24h(next24, air.current.pm25),
  };
}

function hoursForDay(air: AirSnapshot, day: "today" | "tomorrow" | "next_48h") {
  if (day === "next_48h") return air.hourly;
  const today = air.observedAt.slice(0, 10);
  const target =
    day === "today" ? today : new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  return air.hourly.filter((h) => h.time.startsWith(target));
}

type Handler = (args: unknown, ctx: ToolContext) => Promise<unknown>;

/** Builds the executable tool set. Each handler validates its arguments before touching any API. */
export function createToolHandlers(deps: ToolDeps): Record<ToolName, Handler> {
  return {
    async find_location(raw, ctx) {
      const { place } = schemas.find_location.parse(raw);
      const found = await geocode(place, deps.timeoutMs, deps.fetchImpl);
      if (!found)
        return { found: false, message: `No place called "${place}" was found. Ask the user to check the spelling.` };
      ctx.place = found;
      return { found: true, ...found };
    },

    async get_air_quality(raw, ctx) {
      const { latitude: lat, longitude: lon } = schemas.get_air_quality.parse(raw);
      const air = await getAirQuality(lat, lon, deps.timeoutMs, deps.fetchImpl);
      ctx.air = air;
      return summariseAir(air, ctx.place);
    },

    async find_clean_windows(raw, ctx) {
      const args = schemas.find_clean_windows.parse(raw);
      const air = await getAirQuality(args.latitude, args.longitude, deps.timeoutMs, deps.fetchImpl);
      ctx.air ??= air;
      const options = {
        durationHours: args.duration_hours,
        earliestHour: args.earliest_hour,
        latestHour: Math.max(args.latest_hour, args.earliest_hour + args.duration_hours),
        count: 2,
        intensity: args.intensity,
      };
      let result = findCleanWindows(hoursForDay(air, args.day), air.current.pm25, options);
      let note: string | undefined;
      // Late in the day "today" may only offer dirty hours; look ahead when tomorrow is clearly cleaner.
      if (args.day === "today") {
        const ahead = findCleanWindows(air.hourly, air.current.pm25, options);
        const todayBest = result.best[0]?.avgPm25 ?? Number.POSITIVE_INFINITY;
        const aheadBest = ahead.best[0]?.avgPm25 ?? Number.POSITIVE_INFINITY;
        if (todayBest > aheadBest * LOOK_AHEAD_THRESHOLD) {
          result = ahead;
          note = "Little clean air is left today, so these windows look ahead to tomorrow.";
        }
      }
      ctx.windows.push({
        activity: args.activity,
        durationHours: args.duration_hours,
        intensity: args.intensity,
        ...result,
      });
      return { activity: args.activity, current_pm25: air.current.pm25, ...(note ? { note } : {}), ...result };
    },

    async estimate_impact(raw, ctx) {
      const args = schemas.estimate_impact.parse(raw);
      // Impact is always computed against live data, never a model-supplied PM2.5 value.
      const air = await getAirQuality(args.latitude, args.longitude, deps.timeoutMs, deps.fetchImpl);
      ctx.air ??= air;
      if (args.commute) {
        ctx.commuteSwap = { from: args.commute.from_mode, to: args.commute.to_mode, oneWayKm: args.commute.one_way_km };
      }
      return {
        ambient_pm25: air.current.pm25,
        actions: describeActions(args.actions),
        commute: args.commute
          ? compareCommute(args.commute.from_mode, args.commute.to_mode, args.commute.one_way_km, air.current.pm25)
          : null,
      };
    },

    async show_plan(raw, ctx) {
      ctx.plan = await schemas.show_plan.parseAsync(raw);
      return { displayed: true };
    },
  };
}

export function isToolName(name: string | undefined): name is ToolName {
  return name !== undefined && (TOOL_NAMES as string[]).includes(name);
}
