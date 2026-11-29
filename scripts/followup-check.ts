// Manual check: a follow-up asking for another language should be answered in that language.
import { AirQualityAgent } from "../src/agent/agent.js";
import { createGeminiClient, parseThinkingLevel } from "../src/agent/gemini.js";
import { loadConfig } from "../src/config.js";

process.loadEnvFile();
const c = loadConfig();
const agent = new AirQualityAgent({
  model: createGeminiClient(c.geminiApiKey, c.modelTimeoutMs, parseThinkingLevel(c.thinkingLevel)),
  primaryModel: c.fallbackModel,
  maxSteps: 6,
  toolDeps: { timeoutMs: 8000 },
});
const r = await agent.run({
  language: "English",
  profile: {
    city: "Noida",
    members: ["school_children", "asthma_or_copd", "elderly"],
    hasPurifier: false,
    commuteMode: "two_wheeler",
    commuteKm: 12,
    cookingFuel: "lpg",
  },
  messages: [
    { role: "user", text: "Create today's clean-air plan for my household in Noida." },
    {
      role: "assistant",
      text: "Noida AQI 389 Very Poor.\nPlan shown: Keep windows shut; outdoor time 3–5 PM.\n- 7–9 AM: school run with N95\n- 3–4 PM: air the home\n- 4–5 PM: evening walk",
    },
    { role: "user", text: process.argv[2] ?? "Explain the plan in Hindi" },
  ],
});
console.log("plan:", Boolean(r.plan), "| reply:", r.reply.slice(0, 260));
