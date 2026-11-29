import { FunctionResponse, type Content, type Part } from "@google/genai";
import { ZodError } from "zod";
import type { DayExposureResult } from "../services/dayExposure.js";
import type { ModelClient } from "./gemini.js";
import type { Plan } from "./plan.js";
import { buildSystemInstruction, describeProfile, type HouseholdProfile } from "./prompt.js";
import { toAirCard, toDayExposure, type AirCard } from "./results.js";
import {
  createToolHandlers,
  isToolName,
  stepLabel,
  toolDeclarations,
  type ToolContext,
  type ToolDeps,
} from "./tools.js";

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

export interface AgentResult {
  reply: string;
  plan: Plan | null;
  air: AirCard | null;
  windows: ToolContext["windows"];
  /** Daily smog-dose budget (usual day vs. following the plan), computed from tool data only. */
  dayExposure: DayExposureResult | null;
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
  { type: "model"; model: string; reason: "start" | "fallback" } | { type: "step"; step: AgentStep };

export interface RunHooks {
  onEvent?: (event: AgentEvent) => void;
  /** Aborted when the client goes away, so no further (billed) model turns are made. */
  signal?: AbortSignal;
}

export class AgentAbortedError extends Error {
  constructor() {
    super("Request was cancelled by the client");
    this.name = "AgentAbortedError";
  }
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
        this.options.logger?.warn(
          `[agent] ${model} unavailable (${(error as { status?: number }).status ?? "timeout"}); trying ${next}`,
        );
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
    return primaryCoolingDown || (routeFollowUpsToFallback && isFollowUp)
      ? [fallbackModel, primaryModel]
      : [primaryModel, fallbackModel];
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
      if (hooks.signal?.aborted) throw new AgentAbortedError();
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
        return this.finish(lastText, ctx, steps, modelName, input);
      }

      if (response.content) contents.push(response.content);
      // Independent tool calls run in parallel; results keep the model's call order.
      const executed = await Promise.all(
        response.functionCalls.map(async (call) => {
          const started = Date.now();
          const args = call.args ?? {};
          let output: Record<string, unknown>;
          let ok = true;
          try {
            if (!isToolName(call.name)) throw new Error(`Unknown tool "${call.name ?? ""}"`);
            output = { result: await this.handlers[call.name](args, ctx) };
          } catch (error) {
            ok = false;
            output = { error: describeToolError(error) };
          }
          const step: AgentStep = {
            tool: call.name ?? "unknown",
            label: stepLabel(call.name ?? "", args),
            ok,
            ms: Date.now() - started,
          };
          hooks.onEvent?.({ type: "step", step });
          const functionResponse = Object.assign(new FunctionResponse(), {
            id: call.id,
            name: call.name,
            response: output,
          });
          const part: Part = { functionResponse };
          return { step, part };
        }),
      );
      steps.push(...executed.map((e) => e.step));
      contents.push({ role: "user", parts: executed.map((e) => e.part) });

      // Showing the plan is the agent's final action for a plan request.
      if (ctx.plan) return this.finish(lastText, ctx, steps, modelName, input);
    }

    this.options.logger?.warn(`[agent] step limit reached with ${modelName}`);
    return this.finish(
      lastText || "I gathered the air data but couldn't finish the plan in time. Please try asking again.",
      ctx,
      steps,
      modelName,
      input,
    );
  }

  private finish(text: string, ctx: ToolContext, steps: AgentStep[], model: string, input: AgentInput): AgentResult {
    const reply =
      text || ctx.plan?.headline || "Sorry, I couldn't come up with an answer. Please rephrase your question.";
    return {
      reply,
      plan: ctx.plan ?? null,
      air: toAirCard(ctx),
      windows: ctx.windows,
      dayExposure: toDayExposure(ctx, input.profile),
      steps,
      model,
    };
  }
}
