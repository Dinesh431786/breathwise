import { describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { createToolHandlers, isToolName, stepLabel, toolDeclarations, type ToolContext } from "../src/agent/tools.js";
import { validPlan } from "./fixtures.js";
import { diurnalPm25, fakeFetch, makeAirPayload } from "./helpers.js";

function setup(lat = 28.61) {
  const { impl, calls } = fakeFetch({
    "geocoding-api": {
      results: [
        { name: "Delhi", latitude: lat, longitude: 77.21, country: "India", country_code: "IN", admin1: "Delhi" },
      ],
    },
    "air-quality-api": makeAirPayload({ currentTime: "2026-11-29T08:00", pm25: diurnalPm25(72) }),
  });
  const handlers = createToolHandlers({ timeoutMs: 1000, fetchImpl: impl });
  const ctx: ToolContext = { windows: [] };
  return { handlers, ctx, calls };
}

describe("tool declarations", () => {
  it("declares every tool with a JSON schema", () => {
    const names = toolDeclarations.map((d) => d.name);
    expect(names).toEqual(["find_location", "get_air_quality", "find_clean_windows", "estimate_impact", "show_plan"]);
    for (const declaration of toolDeclarations) {
      expect(declaration.parametersJsonSchema).toMatchObject({ type: "object" });
      expect(declaration.description!.length).toBeGreaterThan(20);
    }
    expect(isToolName("show_plan")).toBe(true);
    expect(isToolName("delete_everything")).toBe(false);
  });

  it("produces readable step labels", () => {
    expect(stepLabel("find_location", { place: "Pune" })).toBe("Located “Pune”");
    expect(stepLabel("find_clean_windows", { activity: "yoga" })).toMatch(/yoga/);
  });
});

describe("tool handlers", () => {
  it("find_location stores the place in context", async () => {
    const { handlers, ctx } = setup(28.611);
    const result = (await handlers.find_location({ place: "Delhi" }, ctx)) as { found: boolean };
    expect(result.found).toBe(true);
    expect(ctx.place?.name).toBe("Delhi");
  });

  it("get_air_quality returns a grounded summary with cigarette equivalent", async () => {
    const { handlers, ctx } = setup();
    const summary = (await handlers.get_air_quality({ latitude: 28.62, longitude: 77.21 }, ctx)) as Record<
      string,
      unknown
    >;
    // PM2.5 260 µg/m³ is above CPCB's 250 threshold → "Severe".
    expect(summary).toMatchObject({
      pm25: 260,
      india_aqi: { category: "Severe" },
      next_24h: { cleanest_hour: { time: "2026-11-29T13:00" } },
    });
    expect(summary.cigarettes_equivalent_if_breathed_24h).toBeGreaterThan(5);
    expect(ctx.air).toBeDefined();
  });

  it("find_clean_windows filters by day and records the result", async () => {
    const { handlers, ctx } = setup();
    const result = (await handlers.find_clean_windows(
      {
        latitude: 28.63,
        longitude: 77.21,
        activity: "kids play",
        duration_hours: 2,
        intensity: "moderate",
        day: "tomorrow",
      },
      ctx,
    )) as { best: { start: string }[] };
    expect(result.best[0]!.start.startsWith("2026-11-30")).toBe(true);
    expect(ctx.windows).toHaveLength(1);
  });

  it("looks ahead to tomorrow when only dirty hours are left today", async () => {
    const { impl } = fakeFetch({
      "air-quality-api": makeAirPayload({ currentTime: "2026-11-29T19:00", pm25: diurnalPm25(72) }),
    });
    const handlers = createToolHandlers({ timeoutMs: 1000, fetchImpl: impl });
    const ctx: ToolContext = { windows: [] };
    const result = (await handlers.find_clean_windows(
      {
        latitude: 21.5,
        longitude: 78.5,
        activity: "evening walk",
        duration_hours: 1,
        intensity: "light",
        day: "today",
      },
      ctx,
    )) as { best: { start: string }[]; note?: string };
    expect(result.best[0]!.start).toBe("2026-11-30T13:00");
    expect(result.note).toMatch(/tomorrow/);
  });

  it("estimate_impact uses live PM2.5, never a model-supplied value", async () => {
    const { handlers, ctx } = setup();
    const result = (await handlers.estimate_impact(
      {
        latitude: 28.64,
        longitude: 77.21,
        actions: ["kitchen_exhaust"],
        commute: { from_mode: "two_wheeler", to_mode: "metro", one_way_km: 10 },
      },
      ctx,
    )) as Record<string, unknown>;
    expect(result.ambient_pm25).toBe(260);
    expect(result.actions).toHaveLength(1);
    const commute = result.commute as { co2SavedKgPerDay: number };
    expect(commute.co2SavedKgPerDay).toBeGreaterThan(0);
  });

  it("rejects invalid arguments with a validation error", async () => {
    const { handlers, ctx } = setup();
    await expect(handlers.get_air_quality({ latitude: 999, longitude: 0 }, ctx)).rejects.toBeInstanceOf(ZodError);
    await expect(handlers.find_location({ place: "" }, ctx)).rejects.toBeInstanceOf(ZodError);
    await expect(
      handlers.estimate_impact({ latitude: 1, longitude: 1, actions: ["rm -rf"] }, ctx),
    ).rejects.toBeInstanceOf(ZodError);
  });

  it("show_plan validates and stores the plan", async () => {
    const { handlers, ctx } = setup();
    await expect(handlers.show_plan({ ...validPlan, risk_level: "apocalyptic" }, ctx)).rejects.toBeInstanceOf(ZodError);
    expect(await handlers.show_plan(validPlan, ctx)).toEqual({ displayed: true });
    expect(ctx.plan?.headline).toBe(validPlan.headline);
  });
});
