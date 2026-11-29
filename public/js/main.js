// BreatheWise front end — plain ES modules, no build step, type-checked via JSDoc (tsconfig.web.json).
// Flow: 1) your home  2) the agent plans (live)  3) your day (dashboard + chat).
import { askAgent } from "./api.js";
import { addMessage, answerChart, showThinking, showWelcome } from "./chat.js";
import { renderResult } from "./dashboard.js";
import { $, $$ } from "./dom.js";
import { summariseForHistory } from "./format.js";
import { showProgressEvent, startProgress } from "./progress.js";
import { initTabs, selectTab } from "./tabs.js";

/**
 * @typedef {import("./types.js").ChatTurn} ChatTurn
 * @typedef {import("./types.js").HouseholdProfile} HouseholdProfile
 * @typedef {"start" | "working" | "dashboard"} ViewName
 */

/** @type {{ profile: HouseholdProfile | null, language: string, messages: ChatTurn[], busy: boolean }} */
const state = {
  profile: null,
  language: "English",
  /** Conversation sent to the agent, oldest first. */
  messages: [],
  busy: false,
};

// ---------------------------------------------------------------- Views + stepper

/** @type {Readonly<Record<ViewName, { selector: string, step: number }>>} */
const VIEWS = {
  start: { selector: "#view-start", step: 1 },
  working: { selector: "#view-working", step: 2 },
  dashboard: { selector: "#view-dashboard", step: 3 },
};

/** @param {ViewName} name */
function showView(name) {
  for (const [key, view] of Object.entries(VIEWS)) $(view.selector).hidden = key !== name;
  const current = VIEWS[name].step;
  for (let step = 1; step <= 3; step++) {
    const item = $(`#step-${step}`);
    item.classList.toggle("done", step < current);
    if (step === current) item.setAttribute("aria-current", "step");
    else item.removeAttribute("aria-current");
  }
  $("#new-plan").hidden = name !== "dashboard";
  window.scrollTo({ top: 0 });
}

/** @param {boolean} busy */
function setBusy(busy) {
  state.busy = busy;
  const submit = $("#submit-btn", HTMLButtonElement);
  submit.disabled = busy;
  submit.textContent = busy ? "Building your plan…" : "Build my clean-air plan";
  $("#chat-send", HTMLButtonElement).disabled = busy;
  $("main").setAttribute("aria-busy", String(busy));
}

const agentPayload = () => ({ messages: state.messages, profile: state.profile, language: state.language });

/** @param {unknown} error */
const errorText = (error) => (error instanceof Error ? error.message : "Something went wrong. Please try again.");

// ---------------------------------------------------------------- Step 1: the household form

/**
 * Reads the household form. The server re-validates every field against its schema.
 * @param {FormData} data
 * @returns {HouseholdProfile}
 */
function readProfile(data) {
  /** @param {string} name */
  const text = (name) => {
    const value = data.get(name);
    return typeof value === "string" ? value.trim() : "";
  };
  const km = Number.parseFloat(text("commuteKm"));
  return /** @type {HouseholdProfile} */ ({
    city: text("city"),
    members: data.getAll("members").filter((value) => typeof value === "string"),
    commuteMode: text("commuteMode") || "work_from_home",
    commuteKm: Number.isFinite(km) && km > 0 ? km : undefined,
    cookingFuel: text("cookingFuel") || "lpg",
    hasPurifier: data.get("hasPurifier") === "on",
    outdoorActivity: text("outdoorActivity") || undefined,
  });
}

/** @param {string | null} message */
function showFieldError(message) {
  const city = $("#city", HTMLInputElement);
  const error = $("#city-error");
  error.hidden = !message;
  if (message) {
    city.setAttribute("aria-invalid", "true");
    error.textContent = message;
    city.focus();
  } else {
    city.removeAttribute("aria-invalid");
  }
}

/** @param {string} message */
function showFormError(message) {
  const formError = $("#form-error");
  formError.textContent = message;
  formError.hidden = !message;
}

/**
 * Runs the agent for a new plan and switches to the dashboard (or back to the form on failure).
 * @param {HouseholdProfile} profile
 */
async function buildPlan(profile) {
  setBusy(true);
  showView("working");
  startProgress();
  const startedAt = performance.now();
  try {
    const result = await askAgent(agentPayload(), showProgressEvent);
    if (!result.plan) {
      // e.g. an unknown city: stay on the form and show the agent's explanation instead of an empty dashboard.
      state.messages = [];
      showView("start");
      showFormError(result.reply);
      $("#city").focus();
      return;
    }
    state.messages.push({ role: "assistant", text: summariseForHistory(result) });
    renderResult(result, ((performance.now() - startedAt) / 1000).toFixed(1));
    selectTab($("#tab-plan"));
    showView("dashboard");
    showWelcome(profile.city);
    $("#dash-title").focus({ preventScroll: true });
  } catch (error) {
    state.messages = [];
    showView("start");
    showFormError(errorText(error));
  } finally {
    setBusy(false);
  }
}

/** @param {SubmitEvent} event */
function handlePlanSubmit(event) {
  event.preventDefault();
  if (state.busy) return;
  const data = new FormData($("#profile-form", HTMLFormElement));
  const profile = readProfile(data);
  if (profile.city.length < 2) {
    showFieldError("Enter your city or town, or pick one above.");
    return;
  }
  showFieldError(null);
  showFormError("");

  state.profile = profile;
  const language = data.get("language");
  state.language = typeof language === "string" ? language : "English";
  const activity = profile.outdoorActivity ? ` Include the best time for: ${profile.outdoorActivity}.` : "";
  state.messages = [
    { role: "user", text: `Create today's clean-air plan for my household in ${profile.city}.${activity}` },
  ];
  $("#messages").replaceChildren();
  void buildPlan(profile);
}

// ---------------------------------------------------------------- Follow-up questions

/** @param {string} text */
async function sendFollowUp(text) {
  const question = text.trim();
  if (!question || state.busy || !state.profile) return;
  const input = $("#chat-input", HTMLInputElement);
  addMessage("user", question);
  state.messages.push({ role: "user", text: question });
  input.value = "";
  setBusy(true);
  const thinking = showThinking();
  try {
    const result = await askAgent(agentPayload(), (event) => {
      if (event.type === "step") thinking.update(event.step.label);
    });
    thinking.remove();
    addMessage("assistant", result.reply, answerChart(result));
    state.messages.push({ role: "assistant", text: summariseForHistory(result) });
    if (result.plan) renderResult(result);
  } catch (error) {
    thinking.remove();
    state.messages.pop();
    addMessage("error", errorText(error));
  } finally {
    setBusy(false);
    input.focus();
  }
}

// ---------------------------------------------------------------- Init

function initCityPicks() {
  const city = $("#city", HTMLInputElement);
  const picks = $$(".pick");
  /** @param {HTMLElement | null} chosen */
  const press = (chosen) => {
    picks.forEach((p) => {
      p.setAttribute("aria-pressed", String(p === chosen));
    });
  };
  press(null);
  for (const pick of picks) {
    pick.addEventListener("click", () => {
      city.value = pick.dataset.city ?? "";
      press(pick);
      showFieldError(null);
    });
  }
  city.addEventListener("input", () => {
    press(null);
  });
}

function init() {
  $("#profile-form", HTMLFormElement).addEventListener("submit", handlePlanSubmit);
  initCityPicks();
  $("#new-plan").addEventListener("click", () => {
    showView("start");
    $("#city").focus();
  });
  $("#chat-form", HTMLFormElement).addEventListener("submit", (event) => {
    event.preventDefault();
    void sendFollowUp($("#chat-input", HTMLInputElement).value);
  });
  for (const chip of $$(".chip")) {
    chip.addEventListener("click", () => void sendFollowUp(chip.textContent));
  }
  initTabs();
  showView("start");
}

init();
