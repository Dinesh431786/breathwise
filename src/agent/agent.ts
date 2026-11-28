import type { Content, Part } from "@google/genai";
import { ZodError } from "zod";
import { indiaAqi, type AqiCategory, type AqiResult } from "../services/aqi.js";
import { cigarettesPerDay } from "../services/exposure.js";
import type { ModelClient } from "./gemini.js";
import type { Plan } from "./plan.js";
import { buildSystemInstruction, describeProfile, type HouseholdProfile } from "./prompt.js";
import { createToolHandlers, isToolName, stepLabel, toolDeclarations, type ToolContext, type ToolDeps } from "./tools.js";

export interface ChatTurn {
  role: "user" | "assistant";
  text: string;
}

export interface AgentInput {
  messages: ChatTurn[];
  profile?: HouseholdProfile;
  language: string;
}

export interface AgentStep {
  tool: string;
  label: string;
  ok: boolean;
  ms: number;
}

export interface AirCard {
  place: string | null;
  observedAt: string;
  aqi: AqiResult;
  pm25: number;
  pm10: number | null;
  no2: number | null;
  cigarettesToday: number;
  hourly: Array<{ time: string; pm25: number; aqi: number; category: AqiCategory }>;
}

export interface AgentResult {
  reply: string;
  plan: Plan | null;
  air: AirCard | null;
  windows: ToolContext["windows"];
  steps: AgentStep[];
  model: string;
}

export interface AgentOptions {
  model: ModelClient;
  primaryModel: string;
  fallbackModel?: string;
  maxSteps: number;
  toolDeps: ToolDeps;
  logger?: Pick<Console, "warn" | "info">;
  /** How long to route traffic straight to the fallback after the primary model fails (ms). */
  primaryCooldownMs?: number;
  /** Per-turn timeouts: short for the primary so a slow model fails over quickly. */
  primaryTurnTimeoutMs?: number;
  fallbackTurnTimeoutMs?: number;
  /** Send follow-up questions (not the first plan) to the faster fallback model first. */
  routeFollowUpsToFallback?: boolean;
  now?: () => number;
}

/** Live progress events, streamed to the UI while the agent works. */
export type AgentEvent =
  | { type: "model"; model: string; reason: "start" | "fallback" }
  | { type: "step"; step: AgentStep };

export interface RunHooks {
  onEvent?: (event: AgentEvent) => void;
}

/** HTTP statuses where trying the fallback model is worthwhile. */
const RETRYABLE_STATUSES = new Set([404, 408, 429, 500, 502, 503, 504]);

export function isRetryableModelError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const status = (error as { status?: unknown }).status;
  if (typeof status === "number") return RETRYABLE_STATUSES.has(status);
  const name = (error as { name?: unknown }).name;
  return name === "AbortError" || name === "TimeoutError";
}

const MAX_TURN_CHARS = 2000;

function toContents(input: AgentInput): Content[] {
  const turns = input.messages.slice(-10);
  return turns.map((turn, index) => {
    const parts: Part[] = [{ text: turn.text.slice(0, MAX_TURN_CHARS) }];
    const isLast = index === turns.length - 1;
    if (isLast && turn.role === "user" && input.profile) parts.push({ text: describeProfile(input.profile) });
    return { role: turn.role === "user" ? "user" : "model", parts };
  });
}

function toAirCard(ctx: ToolContext): AirCard | null {
  const air = ctx.air;
  if (!air) return null;
  const hourly = air.hourly
    .slice(0, 24)
    .filter((h): h is typeof h & { pm25: number } => h.pm25 != null)
    .map((h) => {
      const aqi = indiaAqi(h.pm25, h.pm10);
      return { time: h.time, pm25: Math.round(h.pm25), aqi: aqi.value, category: aqi.category };
    });
  const avg = hourly.length ? hourly.reduce((s, h) => s + h.pm25, 0) / hourly.length : air.current.pm25;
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

function describeToolError(error: unknown): string {
  if (error instanceof ZodError) {
    return `Invalid arguments: ${error.issues.map((i) => `${i.path.join(".") || "input"} ${i.message}`).join("; ")}`;
  }
  return error instanceof Error ? error.message : "Tool failed";
}

/**
 * The BreatheWise agent: Gemini decides which tools to call (and in what order),
 * we execute them, feed results back, and repeat until it answers or shows a plan.
 */
export class AirQualityAgent {
  private readonly handlers;
  /** Circuit breaker: while in the future, requests skip the primary model. */
  private primaryCooldownUntil = 0;

  constructor(private readonly options: AgentOptions) {
    this.handlers = createToolHandlers(options.toolDeps);
  }

  async run(input: AgentInput, hooks: RunHooks = {}): Promise<AgentResult> {
    const now = this.options.now ?? Date.now;
    const candidates = this.modelOrder(input, now());

    for (const [index, model] of candidates.entries()) {
      hooks.onEvent?.({ type: "model", model, reason: index === 0 ? "start" : "fallback" });
      try {
        return await this.runWithModel(model, input, hooks);
      } catch (error) {
        const next = candidates[index + 1];
        if (!next || !isRetryableModelError(error)) throw error;
        if (model === this.options.primaryModel) {
          this.primaryCooldownUntil = now() + (this.options.primaryCooldownMs ?? 180_000);
        }
        this.options.logger?.warn(`[agent] ${model} unavailable (${(error as { status?: number }).status ?? "timeout"}); trying ${next}`);
      }
    }
    throw new Error("No model available");
  }

  /**
   * Model routing: plans go to the primary (higher quality) model, quick
   * follow-ups and requests during a primary outage go to the faster fallback.
   * The other model is always kept as a backup.
   */
  private modelOrder(input: AgentInput, at: number): string[] {
    const { primaryModel, fallbackModel, routeFollowUpsToFallback } = this.options;
    if (!fallbackModel || fallbackModel === primaryModel) return [primaryModel];
    const primaryCoolingDown = at < this.primaryCooldownUntil;
    const isFollowUp = input.messages.length > 1;
    return primaryCoolingDown || (routeFollowUpsToFallback && isFollowUp) ? [fallbackModel, primaryModel] : [primaryModel, fallbackModel];
  }

  private async runWithModel(modelName: string, input: AgentInput, hooks: RunHooks): Promise<AgentResult> {
    const ctx: ToolContext = { windows: [] };
    const steps: AgentStep[] = [];
    const contents = toContents(input);
    const systemInstruction = buildSystemInstruction(input.language);
    const timeoutMs =
      modelName === this.options.primaryModel ? this.options.primaryTurnTimeoutMs : this.options.fallbackTurnTimeoutMs;
    let lastText = "";

    for (let turn = 0; turn < this.options.maxSteps; turn++) {
      const turnStarted = Date.now();
      const response = await this.options.model.generate({
        model: modelName,
        systemInstruction,
        contents,
        tools: toolDeclarations,
        timeoutMs,
      });
      this.options.logger?.info(
        `[agent] ${modelName} turn ${turn + 1}: ${Date.now() - turnStarted} ms → ${response.functionCalls.map((c) => c.name).join(", ") || "answer"}`,
      );
      if (response.text) lastText = response.text;

      if (response.functionCalls.length === 0) {
        return this.finish(lastText, ctx, steps, modelName);
      }

      if (response.content) contents.push(response.content);
      // Independent tool calls run in parallel; results keep the model's call order.
      const executed = await Promise.all(
        response.functionCalls.map(async (call) => {
          const started = Date.now();
          const args = (call.args ?? {}) as Record<string, unknown>;
          let output: Record<string, unknown>;
          let ok = true;
          try {
            if (!isToolName(call.name)) throw new Error(`Unknown tool "${call.name ?? ""}"`);
            output = { result: await this.handlers[call.name](args, ctx) };
          } catch (error) {
            ok = false;
            output = { error: describeToolError(error) };
          }
          const step: AgentStep = { tool: call.name ?? "unknown", label: stepLabel(call.name ?? "", args), ok, ms: Date.now() - started };
          hooks.onEvent?.({ type: "step", step });
          const part: Part = { functionResponse: { id: call.id, name: call.name, response: output } };
          return { step, part };
        }),
      );
      steps.push(...executed.map((e) => e.step));
      contents.push({ role: "user", parts: executed.map((e) => e.part) });

      // Showing the plan is the agent's final action for a plan request.
      if (ctx.plan) return this.finish(lastText, ctx, steps, modelName);
    }

    this.options.logger?.warn(`[agent] step limit reached with ${modelName}`);
    return this.finish(
      lastText || "I gathered the air data but couldn't finish the plan in time. Please try asking again.",
      ctx,
      steps,
      modelName,
    );
  }

  private finish(text: string, ctx: ToolContext, steps: AgentStep[], model: string): AgentResult {
    const reply = text || ctx.plan?.headline || "Sorry, I couldn't come up with an answer. Please rephrase your question.";
    return { reply, plan: ctx.plan ?? null, air: toAirCard(ctx), windows: ctx.windows, steps, model };
  }
}
