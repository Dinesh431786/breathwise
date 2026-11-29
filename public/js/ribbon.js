/** The 48-hour air ribbon: one coloured cell per hour, best windows outlined, with an accessible table twin. */
import { $, el } from "./dom.js";
import { categoryClass, formatDay, formatHour, formatWindow } from "./format.js";

/**
 * @typedef {import("./types.js").AgentResult} AgentResult
 * @typedef {import("./types.js").AirCard} AirCard
 * @typedef {AirCard["hourly"][number]} HourlyAir
 */

const HOUR_MS = 3_600_000;
const RIBBON_HOURS = 48;

/**
 * Hours (as "YYYY-MM-DDTHH") covered by each activity's best window.
 * @param {AgentResult["windows"]} windows
 */
function bestHourKeys(windows) {
  /** @type {Set<string>} */
  const keys = new Set();
  for (const best of windows.flatMap((w) => w.best.slice(0, 1))) {
    const end = Date.parse(`${best.end}:00Z`);
    for (let t = Date.parse(`${best.start}:00Z`); t < end; t += HOUR_MS)
      keys.add(new Date(t).toISOString().slice(0, 13));
  }
  return keys;
}

/**
 * Groups activities that share the same window: "Mon 2 PM–3 PM · airing the home, evening walk".
 * @param {AgentResult["windows"]} windows
 * @param {string} referenceDate
 */
function renderWindowList(windows, referenceDate) {
  const list = $("#ribbon-windows");
  /** @type {Map<string, { best: AgentResult["windows"][number]["best"][number], activities: string[] }>} */
  const groups = new Map();
  for (const w of windows) {
    const best = w.best[0];
    if (!best) continue;
    const key = `${best.start}|${best.end}`;
    const group = groups.get(key) ?? { best, activities: [] };
    group.activities.push(w.activity);
    groups.set(key, group);
  }
  list.replaceChildren(
    ...[...groups.values()].map(({ best, activities }) =>
      el(
        "li",
        {},
        el("span", { className: `window-time ${categoryClass(best.category)}` }, formatWindow(best, referenceDate)),
        el("span", {}, `${activities.join(", ")} · PM2.5 ${best.avgPm25}, ${best.category}`),
      ),
    ),
  );
  list.hidden = groups.size === 0;
}

/**
 * One hour as a ribbon cell plus the matching table row (the table carries the exact values for screen readers).
 * @param {HourlyAir} hour
 * @param {string} when
 * @param {boolean} isBest
 * @param {number} index
 */
function hourCell(hour, when, isBest, index) {
  const cell = el("span", {
    className: `cell ${categoryClass(hour.category)}${isBest ? " best" : ""}`,
    title: `${when}: PM2.5 ${hour.pm25}, AQI ${hour.aqi} (${hour.category})`,
  });
  cell.style.setProperty("--i", String(index));
  const row = el(
    "tr",
    {},
    el("td", {}, `${when}${isBest ? " (cleanest)" : ""}`),
    el("td", {}, hour.pm25),
    el("td", {}, hour.aqi),
    el("td", {}, hour.category),
  );
  return { cell, row };
}

/**
 * Renders the ribbon, its time axis, the forecast table and the list of best windows.
 * @param {AirCard | null} air
 * @param {AgentResult["windows"]} windows
 */
export function renderRibbon(air, windows) {
  const ribbon = $("#day-ribbon");
  const axis = $("#ribbon-axis");
  const tbody = $("#forecast-table tbody");
  ribbon.replaceChildren();
  axis.replaceChildren();
  tbody.replaceChildren();
  const hours = air?.hourly.slice(0, RIBBON_HOURS) ?? [];
  const [firstHour] = hours;
  if (!air || !firstHour) return;

  const best = bestHourKeys(windows);
  const referenceDate = air.observedAt.slice(0, 10);
  /** @param {string} time */
  const label = (time) => `${formatDay(time, referenceDate)}${formatHour(time)}`;
  const cleanest = hours.reduce((a, b) => (b.pm25 < a.pm25 ? b : a), firstHour);
  ribbon.style.gridTemplateColumns = `repeat(${hours.length}, minmax(0, 1fr))`;
  ribbon.setAttribute("role", "img");
  ribbon.setAttribute(
    "aria-label",
    `Next ${hours.length} hours of air. Cleanest hour ${label(cleanest.time)} at PM2.5 ${cleanest.pm25}. ` +
      "The full values are in the table below.",
  );

  hours.forEach((hour, i) => {
    const { cell, row } = hourCell(hour, label(hour.time), best.has(hour.time.slice(0, 13)), i);
    ribbon.append(cell);
    tbody.append(row);
  });

  const step = hours.length > 24 ? 8 : 6;
  axis.append(...hours.filter((_, i) => i % step === 0).map((hour) => el("span", {}, label(hour.time))));
  renderWindowList(windows, referenceDate);
}
