import { describe, expect, it } from "vitest";
// Browser modules with no DOM dependencies are unit-tested directly.
import { createNdjsonParser } from "../public/js/api.js";
import { buildCalendar, escapeIcs, toIcsTime } from "../public/js/calendar.js";
import {
  categoryClass,
  formatDay,
  formatHour,
  formatNumber,
  formatWindow,
  modelName,
  soonestWindow,
  summariseForHistory,
} from "../public/js/format.js";
import { nextTabIndex } from "../public/js/tabs.js";

const window = (start: string, end: string, category = "Moderate") => ({
  start,
  end,
  avgPm25: 73,
  indiaAqi: 160,
  category,
});

describe("format helpers", () => {
  it.each([
    ["2026-11-29T00:00", "12 AM"],
    ["2026-11-29T09:00", "9 AM"],
    ["2026-11-29T12:00", "12 PM"],
    ["2026-11-29T23:00", "11 PM"],
  ])("formats %s as %s", (time, expected) => {
    expect(formatHour(time)).toBe(expected);
  });

  it("adds a weekday only when the time falls on another day", () => {
    expect(formatDay("2026-11-29T14:00", "2026-11-29")).toBe("");
    expect(formatDay("2026-11-30T14:00", "2026-11-29")).toBe("Mon ");
    expect(formatWindow({ start: "2026-11-30T13:00", end: "2026-11-30T15:00" }, "2026-11-29")).toBe("Mon 1 PM–3 PM");
  });

  it("maps categories to CSS classes and models to display names", () => {
    expect(categoryClass("Very Poor")).toBe("cat-very-poor");
    expect(modelName("gemini-4-hydrogen")).toBe("Gemini 4 Hydrogen");
    expect(modelName("unknown-model")).toBe("unknown-model");
    expect(formatNumber(12345)).toBe("12,345");
  });

  it("picks the soonest best window and ignores activities without one", () => {
    const windows = [
      { activity: "walk", best: [window("2026-11-30T16:00", "2026-11-30T17:00")] },
      { activity: "play", best: [window("2026-11-30T13:00", "2026-11-30T14:00")] },
      { activity: "none", best: [] },
    ];
    expect(soonestWindow(windows)?.start).toBe("2026-11-30T13:00");
    expect(soonestWindow(undefined)).toBeUndefined();
  });

  it("summarises a plan turn compactly for conversation history", () => {
    const text = summariseForHistory({
      reply: "Here is your plan.",
      plan: { headline: "Stay in until 1 PM", routine: [{ time: "1–2 PM", action: "Walk" }] },
    });
    expect(text).toBe("Here is your plan.\nPlan shown: Stay in until 1 PM\n- 1–2 PM: Walk");
    expect(summariseForHistory({ reply: "x".repeat(5000), plan: null })).toHaveLength(1800);
  });
});

describe("calendar export", () => {
  it("converts local times and escapes RFC 5545 special characters", () => {
    expect(toIcsTime("2026-11-30T13:00")).toBe("20261130T130000");
    expect(escapeIcs("a,b;c\\d\ne")).toBe("a\\,b\\;c\\\\d\\ne");
  });

  it("creates one event with a reminder per activity window", () => {
    const ics = buildCalendar(
      [
        { activity: "evening walk", best: [window("2026-11-30T16:00", "2026-11-30T17:00")] },
        { activity: "airing the home", best: [window("2026-11-30T13:00", "2026-11-30T14:00", "Very Poor")] },
      ],
      "Noida, Uttar Pradesh",
      new Date("2026-11-29T10:00:00Z"),
    )!;
    expect(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0")).toBe(true);
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(ics).toContain("DTSTART:20261130T160000");
    expect(ics).toContain("SUMMARY:Clean-air window: evening walk");
    expect(ics).toContain("SUMMARY:Least-polluted hours: airing the home");
    expect(ics).toContain("Noida\\, Uttar Pradesh");
    expect(ics).toContain("TRIGGER:-PT15M");
    expect(ics).toContain("DTSTAMP:20261129T100000Z");
  });

  it("returns null when there is nothing to schedule", () => {
    expect(buildCalendar([], "Delhi")).toBeNull();
    expect(buildCalendar(undefined, null)).toBeNull();
  });
});

describe("NDJSON stream parser", () => {
  it("yields complete events and buffers partial lines across chunks", () => {
    const parser = createNdjsonParser();
    expect(parser.feed('{"type":"model","model":"m"}\n{"type":"st')).toEqual([{ type: "model", model: "m" }]);
    expect(parser.feed('ep"}\n\n{"type":"result","result":1}\n')).toEqual([
      { type: "step" },
      { type: "result", result: 1 },
    ]);
    expect(parser.feed("")).toEqual([]);
  });

  it("handles multi-byte text split across chunks once decoded", () => {
    const parser = createNdjsonParser();
    expect(parser.feed('{"reply":"नमस्ते')).toEqual([]);
    expect(parser.feed(' दुनिया"}\n')).toEqual([{ reply: "नमस्ते दुनिया" }]);
  });
});

describe("tab keyboard navigation", () => {
  it.each([
    ["ArrowRight", 0, 1],
    ["ArrowRight", 4, 0],
    ["ArrowLeft", 0, 4],
    ["Home", 3, 0],
    ["End", 1, 4],
  ])("%s from tab %i moves to tab %i", (key, from, to) => {
    expect(nextTabIndex(key, from, 5)).toBe(to);
  });

  it("ignores other keys", () => {
    expect(nextTabIndex("Enter", 2, 5)).toBeNull();
  });
});
