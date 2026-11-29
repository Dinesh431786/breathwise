/** Builds an iCalendar (.ics) file of the clean-air windows — works with Google, Apple and Outlook calendars. */
import { CLEAN_CATEGORIES } from "./format.js";

/** "2026-11-29T15:00" → "20261129T150000" (floating local time, matching what the app shows). @param {string} local */
export const toIcsTime = (local) => `${local.slice(0, 16).replace(/[-:]/g, "")}00`;

/** Escapes text per RFC 5545 (backslash, semicolon, comma, newline). @param {unknown} text */
export const escapeIcs = (text) => String(text).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");

/**
 * One event per activity's best window, each with a 15-minute reminder. Returns null when there is nothing to add.
 * @param {Array<{ activity: string, best?: Array<{ start: string, end: string, avgPm25: number, indiaAqi: number, category: string }> }> | undefined} windows
 * @param {string | null | undefined} place
 * @param {Date} [now]
 */
export function buildCalendar(windows, place, now = new Date()) {
  const stamp = `${now.toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`;
  const events = (windows ?? [])
    .filter((w) => w.best?.length)
    .map((w, i) => {
      const best = w.best[0];
      const kind = CLEAN_CATEGORIES.includes(best.category) ? "Clean-air window" : "Least-polluted hours";
      const where = place ? ` in ${place}` : "";
      return [
        "BEGIN:VEVENT",
        `UID:breathewise-${toIcsTime(best.start)}-${i}@breathewise`,
        `DTSTAMP:${stamp}`,
        `DTSTART:${toIcsTime(best.start)}`,
        `DTEND:${toIcsTime(best.end)}`,
        `SUMMARY:${escapeIcs(`${kind}: ${w.activity}`)}`,
        `DESCRIPTION:${escapeIcs(`Cleanest forecast hours${where}: average PM2.5 ${best.avgPm25} µg/m³ (India AQI ${best.indiaAqi}, ${best.category}). Planned with BreatheWise.`)}`,
        "BEGIN:VALARM",
        "TRIGGER:-PT15M",
        "ACTION:DISPLAY",
        `DESCRIPTION:${escapeIcs(`Coming up: ${w.activity}`)}`,
        "END:VALARM",
        "END:VEVENT",
      ].join("\r\n");
    });
  if (events.length === 0) return null;
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//BreatheWise//Clean-air windows//EN",
    "CALSCALE:GREGORIAN",
    ...events,
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}
