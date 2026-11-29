/** The plan tabs: routine (with calendar export), home & swaps, sharing, and how the agent worked. */
import { buildCalendar } from "./calendar.js";
import { $, el, richText } from "./dom.js";
import { formatWindow, modelName } from "./format.js";
import { stepItem } from "./progress.js";

/**
 * @typedef {import("./types.js").AgentResult} AgentResult
 * @typedef {import("./types.js").Plan} Plan
 */

/** How long button feedback ("Copied") stays before the label resets. */
const FEEDBACK_MS = 2500;

/**
 * A button that downloads the best windows as an .ics file, or null when there are none.
 * @param {AgentResult["windows"]} windows
 * @param {string | null | undefined} place
 */
function calendarButton(windows, place) {
  const ics = buildCalendar(windows, place);
  if (!ics) return null;
  const button = el("button", { type: "button", className: "btn btn-secondary" }, "Add these times to my calendar");
  button.addEventListener("click", () => {
    const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
    const link = el("a", { href: url, download: "breathewise-clean-air-windows.ics" });
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 1000);
    button.textContent = "Added — calendar file downloaded";
  });
  return button;
}

/**
 * @param {Plan} plan
 * @param {AgentResult} result
 */
export function renderPlanTab(plan, result) {
  const steps = plan.routine.map((item) =>
    el(
      "li",
      {},
      el("span", { className: "time" }, item.time),
      el(
        "div",
        {},
        el("p", { className: "action" }, ...richText(item.action)),
        el("p", { className: "why" }, ...richText(item.why)),
      ),
    ),
  );
  $("#panel-plan").replaceChildren(
    el("h3", {}, "Your low-exposure routine"),
    el("ol", { className: "timeline" }, steps),
    el("div", { className: "panel-actions" }, calendarButton(result.windows, result.air?.place)),
  );
}

/**
 * @param {string} tag
 * @param {string} text
 */
function impactLine(tag, text) {
  return el(
    "p",
    { className: "impact" },
    el("span", { className: "impact-tag" }, tag),
    el("span", {}, ...richText(text)),
  );
}

/**
 * A titled card list ("Indoor air…", "Swaps…"), or nothing when the plan has no items for it.
 * @param {string} title
 * @param {HTMLElement[]} items
 */
function itemSection(title, items) {
  return items.length ? [el("h3", {}, title), el("ul", { className: "item-list" }, items)] : [];
}

/** @param {Plan} plan */
export function renderHomeTab(plan) {
  const tips = plan.indoor_tips.map((tip) =>
    el(
      "li",
      {},
      el("p", { className: "item-title" }, ...richText(tip.tip)),
      impactLine("Impact", tip.impact),
      el("p", { className: "why" }, ...richText(tip.why)),
    ),
  );
  const swaps = plan.swaps.map((swap) =>
    el(
      "li",
      {},
      el("p", { className: "item-title" }, ...richText(swap.swap)),
      impactLine("Your lungs", swap.exposure_impact),
      impactLine("City air", swap.emission_impact),
      el("p", { className: "why" }, ...richText(swap.why)),
    ),
  );
  const sections = [
    ...itemSection("Indoor air, tailored to your home", tips),
    ...itemSection("Swaps that protect you and pollute less", swaps),
  ];
  $("#panel-home").replaceChildren(
    ...(sections.length ? sections : [el("p", { className: "why" }, "No home changes needed today.")]),
  );
}

/**
 * A "Copy message" button with success/failure feedback.
 * @param {string} message
 */
function copyButton(message) {
  const button = el("button", { type: "button", className: "btn btn-secondary" }, "Copy message");
  button.addEventListener("click", () => {
    navigator.clipboard
      .writeText(message)
      .then(() => {
        button.textContent = "Copied";
      })
      .catch(() => {
        button.textContent = "Copy failed — select the text instead";
      })
      .finally(() => {
        window.setTimeout(() => {
          button.textContent = "Copy message";
        }, FEEDBACK_MS);
      });
  });
  return button;
}

/** @param {Plan} plan */
export function renderShareTab(plan) {
  const message = plan.community_message;
  const whatsApp = el(
    "a",
    {
      className: "btn btn-primary",
      href: `https://wa.me/?text=${encodeURIComponent(message)}`,
      target: "_blank",
      rel: "noopener noreferrer",
    },
    "Share on WhatsApp",
  );
  $("#panel-share").replaceChildren(
    el("h3", {}, "Share with your housing society"),
    el(
      "p",
      { className: "why" },
      "A ready-to-send note for your society or RWA group, so neighbours can plan around the same clean hours.",
    ),
    el("blockquote", { className: "share-quote" }, message),
    el("div", { className: "panel-actions" }, whatsApp, copyButton(message)),
  );
}

/**
 * Transparency tab: every tool call the agent made and the windows it found.
 * @param {AgentResult} result
 * @param {string} seconds
 */
export function renderHowTab(result, seconds) {
  const referenceDate = result.air?.observedAt.slice(0, 10);
  const windowsText = result.windows.flatMap((w) =>
    w.best.slice(0, 1).map((best) => `${w.activity}: ${formatWindow(best, referenceDate)}`),
  );
  $("#panel-how").replaceChildren(
    el("h3", {}, `The agent made ${result.steps.length} tool calls in ${seconds} s`),
    el(
      "p",
      { className: "why" },
      `Reasoning by ${modelName(result.model)}. Every number in your plan comes from these calls — ` +
        "live air data and cited reference tables — never from the model's memory.",
    ),
    el("ol", { className: "steps" }, result.steps.map(stepItem)),
    ...(windowsText.length > 0
      ? [el("p", { className: "hint" }, `Cleanest windows found: ${windowsText.join("; ")}.`)]
      : []),
  );
}
