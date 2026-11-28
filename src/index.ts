import express from "express";
import { AirQualityAgent } from "./agent/agent.js";
import { createGeminiClient, parseThinkingLevel } from "./agent/gemini.js";
import { loadConfig } from "./config.js";
import { createApp } from "./createApp.js";

// Local development reads secrets from .env; hosted platforms inject env vars directly.
try {
  process.loadEnvFile();
} catch {
  /* no .env file — rely on the environment */
}

const config = loadConfig();
if (!config.geminiApiKey) {
  console.warn("[startup] GEMINI_API_KEY is not set — chat requests will fail until it is configured.");
}

const agent = new AirQualityAgent({
  model: createGeminiClient(config.geminiApiKey, config.modelTimeoutMs, parseThinkingLevel(config.thinkingLevel)),
  primaryModel: config.primaryModel,
  fallbackModel: config.fallbackModel,
  maxSteps: config.maxAgentSteps,
  toolDeps: { timeoutMs: config.upstreamTimeoutMs },
  primaryTurnTimeoutMs: config.primaryTurnTimeoutMs,
  fallbackTurnTimeoutMs: config.modelTimeoutMs,
  routeFollowUpsToFallback: true,
  logger: console,
});

/** Root server: hosts the BreatheWise app (this file is the Vercel/Node entrypoint). */
const server = express();
server.disable("x-powered-by");
server.set("trust proxy", 1);
server.use(
  createApp({
    agent,
    rateLimitPerMinute: config.chatRateLimitPerMinute,
    modelName: config.primaryModel,
    logger: console,
  }),
);

if (!process.env.VERCEL) {
  server.listen(config.port, () => {
    console.info(`BreatheWise running at http://localhost:${config.port} (model: ${config.primaryModel})`);
  });
}

export default server;
