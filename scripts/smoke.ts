// Manual smoke test: runs one real agent request against Gemini + Open-Meteo.
// Usage: npx tsx scripts/smoke.ts "your question"
import { AirQualityAgent } from "../src/agent/agent.js";
import { createGeminiClient, parseThinkingLevel } from "../src/agent/gemini.js";
import { loadConfig } from "../src/config.js";

process.loadEnvFile();
const config = loadConfig();
const agent = new AirQualityAgent({
  model: createGeminiClient(config.geminiApiKey, config.modelTimeoutMs, parseThinkingLevel(config.thinkingLevel)),
  primaryModel: config.primaryModel,
  fallbackModel: config.fallbackModel,
  maxSteps: config.maxAgentSteps,
  toolDeps: { timeoutMs: config.upstreamTimeoutMs },
  primaryTurnTimeoutMs: config.primaryTurnTimeoutMs,
  fallbackTurnTimeoutMs: config.modelTimeoutMs,
  logger: console,
});

const started = Date.now();
const result = await agent.run({
  language: "English",
  messages: [{ role: "user", text: process.argv[2] ?? "Create today's clean-air plan for my household in Noida." }],
  profile: {
    city: "Noida",
    members: ["school_children", "asthma_or_copd"],
    commuteMode: "two_wheeler",
    commuteKm: 12,
    cookingFuel: "lpg",
    hasPurifier: false,
  },
});

console.log(
  JSON.stringify(
    {
      ms: Date.now() - started,
      model: result.model,
      steps: result.steps,
      reply: result.reply,
      air: result.air && { ...result.air, hourly: result.air.hourly.length },
      windows: result.windows.map((w) => ({ activity: w.activity, best: w.best, dose: w.doseVsNow })),
      plan: result.plan,
    },
    null,
    2,
  ),
);
