/** Step 3 — the dashboard: answer-first summary, 48-hour ribbon and the tabbed plan. */
import { renderDoseTab } from "./doseTab.js";
import { $, richText } from "./dom.js";
import { renderHomeTab, renderHowTab, renderPlanTab, renderShareTab } from "./planTabs.js";
import { renderRibbon } from "./ribbon.js";
import { renderSummary } from "./summary.js";

/** @typedef {import("./types.js").AgentResult} AgentResult */

/**
 * Renders everything the agent returned. `seconds` (plan runs only) is shown on the "How it worked" tab.
 * @param {AgentResult} result
 * @param {string} [seconds]
 */
export function renderResult(result, seconds) {
  renderSummary(result.air, result.plan, result.windows);
  renderRibbon(result.air, result.windows);
  if (result.plan) {
    $("#dash-title").replaceChildren(...richText(result.plan.headline));
    renderPlanTab(result.plan, result);
    renderDoseTab(result.dayExposure);
    renderHomeTab(result.plan);
    renderShareTab(result.plan);
  }
  if (seconds !== undefined) renderHowTab(result, seconds);
}
