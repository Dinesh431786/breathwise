/**
 * Central runtime configuration. Every value can be overridden with an
 * environment variable so the same build runs locally, in tests and on Vercel.
 */
export interface AppConfig {
  port: number;
  geminiApiKey: string;
  primaryModel: string;
  fallbackModel: string;
  /** Gemini thinking level: LOW (default), MEDIUM or HIGH. */
  thinkingLevel: string;
  /** Maximum model turns the agent may take for one user message. */
  maxAgentSteps: number;
  /** Timeout for each call to an external data API (ms). */
  upstreamTimeoutMs: number;
  /** Timeout for each Gemini request (ms) — primary model turns use the shorter one. */
  modelTimeoutMs: number;
  primaryTurnTimeoutMs: number;
  /** Requests per minute allowed per client IP on /api/chat. */
  chatRateLimitPerMinute: number;
}

function readInt(name: string, fallback: number): number {
  const raw = process.env[name];
  const value = raw === undefined ? Number.NaN : Number.parseInt(raw, 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export function loadConfig(): AppConfig {
  return {
    port: readInt("PORT", 3000),
    geminiApiKey: process.env.GEMINI_API_KEY?.trim() ?? "",
    primaryModel: process.env.GEMINI_MODEL?.trim() || "gemini-4-hydrogen",
    fallbackModel: process.env.GEMINI_FALLBACK_MODEL?.trim() || "gemini-3.5-flash-lite",
    thinkingLevel: process.env.GEMINI_THINKING_LEVEL?.trim() || "LOW",
    maxAgentSteps: readInt("AGENT_MAX_STEPS", 6),
    upstreamTimeoutMs: readInt("UPSTREAM_TIMEOUT_MS", 8000),
    modelTimeoutMs: readInt("MODEL_TIMEOUT_MS", 25000),
    primaryTurnTimeoutMs: readInt("PRIMARY_TURN_TIMEOUT_MS", 15000),
    chatRateLimitPerMinute: readInt("CHAT_RATE_LIMIT_PER_MINUTE", 15),
  };
}
