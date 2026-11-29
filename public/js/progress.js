/** Step 2 — the agent at work: live checklist + progress bar (Doherty threshold & goal-gradient). */
import { $, el } from "./dom.js";
import { modelName } from "./format.js";

/** Typical number of tool steps in a plan; drives the progress bar. */
const EXPECTED_STEPS = 6;

/** One tool call as a list item: "✓ Located “Noida” 434 ms". */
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

function setProgress(fraction) {
  $("#progress-bar").style.width = `${Math.round(Math.min(1, Math.max(0.06, fraction)) * 100)}%`;
}

function resetStages() {
  document.querySelectorAll(".stages li").forEach((stage, i) => {
    stage.classList.remove("done", "failed");
    stage.classList.toggle("active", i === 0);
    const detail = stage.querySelector(".stage-detail");
    detail.dataset.default ??= detail.textContent;
    detail.textContent = detail.dataset.default;
  });
}

/** Ticks off the stage a tool belongs to and highlights the next one still pending. */
function markStage(step) {
  const stage = document.querySelector(`.stages li[data-stage="${step.tool}"]`);
  if (!stage) return;
  stage.classList.remove("active");
  stage.classList.add(step.ok ? "done" : "failed");
  stage.querySelector(".stage-detail").textContent = `${step.label} · ${step.ms} ms`;
  document.querySelectorAll(".stages li.active").forEach((s) => s.classList.remove("active"));
  document.querySelector(".stages li:not(.done):not(.failed)")?.classList.add("active");
}

export function startProgress() {
  $("#live-steps").replaceChildren();
  resetStages();
  $("#progress-status").textContent = "Gemini is deciding which data it needs…";
  setProgress(0.06);
}

/** Handles a live agent event ({ type: "model" } or { type: "step" }) from the stream. */
export function showProgressEvent(event) {
  const status = $("#progress-status");
  if (event.type === "model") {
    if (event.reason === "fallback") {
      $("#live-steps").replaceChildren();
      resetStages();
      setProgress(0.1);
      status.textContent = `The primary model is busy, so ${modelName(event.model)} is taking over…`;
    } else {
      status.textContent = `Planning with ${modelName(event.model)}…`;
    }
    return;
  }
  if (event.type === "step") {
    const list = $("#live-steps");
    list.append(stepItem(event.step));
    markStage(event.step);
    const done = list.children.length;
    const finished = event.step.tool === "show_plan";
    setProgress(finished ? 1 : Math.min(0.92, 0.1 + done / (EXPECTED_STEPS + 1)));
    status.textContent = finished ? "Your plan is ready." : `Step ${done} done — choosing the next one…`;
  }
}
