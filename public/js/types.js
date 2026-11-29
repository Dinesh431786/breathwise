/**
 * Shapes of the agent API, imported straight from the server's TypeScript so the browser and the
 * server cannot drift apart. Type-only: this module has no runtime code (checked by tsconfig.web.json).
 *
 * @typedef {import("../../src/agent/agent.js").AgentResult} AgentResult
 * @typedef {import("../../src/agent/agent.js").AgentEvent} AgentEvent
 * @typedef {import("../../src/agent/agent.js").AgentStep} AgentStep
 * @typedef {import("../../src/agent/agent.js").ChatTurn} ChatTurn
 * @typedef {import("../../src/agent/prompt.js").HouseholdProfile} HouseholdProfile
 * @typedef {import("../../src/agent/results.js").AirCard} AirCard
 * @typedef {import("../../src/agent/plan.js").Plan} Plan
 * @typedef {import("../../src/services/dayExposure.js").DayExposureResult} DayExposure
 * @typedef {AgentResult["windows"][number]} ActivityWindow
 * @typedef {ActivityWindow["best"][number]} TimeWindow
 * @typedef {{ type: "result", result: AgentResult } | { type: "error", error: string } | AgentEvent} StreamEvent
 */

export {};
