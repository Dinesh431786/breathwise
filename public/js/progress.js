/** Step 2 — the agent at work: live checklist + progress bar (Doherty threshold & goal-gradient). */
import { $, $$, el } from "./dom.js";
import { modelName } from "./format.js";

/**
 * @typedef {import("./types.js").AgentEvent} AgentEvent
 * @typedef {import("./types.js").AgentStep} AgentStep
 */

/** Typical number of tool steps in a plan; drives the progress bar. */
const EXPECTED_STEPS = 6;

/**
 * One tool call as a list item: "✓ Located “Noida” 434 ms".
 * @param {AgentStep} step
 */
export function stepItem(step) {
  return el(
    "li",
    { className: step.ok ? "" : "step-failed" },
    el("span", { className: "step-mark", "aria-hidden": "true" }, step.ok ? "✓" : "✗"),
    el(
      "span",
      {},
      `${step.label}${step.ok ? "" : " (failed — the agent adapted)"} `,
      el("span", { className: "step-time" }, `${step.ms} ms`),
    ),
  );
}

/** @param {number} fraction share of the work done, 0–1 */
function setProgress(fraction) {
  $("#progress-bar").style.width = `${Math.round(Math.min(1, Math.max(0.06, fraction)) * 100)}%`;
}

/** @param {HTMLElement} stage */
const stageDetail = (stage) => $$(".stage-detail", stage)[0];

function resetStages() {
  $$(".stages li").forEach((stage, i) => {
    stage.classList.remove("done", "failed");
    stage.classList.toggle("active", i === 0);
    const detail = stageDetail(stage);
    if (!detail) return;
    detail.dataset.default ??= detail.textContent;
    detail.textContent = detail.dataset.default;
  });
}

/**
 * Ticks off the stage a tool belongs to and highlights the next one still pending.
 * @param {AgentStep} step
 */
function markStage(step) {
  const stage = $$(`.stages li[data-stage="${step.tool}"]`)[0];
  if (!stage) return;
  stage.classList.remove("active");
  stage.classList.add(step.ok ? "done" : "failed");
  const detail = stageDetail(stage);
  if (detail) detail.textContent = `${step.label} · ${step.ms} ms`;
  for (const active of $$(".stages li.active")) active.classList.remove("active");
  $$(".stages li:not(.done):not(.failed)")[0]?.classList.add("active");
}

export function startProgress() {
  $("#live-steps").replaceChildren();
  resetStages();
  $("#progress-status").textContent = "Gemini is deciding which data it needs…";
  setProgress(0.06);
}

/**
 * Shows which model is working; a fallback restarts the checklist.
 * @param {Extract<AgentEvent, { type: "model" }>} event
 */
function showModel(event) {
  const status = $("#progress-status");
  if (event.reason !== "fallback") {
    status.textContent = `Planning with ${modelName(event.model)}…`;
    return;
  }
  $("#live-steps").replaceChildren();
  resetStages();
  setProgress(0.1);
  status.textContent = `The primary model is busy, so ${modelName(event.model)} is taking over…`;
}

/**
 * Adds a finished tool call to the checklist and moves the progress bar.
 * @param {AgentStep} step
 */
function showStep(step) {
  const list = $("#live-steps");
  list.append(stepItem(step));
  markStage(step);
  const done = list.children.length;
  const finished = step.tool === "show_plan";
  setProgress(finished ? 1 : Math.min(0.92, 0.1 + done / (EXPECTED_STEPS + 1)));
  $("#progress-status").textContent = finished ? "Your plan is ready." : `Step ${done} done — choosing the next one…`;
}

/**
 * Handles a live agent event from the stream.
 * @param {AgentEvent} event
 */
export function showProgressEvent(event) {
  if (event.type === "model") showModel(event);
  else showStep(event.step);
}
