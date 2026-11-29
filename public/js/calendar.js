/** Builds an iCalendar (.ics) file of the clean-air windows — works with Google, Apple and Outlook calendars. */
import { CLEAN_CATEGORIES } from "./format.js";

/**
 * @typedef {{ start: string, end: string, avgPm25: number, indiaAqi: number, category: string }} CalendarWindow
 * @typedef {{ activity: string, best?: readonly CalendarWindow[] }} CalendarActivity
 */

/**
 * "2026-11-29T15:00" → "20261129T150000" (floating local time, matching what the app shows).
 * @param {string} local
 */
export const toIcsTime = (local) => `${local.slice(0, 16).replace(/[-:]/g, "")}00`;

/**
 * Escapes text per RFC 5545 (backslash, semicolon, comma, newline).
 * @param {string} text
 */
export const escapeIcs = (text) =>
  text.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");

/**
 * One VEVENT with a 15-minute reminder.
 * @param {string} activity
 * @param {CalendarWindow} best
 * @param {{ uid: string, stamp: string, place: string | null | undefined }} meta
 */
function calendarEvent(activity, best, { uid, stamp, place }) {
  const kind = CLEAN_CATEGORIES.includes(best.category) ? "Clean-air window" : "Least-polluted hours";
  const where = place ? ` in ${place}` : "";
  const details =
    `Cleanest forecast hours${where}: average PM2.5 ${best.avgPm25} µg/m³ ` +
    `(India AQI ${best.indiaAqi}, ${best.category}). Planned with BreatheWise.`;
  return [
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${toIcsTime(best.start)}`,
    `DTEND:${toIcsTime(best.end)}`,
    `SUMMARY:${escapeIcs(`${kind}: ${activity}`)}`,
    `DESCRIPTION:${escapeIcs(details)}`,
    "BEGIN:VALARM",
    "TRIGGER:-PT15M",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeIcs(`Coming up: ${activity}`)}`,
    "END:VALARM",
    "END:VEVENT",
  ].join("\r\n");
}

/**
 * One event per activity's best window. Returns null when there is nothing to add.
 * @param {readonly CalendarActivity[] | undefined} windows
 * @param {string | null | undefined} place
 * @param {Date} [now]
 * @returns {string | null}
 */
export function buildCalendar(windows, place, now = new Date()) {
  const stamp = `${now.toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`;
  const events = (windows ?? []).flatMap(({ activity, best = [] }, i) => {
    const first = best[0];
    if (!first) return [];
    const uid = `breathewise-${toIcsTime(first.start)}-${i}@breathewise`;
    return [calendarEvent(activity, first, { uid, stamp, place })];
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
