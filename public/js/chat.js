/** The "Ask about your day" sidebar: follow-up questions, answered with text and — for timing questions — a chart. */
import { $, el, richText } from "./dom.js";
import { categoryClass, formatWindow } from "./format.js";

/** @typedef {import("./types.js").AgentResult} AgentResult */

/** Hours of forecast drawn in an answer's chart. */
const CHART_HOURS = 48;

/**
 * A mini 48-hour ribbon with the window the agent found for this question outlined.
 * The agent may refine its search, so the last window found is the one the answer cites.
 * @param {AgentResult} result
 * @returns {HTMLElement | null}
 */
export function answerChart(result) {
  const { air } = result;
  const found = result.windows.findLast((w) => w.best.length > 0);
  const best = found?.best[0];
  if (!air || air.hourly.length === 0 || !found || !best) return null;
  const start = Date.parse(`${best.start}:00Z`);
  const end = Date.parse(`${best.end}:00Z`);
  const hours = air.hourly.slice(0, CHART_HOURS);

  const ribbon = el("div", { className: "ribbon ribbon-mini", "aria-hidden": "true" });
  ribbon.style.gridTemplateColumns = `repeat(${hours.length}, minmax(0, 1fr))`;
  for (const hour of hours) {
    const t = Date.parse(`${hour.time.slice(0, 16)}:00Z`);
    const inWindow = t >= start && t < end;
    ribbon.append(el("span", { className: `cell ${categoryClass(hour.category)}${inWindow ? " best" : ""}` }));
  }
  const when = formatWindow(best, air.observedAt.slice(0, 10));
  const label =
    `Next ${hours.length} hours of air; best window for ${found.activity}: ` +
    `${when}, ${best.category}, PM2.5 ${best.avgPm25}`;
  return el(
    "figure",
    { className: "msg-chart", role: "img", "aria-label": label },
    ribbon,
    el(
      "div",
      { className: "ribbon-axis", "aria-hidden": "true" },
      el("span", {}, "Now"),
      el("span", {}, `+${hours.length} h`),
    ),
    el(
      "figcaption",
      {},
      el("span", { className: `window-time ${categoryClass(best.category)}` }, when),
      ` ${found.activity}`,
    ),
  );
}

/**
 * Adds a message bubble. Chart first, then words: the picture answers "when" at a glance.
 * @param {"user" | "assistant" | "error"} role
 * @param {string} text
 * @param {HTMLElement | null} [chart]
 */
export function addMessage(role, text, chart = null) {
  const node = el("div", { className: `msg msg-${role}` }, chart, el("p", {}, ...richText(text)));
  const box = $("#messages");
  box.append(node);
  // Scroll only the conversation, never the page: answers align to their start, questions to the end.
  if (box.scrollHeight > box.clientHeight) {
    box.scrollTo({ top: role === "assistant" ? node.offsetTop - 4 : box.scrollHeight, behavior: "smooth" });
  } else {
    node.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
  return node;
}

/**
 * The assistant opens the conversation once a plan is ready (an empty state that invites action).
 * @param {string} city
 */
export function showWelcome(city) {
  const text =
    `I've planned your day for ${city}. Ask me anything — when to step out, masks, purifiers or your commute — ` +
    "and I'll check the live forecast before answering.";
  $("#messages").replaceChildren(el("div", { className: "msg msg-intro" }, el("p", {}, text)));
}

/** A temporary "Thinking…" bubble that shows the agent's latest step while it works. */
export function showThinking() {
  const bubble = el("p", { className: "msg msg-assistant", role: "status" }, "Thinking…");
  $("#messages").append(bubble);
  return {
    /** @param {string} label */
    update(label) {
      bubble.textContent = `Thinking… ${label}`;
    },
    remove() {
      bubble.remove();
    },
  };
}
