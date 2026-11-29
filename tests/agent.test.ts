import type { FunctionCall } from "@google/genai";
import { describe, expect, it } from "vitest";
import { AirQualityAgent, isRetryableModelError, type AgentInput } from "../src/agent/agent.js";
import type { ModelClient, ModelRequest, ModelResponse } from "../src/agent/gemini.js";
import { validPlan } from "./fixtures.js";
import { diurnalPm25, fakeFetch, makeAirPayload } from "./helpers.js";

type Step = ModelResponse | Error;

/** Model double that replays a script per model name and records each request. */
class ScriptedModel implements ModelClient {
  readonly requests: ModelRequest[] = [];
  constructor(private readonly script: Record<string, Step[]>) {}

  async generate(request: ModelRequest): Promise<ModelResponse> {
    this.requests.push({ ...request, contents: [...request.contents] });
    const next = this.script[request.model]?.shift();
    if (!next) throw new Error(`No scripted response left for ${request.model}`);
    if (next instanceof Error) throw next;
    return next;
  }
}

const call = (name: string, args: Record<string, unknown>, id = `${name}-id`): FunctionCall => ({ name, args, id });
const toolTurn = (...calls: FunctionCall[]): ModelResponse => ({
  content: { role: "model", parts: calls.map((functionCall) => ({ functionCall })) },
  functionCalls: calls,
  text: "",
});
const answer = (text: string): ModelResponse => ({
  content: { role: "model", parts: [{ text }] },
  functionCalls: [],
  text,
});
const apiError = (status: number) => Object.assign(new Error(`HTTP ${status}`), { status });

const LAT = 19.07;
const LON = 72.88;

function makeAgent(model: ModelClient, overrides: Partial<ConstructorParameters<typeof AirQualityAgent>[0]> = {}) {
  const { impl } = fakeFetch({
    "geocoding-api": {
      results: [
        { name: "Mumbai", latitude: LAT, longitude: LON, country: "India", country_code: "IN", admin1: "Maharashtra" },
      ],
    },
    "air-quality-api": makeAirPayload({ currentTime: "2026-11-29T08:00", pm25: diurnalPm25(72) }),
  });
  return new AirQualityAgent({
    model,
    primaryModel: "primary",
    fallbackModel: "fallback",
    maxSteps: 5,
    toolDeps: { timeoutMs: 1000, fetchImpl: impl },
    ...overrides,
  });
}

const planInput: AgentInput = {
  language: "Hindi",
  messages: [{ role: "user", text: "Make today's plan for Mumbai" }],
  profile: {
    city: "Mumbai",
    members: ["elderly"],
    hasPurifier: false,
    commuteMode: "bus",
    commuteKm: 8,
    cookingFuel: "lpg",
  },
};

describe("AirQualityAgent", () => {
  it("runs the tool loop and returns a grounded plan, air card and steps", async () => {
    const model = new ScriptedModel({
      primary: [
        toolTurn(call("find_location", { place: "Mumbai" })),
        toolTurn(
          call("get_air_quality", { latitude: LAT, longitude: LON }),
          call("find_clean_windows", {
            latitude: LAT,
            longitude: LON,
            activity: "evening walk",
            duration_hours: 1,
            intensity: "light",
          }),
        ),
        { ...toolTurn(call("show_plan", validPlan)), text: "Here is your plan." },
      ],
    });
    const result = await makeAgent(model).run(planInput);

    expect(result.model).toBe("primary");
    expect(result.reply).toBe("Here is your plan.");
    expect(result.plan?.risk_level).toBe("very_high");
    expect(result.air).toMatchObject({ place: "Mumbai, Maharashtra", pm25: 260 });
    expect(result.air?.hourly.length).toBe(48);
    expect(result.windows[0]?.activity).toBe("evening walk");
    expect(result.steps.map((s) => s.tool)).toEqual([
      "find_location",
      "get_air_quality",
      "find_clean_windows",
      "show_plan",
    ]);
    expect(result.steps.every((s) => s.ok)).toBe(true);

    // Tool results are sent back to the model, in call order, on the following turn.
    const secondTurnContents = model.requests[1]!.contents;
    const toolReply = secondTurnContents.at(-1)!;
    expect(toolReply.role).toBe("user");
    expect(toolReply.parts?.[0]?.functionResponse?.name).toBe("find_location");
    expect(model.requests[0]!.systemInstruction).toContain("Reply in Hindi");
  });

  it("adds the household profile to the latest user message as data", async () => {
    const model = new ScriptedModel({ primary: [answer("ok")] });
    await makeAgent(model).run(planInput);
    const parts = model.requests[0]!.contents.at(-1)!.parts!;
    expect(parts[1]!.text).toContain("Household profile");
    expect(parts[1]!.text).toContain('"commuteMode":"bus"');
  });

  it("answers follow-ups in text without a plan", async () => {
    const model = new ScriptedModel({ primary: [answer("Yes — go between 2 and 4 PM.")] });
    const result = await makeAgent(model).run({
      ...planInput,
      messages: [{ role: "user", text: "Can I jog at 3 PM?" }],
    });
    expect(result.plan).toBeNull();
    expect(result.reply).toMatch(/2 and 4 PM/);
    expect(result.steps).toEqual([]);
  });

  it("returns tool errors to the model so it can recover", async () => {
    const model = new ScriptedModel({
      primary: [
        toolTurn(call("get_air_quality", { latitude: 500, longitude: 0 }), call("launch_rockets", {})),
        answer("Sorry, try another city."),
      ],
    });
    const result = await makeAgent(model).run(planInput);
    expect(result.steps.map((s) => s.ok)).toEqual([false, false]);
    const responses = model.requests[1]!.contents.at(-1)!.parts!.map((p) => p.functionResponse?.response);
    expect(responses[0]).toHaveProperty("error", expect.stringContaining("latitude"));
    expect(responses[1]).toHaveProperty("error", expect.stringContaining("Unknown tool"));
    expect(result.reply).toBe("Sorry, try another city.");
  });

  it("falls back to the secondary model when the primary is overloaded, then skips it during cooldown", async () => {
    let now = 0;
    const model = new ScriptedModel({
      primary: [apiError(503)],
      fallback: [answer("from fallback"), answer("again from fallback")],
    });
    const agent = makeAgent(model, { now: () => now, primaryCooldownMs: 60_000 });

    expect((await agent.run(planInput)).model).toBe("fallback");
    now = 30_000;
    expect((await agent.run(planInput)).reply).toBe("again from fallback");
    expect(model.requests.filter((r) => r.model === "primary")).toHaveLength(1);
  });

  it("routes follow-up questions to the faster model when enabled", async () => {
    const model = new ScriptedModel({ fallback: [answer("quick answer")] });
    const followUp: AgentInput = {
      ...planInput,
      messages: [
        { role: "user", text: "plan please" },
        { role: "assistant", text: "Here is your plan" },
        { role: "user", text: "Can I jog at 6 AM?" },
      ],
    };
    const result = await makeAgent(model, { routeFollowUpsToFallback: true }).run(followUp);
    expect(result.model).toBe("fallback");
    expect(model.requests.every((r) => r.model === "fallback")).toBe(true);
  });

  it("emits live model and step events while working", async () => {
    const model = new ScriptedModel({
      primary: [apiError(429)],
      fallback: [toolTurn(call("find_location", { place: "Mumbai" })), answer("done")],
    });
    const events: { type: string }[] = [];
    await makeAgent(model).run(planInput, { onEvent: (e) => events.push(e) });
    expect(events).toEqual([
      { type: "model", model: "primary", reason: "start" },
      { type: "model", model: "fallback", reason: "fallback" },
      expect.objectContaining({ type: "step", step: expect.objectContaining({ tool: "find_location", ok: true }) }),
    ]);
  });

  it("includes a daily smog-dose budget with every plan", async () => {
    const model = new ScriptedModel({
      primary: [
        toolTurn(
          call("get_air_quality", { latitude: LAT, longitude: LON }),
          call("estimate_impact", {
            latitude: LAT,
            longitude: LON,
            actions: [],
            commute: { from_mode: "bus", to_mode: "metro", one_way_km: 8 },
          }),
        ),
        toolTurn(call("show_plan", validPlan)),
      ],
    });
    const result = await makeAgent(model).run(planInput);
    expect(result.dayExposure?.breakdown[0]?.label).toBe("Commute (Bus → Metro)");
    expect(result.dayExposure!.plan.micrograms).toBeLessThan(result.dayExposure!.usual.micrograms);
  });

  it("stops making model calls once the client has gone away", async () => {
    const model = new ScriptedModel({ primary: [answer("never used")] });
    const controller = new AbortController();
    controller.abort();
    await expect(makeAgent(model).run(planInput, { signal: controller.signal })).rejects.toThrow(/cancelled/);
    expect(model.requests).toHaveLength(0);
  });

  it("uses a shorter per-turn timeout for the primary model", async () => {
    const model = new ScriptedModel({ primary: [answer("hi")] });
    await makeAgent(model, { primaryTurnTimeoutMs: 1234, fallbackTurnTimeoutMs: 9999 }).run(planInput);
    expect(model.requests[0]!.timeoutMs).toBe(1234);
  });

  it("does not hide non-retryable errors", async () => {
    const model = new ScriptedModel({ primary: [apiError(400)] });
    await expect(makeAgent(model).run(planInput)).rejects.toThrow("HTTP 400");
  });

  it("stops gracefully at the step limit", async () => {
    const loop = () => toolTurn(call("find_location", { place: "Mumbai" }));
    const model = new ScriptedModel({ primary: [loop(), loop()] });
    const result = await makeAgent(model, { maxSteps: 2 }).run(planInput);
    expect(result.reply).toMatch(/couldn't finish/);
    expect(result.steps).toHaveLength(2);
  });

  it("keeps only the 10 most recent turns", async () => {
    const model = new ScriptedModel({ primary: [answer("ok")] });
    const messages = Array.from(
      { length: 15 },
      (_, i) => ({ role: i % 2 ? "assistant" : "user", text: `turn ${i}` }) as const,
    );
    await makeAgent(model).run({ ...planInput, messages: [...messages] });
    expect(model.requests[0]!.contents).toHaveLength(10);
    expect(model.requests[0]!.contents[0]!.role).toBe("model");
  });
});

describe("isRetryableModelError", () => {
  it.each([
    [{ status: 429 }, true],
    [{ status: 503 }, true],
    [{ status: 404 }, true],
    [{ status: 400 }, false],
    [{ name: "TimeoutError" }, true],
    [new Error("boom"), false],
    ["string", false],
  ])("%o → %s", (error, expected) => {
    expect(isRetryableModelError(error)).toBe(expected);
  });
});
