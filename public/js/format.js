/** Pure formatting and labelling helpers (no DOM), shared by every view and unit-tested. */

/** @type {Readonly<Record<string, string>>} */
export const MODEL_NAMES = {
  "gemini-4-hydrogen": "Gemini 4 Hydrogen",
  "gemini-3.5-flash-lite": "Gemini 3.5 Flash-Lite",
};

/** @type {Readonly<Record<string, string>>} */
export const RISK_LABELS = {
  low: "Low risk today",
  moderate: "Moderate risk today",
  high: "High risk today",
  very_high: "Very high risk today",
  severe: "Severe risk today",
};

/** @type {Readonly<Record<string, string>>} */
export const RISK_CLASS = {
  low: "cat-good",
  moderate: "cat-moderate",
  high: "cat-poor",
  very_high: "cat-very-poor",
  severe: "cat-severe",
};

/** India AQI categories in which spending time outdoors is reasonable. */
export const CLEAN_CATEGORIES = ["Good", "Satisfactory", "Moderate"];

/** @param {string} id */
export const modelName = (id) => MODEL_NAMES[id] ?? id;

/**
 * "Very Poor" → "cat-very-poor" (CSS class for an India AQI category).
 * @param {string} category
 */
export const categoryClass = (category) => `cat-${category.toLowerCase().replace(/\s+/g, "-")}`;

/**
 * Indian digit grouping: 12345 → "12,345".
 * @param {number} n
 */
export const formatNumber = (n) => n.toLocaleString("en-IN");

/**
 * "2026-11-29T14:00" → "2 PM".
 * @param {string} localTime
 */
export function formatHour(localTime) {
  const hour = Number.parseInt(localTime.slice(11, 13), 10);
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12} ${hour >= 12 ? "PM" : "AM"}`;
}

/**
 * Weekday prefix when a time falls on a different day than the reference date ("" on the same day).
 * @param {string} localTime
 * @param {string | undefined} referenceDate "YYYY-MM-DD"
 */
export function formatDay(localTime, referenceDate) {
  const date = localTime.slice(0, 10);
  if (date === referenceDate) return "";
  const weekday = new Date(`${date}T12:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", timeZone: "UTC" });
  return `${weekday} `;
}

/**
 * A time window as a readable range: "Mon 2 PM–4 PM".
 * @param {{ start: string, end: string }} window
 * @param {string | undefined} referenceDate
 */
export const formatWindow = (window, referenceDate) =>
  `${formatDay(window.start, referenceDate)}${formatHour(window.start)}–${formatHour(window.end)}`;

/**
 * The soonest of the best windows the agent found — the single most useful answer for a family.
 * @template {{ start: string }} W
 * @param {ReadonlyArray<{ best: readonly W[] }> | undefined} windows
 * @returns {W | undefined}
 */
export function soonestWindow(windows) {
  return (windows ?? []).flatMap((w) => w.best.slice(0, 1)).sort((a, b) => a.start.localeCompare(b.start))[0];
}

/**
 * Compact text of an agent turn, sent back as history so follow-up questions keep context.
 * @param {{ reply: string, plan?: { headline: string, routine: { time: string, action: string }[] } | null }} result
 */
export function summariseForHistory(result) {
  const parts = [result.reply];
  if (result.plan) {
    parts.push(`Plan shown: ${result.plan.headline}`);
    for (const item of result.plan.routine) parts.push(`- ${item.time}: ${item.action}`);
  }
  return parts.join("\n").slice(0, 1800);
}
