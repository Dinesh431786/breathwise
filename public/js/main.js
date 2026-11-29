// BreatheWise front end — plain ES modules, no build step.
// Flow: 1) your home  2) the agent plans (live)  3) your day (dashboard + chat).
import { askAgent } from "./api.js";
import { addMessage, answerChart, showThinking, showWelcome } from "./chat.js";
import { initTabs, renderResult, selectTab } from "./dashboard.js";
import { $ } from "./dom.js";
import { summariseForHistory } from "./format.js";
import { showProgressEvent, startProgress } from "./progress.js";

const state = {
  profile: null,
  language: "English",
  /** Conversation sent to the agent: [{ role: "user" | "assistant", text }] */
  messages: [],
  busy: false,
};

// ---------------------------------------------------------------- Views + stepper

const VIEWS = { start: "#view-start", working: "#view-working", dashboard: "#view-dashboard" };
const STEP_OF_VIEW = { start: 1, working: 2, dashboard: 3 };

function showView(name) {
  for (const [key, selector] of Object.entries(VIEWS)) $(selector).hidden = key !== name;
  const current = STEP_OF_VIEW[name];
  for (let step = 1; step <= 3; step++) {
    const item = $(`#step-${step}`);
    item.classList.toggle("done", step < current);
    if (step === current) item.setAttribute("aria-current", "step");
    else item.removeAttribute("aria-current");
  }
  $("#new-plan").hidden = name !== "dashboard";
  window.scrollTo({ top: 0 });
}

function setBusy(busy) {
  state.busy = busy;
  $("#submit-btn").disabled = busy;
  $("#chat-send").disabled = busy;
  $("#submit-btn").textContent = busy ? "Building your plan…" : "Build my clean-air plan";
  $("main").setAttribute("aria-busy", String(busy));
}

const agentPayload = () => ({ messages: state.messages, profile: state.profile, language: state.language });

// ---------------------------------------------------------------- Step 1: the household form

function readProfile(form) {
  const data = new FormData(form);
  const km = Number.parseFloat(String(data.get("commuteKm") ?? ""));
  const outdoorActivity = String(data.get("outdoorActivity") ?? "").trim();
  return {
    city: String(data.get("city") ?? "").trim(),
    members: data.getAll("members").map(String),
    commuteMode: String(data.get("commuteMode") ?? "work_from_home"),
    commuteKm: Number.isFinite(km) && km > 0 ? km : undefined,
    cookingFuel: String(data.get("cookingFuel") ?? "lpg"),
    hasPurifier: data.get("hasPurifier") === "on",
    outdoorActivity: outdoorActivity || undefined,
  };
}

function showFieldError(message) {
  const city = $("#city");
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

function showFormError(message) {
  const formError = $("#form-error");
  formError.textContent = message;
  formError.hidden = !message;
}

async function handlePlanSubmit(event) {
  event.preventDefault();
  if (state.busy) return;
  const form = event.currentTarget;
  const profile = readProfile(form);
  if (profile.city.length < 2) {
    showFieldError("Enter your city or town, or pick one above.");
    return;
  }
  showFieldError(null);
  showFormError("");

  state.profile = profile;
  state.language = String(new FormData(form).get("language") ?? "English");
  const activity = profile.outdoorActivity ? ` Include the best time for: ${profile.outdoorActivity}.` : "";
  state.messages = [{ role: "user", text: `Create today's clean-air plan for my household in ${profile.city}.${activity}` }];
  $("#messages").replaceChildren();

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
    showFormError(error.message);
  } finally {
    setBusy(false);
  }
}

// ---------------------------------------------------------------- Follow-up questions

async function sendFollowUp(text) {
  const question = text.trim();
  if (!question || state.busy || !state.profile) return;
  addMessage("user", question);
  state.messages.push({ role: "user", text: question });
  $("#chat-input").value = "";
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
    addMessage("error", error.message);
  } finally {
    setBusy(false);
    $("#chat-input").focus();
  }
}

// ---------------------------------------------------------------- Init

function initCityPicks() {
  const picks = document.querySelectorAll(".pick");
  picks.forEach((pick) => {
    pick.setAttribute("aria-pressed", "false");
    pick.addEventListener("click", () => {
      $("#city").value = pick.dataset.city ?? "";
      picks.forEach((p) => p.setAttribute("aria-pressed", String(p === pick)));
      showFieldError(null);
    });
  });
  $("#city").addEventListener("input", () => picks.forEach((p) => p.setAttribute("aria-pressed", "false")));
}

function init() {
  $("#profile-form").addEventListener("submit", handlePlanSubmit);
  initCityPicks();
  $("#new-plan").addEventListener("click", () => {
    showView("start");
    $("#city").focus();
  });
  $("#chat-form").addEventListener("submit", (event) => {
    event.preventDefault();
    void sendFollowUp($("#chat-input").value);
  });
  document.querySelectorAll(".chip").forEach((chip) => chip.addEventListener("click", () => void sendFollowUp(chip.textContent ?? "")));
  initTabs();
  showView("start");
}

init();
