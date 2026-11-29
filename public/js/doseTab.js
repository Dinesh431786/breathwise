/** USP: the plan's total effect on what one adult breathes in today (usual day vs. plan). */
import { $, el } from "./dom.js";
import { formatNumber } from "./format.js";

/** @typedef {import("./types.js").DayExposure} DayExposure */

/**
 * One horizontal bar comparing a day's PM2.5 dose against the larger of the two.
 * @param {string} label
 * @param {DayExposure["usual"]} dose
 * @param {string} className
 * @param {number} max
 */
function doseRow(label, dose, className, max) {
  const bar = el("div", { className: `dose-bar ${className}` });
  bar.style.width = `${Math.max(4, Math.round((dose.micrograms / max) * 100))}%`;
  return el(
    "div",
    { className: "dose-row" },
    el("span", { className: "dose-label" }, label),
    el("div", { className: "dose-track", "aria-hidden": "true" }, bar),
    el("span", { className: "dose-value" }, `${formatNumber(dose.micrograms)} µg ≈ ${dose.cigarettes} cigarettes`),
  );
}

/**
 * Where the dose comes from: commute, outdoor time, sleep and time at home.
 * @param {DayExposure} dose
 */
function doseBreakdown(dose) {
  const header = el(
    "tr",
    {},
    el("th", { scope: "col" }, "Part of the day"),
    el("th", { scope: "col" }, "Usual (µg)"),
    el("th", { scope: "col" }, "With plan (µg)"),
  );
  const rows = dose.breakdown.map((line) =>
    el(
      "tr",
      {},
      el("td", {}, line.label),
      el("td", {}, formatNumber(line.usual)),
      el("td", {}, formatNumber(line.plan)),
    ),
  );
  return el(
    "details",
    { className: "dose-details" },
    el("summary", {}, "See where the dose comes from"),
    el(
      "div",
      { className: "table-scroll" },
      el(
        "table",
        {},
        el("caption", { className: "visually-hidden" }, "Smog dose by part of the day"),
        el("thead", {}, header),
        el("tbody", {}, rows),
      ),
    ),
    el("p", { className: "hint" }, dose.note),
  );
}

/**
 * Renders the "Your smog dose" tab.
 * @param {DayExposure | null} dose
 */
export function renderDoseTab(dose) {
  const panel = $("#panel-dose");
  if (!dose) {
    panel.replaceChildren(
      el("p", { className: "why" }, "Add your commute under “More details” to see your full daily smog dose."),
    );
    return;
  }
  const max = Math.max(dose.usual.micrograms, dose.plan.micrograms, 1);
  panel.replaceChildren(
    el(
      "div",
      { className: "dose-hero" },
      el("span", { className: "dose-number" }, `−${dose.reductionPct}%`),
      el("h3", {}, "less smog in your lungs today with this plan"),
    ),
    el(
      "p",
      { className: "why" },
      "PM2.5 one adult in your home would breathe in over the next 24 hours — commute, outdoor time, sleep and time at home.",
    ),
    doseRow("Usual day", dose.usual, "dose-usual", max),
    doseRow("With this plan", dose.plan, "dose-plan", max),
    doseBreakdown(dose),
  );
}
