/** The answer-first summary card: AQI badge, pollutant facts, risk level and the best time to step out. */
import { $, el } from "./dom.js";
import {
  CLEAN_CATEGORIES,
  RISK_CLASS,
  RISK_LABELS,
  categoryClass,
  formatHour,
  formatWindow,
  soonestWindow,
} from "./format.js";

/**
 * @typedef {import("./types.js").AgentResult} AgentResult
 * @typedef {import("./types.js").AirCard} AirCard
 * @typedef {import("./types.js").Plan} Plan
 */

/** A window must beat the current air by at least 10% to be worth recommending. */
const MEANINGFUL_IMPROVEMENT = 0.9;

/**
 * "Best time to step out", or an honest "no cleaner window" when nothing beats the air right now.
 * @param {AirCard} air
 * @param {AgentResult["windows"]} windows
 */
function bestTimeCallout(air, windows) {
  const best = soonestWindow(windows);
  if (!best) return null;
  if (best.avgPm25 >= air.pm25 * MEANINGFUL_IMPROVEMENT) {
    return el(
      "div",
      { className: "best-callout" },
      el("p", { className: "best-label" }, "No cleaner window in the next 48 hours"),
      el(
        "p",
        { className: "why" },
        "Keep windows shut, limit time outdoors and wear a well-fitted N95 if you must go out.",
      ),
    );
  }
  const clean = CLEAN_CATEGORIES.includes(best.category);
  return el(
    "div",
    { className: "best-callout" },
    el("p", { className: "best-label" }, clean ? "Best time to step out" : "Least-bad time to step out"),
    el("p", { className: "best-time" }, formatWindow(best, air.observedAt.slice(0, 10))),
    el(
      "p",
      { className: "why" },
      `${best.category} air (PM2.5 ${best.avgPm25} vs ${air.pm25} now). Until then, keep windows shut.`,
    ),
  );
}

/**
 * Plain-language explanation of PM2.5, India's AQI scale and the cigarette comparison.
 * @param {string | undefined} healthNote
 */
function numbersExplainer(healthNote) {
  const text =
    `${healthNote ? `${healthNote} ` : ""}PM2.5 are particles smaller than 2.5 micrometres — fine enough to reach deep into the lungs. ` +
    "India's AQI (CPCB) runs from 0 to 500: up to 100 is satisfactory, above 300 is very poor. " +
    "The cigarette comparison is Berkeley Earth's estimate: breathing 22 µg/m³ of PM2.5 for a day is about one cigarette.";
  return el(
    "details",
    { className: "explain" },
    el("summary", {}, "What do these numbers mean?"),
    el("p", { className: "why" }, text),
  );
}

/**
 * The bulleted facts next to the AQI badge.
 * @param {AirCard} air
 */
function airFacts(air) {
  const date = new Date(`${air.observedAt.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  return el(
    "ul",
    { className: "air-facts" },
    el("li", {}, "PM2.5 ", el("strong", {}, air.pm25), " µg/m³"),
    air.pm10 != null && el("li", {}, "PM10 ", el("strong", {}, air.pm10), " µg/m³"),
    air.no2 != null && el("li", {}, "NO₂ ", el("strong", {}, air.no2), " µg/m³"),
    el("li", {}, "Like smoking ", el("strong", {}, `≈ ${air.cigarettesToday} cigarettes`), " a day"),
    el("li", {}, `Updated ${formatHour(air.observedAt)}, ${date} local time`),
  );
}

/**
 * Renders the summary card and the compact location chip in the header.
 * @param {AirCard | null} air
 * @param {Plan | null} plan
 * @param {AgentResult["windows"]} windows
 */
export function renderSummary(air, plan, windows) {
  const box = $("#air-summary");
  const chip = $("#summary-chip");
  chip.hidden = !air;
  if (!air) {
    box.replaceChildren();
    return;
  }
  const { value, category, healthNote } = air.aqi;
  const callout = bestTimeCallout(air, windows);
  box.replaceChildren(
    el(
      "div",
      {
        className: `aqi-badge ${categoryClass(category)}`,
        role: "img",
        "aria-label": `India AQI ${value}, ${category}`,
      },
      el("div", {}, el("div", { className: "aqi-value" }, value), el("div", { className: "aqi-label" }, category)),
    ),
    el(
      "div",
      {},
      el("h2", { className: "air-place" }, `${air.place ?? "Your area"} right now`),
      airFacts(air),
      plan &&
        el(
          "span",
          { className: `risk ${RISK_CLASS[plan.risk_level] ?? ""}` },
          RISK_LABELS[plan.risk_level] ?? plan.risk_level,
        ),
    ),
    ...(callout ? [callout] : []),
    numbersExplainer(healthNote),
  );
  chip.replaceChildren(
    el("span", {}, air.place?.split(",")[0] ?? ""),
    el("span", { className: `mini-aqi ${categoryClass(category)}` }, `AQI ${value}`),
  );
}
