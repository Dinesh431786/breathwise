// BreatheWise front end — plain ES module, no build step.
// All model/user text is rendered with textContent (never innerHTML) to prevent XSS.

const $ = (selector) => document.querySelector(selector);

const state = {
  profile: null,
  language: "English",
  /** Conversation sent to the agent: [{ role: "user" | "assistant", text }] */
  messages: [],
  busy: false,
};

const MODEL_NAMES = {
  "gemini-4-hydrogen": "Gemini 4 Hydrogen",
  "gemini-3.5-flash-lite": "Gemini 3.5 Flash-Lite",
};

const modelName = (id) => MODEL_NAMES[id] ?? id;

const RISK_LABELS = {
  low: "Low risk",
  moderate: "Moderate risk",
  high: "High risk",
  very_high: "Very high risk",
  severe: "Severe risk",
};

const RISK_CLASS = {
  low: "cat-good",
  moderate: "cat-moderate",
  high: "cat-poor",
  very_high: "cat-very-poor",
  severe: "cat-severe",
};

/** Small DOM helper: el("p", { className: "x" }, "text", childNode) */
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null) continue;
    if (key === "className") node.className = value;
    else if (key === "dataset") Object.assign(node.dataset, value);
    else if (key.startsWith("aria-") || key === "role" || key === "href" || key === "target" || key === "rel" || key === "type")
      node.setAttribute(key, value);
    else node[key] = value;
  }
  for (const child of children.flat()) {
    if (child === undefined || child === null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

function categoryClass(category) {
  return `cat-${String(category).toLowerCase().replace(/\s+/g, "-")}`;
}

/** "2026-11-29T14:00" → "2 PM" */
function formatHour(localTime) {
  const hour = Number.parseInt(localTime.slice(11, 13), 10);
  const suffix = hour >= 12 ? "PM" : "AM";
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12} ${suffix}`;
}

function formatDay(localTime, referenceDate) {
  const date = localTime.slice(0, 10);
  if (date === referenceDate) return "";
  const weekday = new Date(`${date}T12:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", timeZone: "UTC" });
  return `${weekday} `;
}

function formatWindow(window, referenceDate) {
  return `${formatDay(window.start, referenceDate)}${formatHour(window.start)}–${formatHour(window.end)}`;
}

// ---------------------------------------------------------------- API

/**
 * Calls the streaming agent endpoint. Each NDJSON line is an event:
 * { type: "model" | "step" } while working, then { type: "result" } or { type: "error" }.
 */
async function callAgent(onEvent) {
  const response = await fetch("/api/chat/stream", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages: state.messages, profile: state.profile, language: state.language }),
  });
  if (!response.ok || !response.body) {
    let data = null;
    try {
      data = await response.json();
    } catch {
      /* non-JSON error page */
    }
    throw new Error(data?.error ?? `Request failed (${response.status}). Please try again.`);
  }

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  let result = null;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    let newline = buffer.indexOf("\n");
    while (newline >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      newline = buffer.indexOf("\n");
      if (!line) continue;
      const event = JSON.parse(line);
      if (event.type === "result") result = event.result;
      else if (event.type === "error") throw new Error(event.error);
      else onEvent?.(event);
    }
  }
  if (!result) throw new Error("The connection ended early. Please try again.");
  return result;
}

/** Compact text version of the assistant turn, so follow-up questions keep context. */
function summariseForHistory(result) {
  const parts = [result.reply];
  if (result.plan) {
    parts.push(`Plan shown: ${result.plan.headline}`);
    for (const item of result.plan.routine) parts.push(`- ${item.time}: ${item.action}`);
  }
  return parts.join("\n").slice(0, 1800);
}

// ---------------------------------------------------------------- Progress

function startProgress() {
  $("#progress-title").textContent = "BreatheWise agent at work";
  $("#steps").replaceChildren();
  $("#model-used").textContent = "";
  $("#progress-status").textContent = "Gemini is deciding which data it needs…";
  $("#progress").hidden = false;
}

/** Live agent events → visible progress, so users watch the agent work. */
function showProgressEvent(event) {
  const status = $("#progress-status");
  if (event.type === "model") {
    if (event.reason === "fallback") {
      $("#steps").replaceChildren();
      status.textContent = `Primary model busy — switched to ${modelName(event.model)}…`;
    } else {
      status.textContent = `Planning with ${modelName(event.model)}…`;
    }
    return;
  }
  if (event.type === "step") {
    const { step } = event;
    $("#steps").append(stepItem(step));
    status.textContent = step.tool === "show_plan" ? "Plan ready!" : "Thinking about the next step…";
  }
}

function stepItem(step) {
  return el(
    "li",
    { className: step.ok ? "" : "step-failed" },
    `${step.ok ? "✓" : "✗"} ${step.label}${step.ok ? "" : " (failed — the agent adapted)"} `,
    el("span", { className: "step-time" }, `· ${step.ms} ms`),
  );
}

/** Keeps the agent's activity on screen as a transparent "how it worked" record. */
function finishProgress(result, startedAt) {
  const seconds = ((performance.now() - startedAt) / 1000).toFixed(1);
  $("#progress-title").textContent = "How the agent worked this out";
  $("#progress-status").textContent = `✓ Done in ${seconds} s with ${modelName(result.model)} — every number below comes from these tool calls.`;
  $("#steps").replaceChildren(...result.steps.map(stepItem));
  const referenceDate = result.air?.observedAt?.slice(0, 10);
  const windowsText = (result.windows ?? [])
    .filter((w) => w.best?.length)
    .map((w) => `${w.activity}: ${formatWindow(w.best[0], referenceDate)}`)
    .join(" · ");
  $("#model-used").textContent = windowsText ? `Cleanest windows found → ${windowsText}` : "";
}

// ---------------------------------------------------------------- Rendering

function renderAir(air) {
  const card = $("#air-card");
  if (!air) {
    card.hidden = true;
    return;
  }
  card.hidden = false;
  const observed = `${formatHour(air.observedAt)}, ${new Date(`${air.observedAt.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" })}`;

  const badge = el(
    "div",
    { className: `aqi-badge ${categoryClass(air.aqi.category)}`, role: "img", "aria-label": `India AQI ${air.aqi.value}, ${air.aqi.category}` },
    el("div", {}, el("div", { className: "aqi-value" }, air.aqi.value), el("div", { className: "aqi-label" }, air.aqi.category)),
  );

  const meta = el(
    "div",
    { className: "air-meta" },
    el("h3", { id: "air-title" }, `Air right now in ${air.place ?? "your area"}`),
    el("p", { className: "hint" }, `India AQI (CPCB scale) · updated ${observed} local time`),
    el(
      "ul",
      { className: "air-stats" },
      el("li", {}, "PM2.5 ", el("strong", {}, air.pm25), " µg/m³"),
      air.pm10 != null ? el("li", {}, "PM10 ", el("strong", {}, air.pm10), " µg/m³") : null,
      air.no2 != null ? el("li", {}, "NO₂ ", el("strong", {}, air.no2), " µg/m³") : null,
    ),
    el("p", { className: "why" }, air.aqi.healthNote),
    el("p", { className: "cigarettes" }, `Breathing the next 24 hours of this air ≈ ${air.cigarettesToday} cigarettes 🚬`),
  );

  card.replaceChildren(badge, meta);
}

function renderForecast(air, windows) {
  const bars = $("#forecast-bars");
  const tbody = $("#forecast-table tbody");
  bars.replaceChildren();
  tbody.replaceChildren();
  if (!air || air.hourly.length === 0) return;

  const bestStarts = new Set();
  for (const w of windows ?? []) {
    for (const b of w.best ?? []) {
      const start = Date.parse(`${b.start}:00Z`);
      const end = Date.parse(`${b.end}:00Z`);
      for (let t = start; t < end; t += 3_600_000) bestStarts.add(new Date(t).toISOString().slice(0, 13));
    }
  }

  const max = Math.max(150, ...air.hourly.map((h) => h.pm25));
  const referenceDate = air.observedAt.slice(0, 10);
  const lowest = air.hourly.reduce((a, b) => (b.pm25 < a.pm25 ? b : a));
  bars.setAttribute("role", "img");
  bars.setAttribute(
    "aria-label",
    `Hourly PM2.5 for the next ${air.hourly.length} hours. Lowest ${lowest.pm25} at ${formatDay(lowest.time, referenceDate)}${formatHour(lowest.time)}. Full values are in the table below.`,
  );

  air.hourly.forEach((hour, i) => {
    const isBest = bestStarts.has(hour.time.slice(0, 13));
    const bar = el("div", {
      className: `bar ${categoryClass(hour.category)}${isBest ? " best" : ""}`,
      title: `${formatHour(hour.time)}: PM2.5 ${hour.pm25} (AQI ${hour.aqi}, ${hour.category})`,
    });
    bar.style.height = `${Math.max(3, Math.round((hour.pm25 / max) * 100))}%`;
    if (i % 3 === 0) bar.append(el("span", { className: "bar-hour", "aria-hidden": "true" }, formatHour(hour.time)));
    bars.append(bar);

    tbody.append(
      el(
        "tr",
        {},
        el("td", {}, `${formatDay(hour.time, referenceDate)}${formatHour(hour.time)}${isBest ? " (cleanest)" : ""}`),
        el("td", {}, hour.pm25),
        el("td", {}, hour.aqi),
        el("td", {}, hour.category),
      ),
    );
  });
}

/** USP: the plan's total effect on what one adult breathes in today (usual day vs. plan). */
function renderDoseBudget(dose) {
  if (!dose) return null;
  const max = Math.max(dose.usual.micrograms, dose.plan.micrograms, 1);
  const fmt = (n) => n.toLocaleString("en-IN");
  const row = (label, value, cigs, className) => {
    const bar = el("div", { className: `dose-bar ${className}` });
    bar.style.width = `${Math.max(4, Math.round((value / max) * 100))}%`;
    return el(
      "div",
      { className: "dose-row" },
      el("span", { className: "dose-label" }, label),
      el("div", { className: "dose-track", "aria-hidden": "true" }, bar),
      el("span", { className: "dose-value" }, `${fmt(value)} µg · ≈ ${cigs} cigarettes`),
    );
  };
  return el(
    "section",
    { className: "plan-section dose", "aria-labelledby": "dose-title" },
    el("h4", { id: "dose-title" }, `🫁 Today's smog dose — this plan cuts it by ${dose.reductionPct}%`),
    el("p", { className: "why" }, "PM2.5 that one adult in your home would breathe in over the next 24 hours."),
    row("Usual day", dose.usual.micrograms, dose.usual.cigarettes, "dose-usual"),
    row("With this plan", dose.plan.micrograms, dose.plan.cigarettes, "dose-plan"),
    el(
      "details",
      {},
      el("summary", {}, "See the breakdown and assumptions"),
      el(
        "div",
        { className: "table-scroll" },
        el(
          "table",
          {},
          el("caption", { className: "visually-hidden" }, "Smog dose by part of the day"),
          el("thead", {}, el("tr", {}, el("th", { scope: "col" }, "Part of the day"), el("th", { scope: "col" }, "Usual (µg)"), el("th", { scope: "col" }, "With plan (µg)"))),
          el("tbody", {}, dose.breakdown.map((line) => el("tr", {}, el("td", {}, line.label), el("td", {}, fmt(line.usual)), el("td", {}, fmt(line.plan))))),
        ),
      ),
      el("p", { className: "hint" }, dose.note),
    ),
  );
}

/** "2026-11-29T15:00" → "20261129T150000" (floating local time, as shown in the app). */
const toIcsTime = (local) => `${local.slice(0, 16).replace(/[-:]/g, "")}00`;
const escapeIcs = (text) => String(text).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");

/** USP: one tap puts the cleanest-air windows into the family calendar (.ics works with Google, Apple and Outlook). */
function buildCalendar(windows, place) {
  const stamp = `${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`;
  const events = windows
    .filter((w) => w.best?.length)
    .map((w, i) => {
      const best = w.best[0];
      return [
        "BEGIN:VEVENT",
        `UID:breathewise-${toIcsTime(best.start)}-${i}@breathewise`,
        `DTSTAMP:${stamp}`,
        `DTSTART:${toIcsTime(best.start)}`,
        `DTEND:${toIcsTime(best.end)}`,
        `SUMMARY:${escapeIcs(`${["Good", "Satisfactory", "Moderate"].includes(best.category) ? "Clean-air window" : "Least-polluted hours"}: ${w.activity}`)}`,
        `DESCRIPTION:${escapeIcs(`Cleanest forecast hours${place ? ` in ${place}` : ""}: average PM2.5 ${best.avgPm25} µg/m³ (India AQI ${best.indiaAqi}, ${best.category}). Planned with BreatheWise.`)}`,
        "BEGIN:VALARM",
        "TRIGGER:-PT15M",
        "ACTION:DISPLAY",
        `DESCRIPTION:${escapeIcs(`Clean air soon: ${w.activity}`)}`,
        "END:VALARM",
        "END:VEVENT",
      ].join("\r\n");
    });
  if (events.length === 0) return null;
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//BreatheWise//Clean-air windows//EN", "CALSCALE:GREGORIAN", ...events, "END:VCALENDAR", ""].join("\r\n");
}

function calendarButton(windows, place) {
  const ics = buildCalendar(windows ?? [], place);
  if (!ics) return null;
  const button = el("button", { type: "button", className: "btn btn-secondary calendar-btn" }, "📅 Add clean-air windows to my calendar");
  button.addEventListener("click", () => {
    const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
    const link = el("a", { href: url });
    link.download = "breathewise-clean-air-windows.ics";
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    button.textContent = "📅 Calendar file downloaded ✓";
  });
  return button;
}

function renderPlan(plan, result = {}) {
  const card = $("#plan-card");
  if (!plan) return;
  card.hidden = false;

  const head = el(
    "div",
    { className: "plan-head" },
    el("div", {}, el("h3", { id: "plan-title" }, "Your clean-air plan"), el("p", { className: "plan-headline" }, ...richText(plan.headline))),
    el("span", { className: `risk ${RISK_CLASS[plan.risk_level] ?? ""}` }, RISK_LABELS[plan.risk_level] ?? plan.risk_level),
  );

  const routine = el(
    "section",
    { className: "plan-section", "aria-labelledby": "routine-title" },
    el("h4", { id: "routine-title" }, "⏰ Today's low-exposure routine"),
    el(
      "ol",
      { className: "timeline" },
      plan.routine.map((item) =>
        el("li", {}, el("span", { className: "time" }, item.time), el("div", {}, el("p", { className: "action" }, ...richText(item.action)), el("p", { className: "why" }, ...richText(item.why)))),
      ),
    ),
    calendarButton(result.windows, result.air?.place),
  );

  const tips = plan.indoor_tips.length
    ? el(
        "section",
        { className: "plan-section", "aria-labelledby": "tips-title" },
        el("h4", { id: "tips-title" }, "🏠 Indoor air hacks for your home"),
        el(
          "ul",
          { className: "tile-grid" },
          plan.indoor_tips.map((tip) =>
            el(
              "li",
              { className: "tile" },
              el("h5", {}, tip.tip),
              el("p", { className: "impact" }, el("span", { className: "impact-tag" }, "Impact"), ...richText(tip.impact)),
              el("p", { className: "why" }, ...richText(tip.why)),
            ),
          ),
        ),
      )
    : null;

  const swaps = plan.swaps.length
    ? el(
        "section",
        { className: "plan-section", "aria-labelledby": "swaps-title" },
        el("h4", { id: "swaps-title" }, "🌱 Smarter swaps — protect yourself and pollute less"),
        el(
          "ul",
          { className: "tile-grid" },
          plan.swaps.map((swap) =>
            el(
              "li",
              { className: "tile" },
              el("h5", {}, swap.swap),
              el("p", { className: "impact" }, el("span", { className: "impact-tag" }, "Your lungs"), ...richText(swap.exposure_impact)),
              el("p", { className: "impact" }, el("span", { className: "impact-tag" }, "City air"), ...richText(swap.emission_impact)),
              el("p", { className: "why" }, ...richText(swap.why)),
            ),
          ),
        ),
      )
    : null;

  const copyButton = el("button", { type: "button", className: "btn btn-secondary" }, "Copy message");
  copyButton.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(plan.community_message);
      copyButton.textContent = "Copied ✓";
    } catch {
      copyButton.textContent = "Copy failed — select the text instead";
    }
    window.setTimeout(() => (copyButton.textContent = "Copy message"), 2500);
  });

  const community = el(
    "section",
    { className: "community", "aria-labelledby": "community-title" },
    el("h4", { id: "community-title" }, "🏘️ Share with your society / RWA group"),
    el("blockquote", {}, plan.community_message),
    el(
      "div",
      { className: "button-row" },
      copyButton,
      el(
        "a",
        { className: "btn btn-primary", href: `https://wa.me/?text=${encodeURIComponent(plan.community_message)}`, target: "_blank", rel: "noopener noreferrer" },
        "Share on WhatsApp",
      ),
    ),
  );

  card.replaceChildren(...[head, renderDoseBudget(result.dayExposure), routine, tips, swaps, community].filter(Boolean));
}

function renderResult(result) {
  if (result.air) {
    renderAir(result.air);
    renderForecast(result.air, result.windows);
  }
  if (result.plan) renderPlan(result.plan, result);
  $("#results").hidden = false;
}

/** Turns "**bold**" into <strong> nodes; everything stays text (no HTML parsing). */
function richText(text) {
  return String(text)
    .split(/\*\*(.+?)\*\*/g)
    .map((part, i) => (i % 2 === 1 ? el("strong", {}, part) : part.replace(/^#+\s*/gm, "")));
}

function addMessage(role, text) {
  const node = el("p", { className: `msg msg-${role}` }, ...richText(text));
  $("#messages").append(node);
  node.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

// ---------------------------------------------------------------- Form handling

function readProfile(form) {
  const data = new FormData(form);
  const commuteMode = data.get("commuteMode");
  const km = Number.parseFloat(String(data.get("commuteKm") ?? ""));
  const outdoorActivity = String(data.get("outdoorActivity") ?? "").trim();
  return {
    city: String(data.get("city") ?? "").trim(),
    members: data.getAll("members").map(String),
    commuteMode: commuteMode ? String(commuteMode) : undefined,
    commuteKm: Number.isFinite(km) && km > 0 ? km : undefined,
    cookingFuel: String(data.get("cookingFuel") ?? "lpg"),
    hasPurifier: data.get("hasPurifier") === "on",
    outdoorActivity: outdoorActivity || undefined,
  };
}

function setBusy(busy) {
  state.busy = busy;
  $("#submit-btn").disabled = busy;
  $("#chat-send").disabled = busy;
  $("#submit-btn").textContent = busy ? "Working on your plan…" : "Get my clean-air plan";
  document.querySelector("main").setAttribute("aria-busy", String(busy));
}

async function handlePlanSubmit(event) {
  event.preventDefault();
  if (state.busy) return;
  const form = event.currentTarget;
  const errorBox = $("#form-error");
  const cityInput = $("#city");
  const profile = readProfile(form);

  if (profile.city.length < 2) {
    cityInput.setAttribute("aria-invalid", "true");
    errorBox.textContent = "Please enter your city or town.";
    errorBox.hidden = false;
    cityInput.focus();
    return;
  }
  cityInput.removeAttribute("aria-invalid");
  errorBox.hidden = true;

  state.profile = profile;
  state.language = String(new FormData(form).get("language") ?? "English");
  const ask = `Create today's clean-air plan for my household in ${profile.city}.${
    profile.outdoorActivity ? ` Include the best time for: ${profile.outdoorActivity}.` : ""
  }`;
  state.messages = [{ role: "user", text: ask }];
  $("#messages").replaceChildren();

  setBusy(true);
  startProgress();
  const startedAt = performance.now();
  try {
    const result = await callAgent(showProgressEvent);
    state.messages.push({ role: "assistant", text: summariseForHistory(result) });
    finishProgress(result, startedAt);
    renderResult(result);
    $("#chat").hidden = false;
    $("#results-title").focus({ preventScroll: true });
    $("#progress").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (error) {
    state.messages = [];
    $("#progress").hidden = true;
    errorBox.textContent = error.message;
    errorBox.hidden = false;
  } finally {
    setBusy(false);
  }
}

async function sendFollowUp(text) {
  const question = text.trim();
  if (!question || state.busy || !state.profile) return;
  addMessage("user", question);
  state.messages.push({ role: "user", text: question });
  $("#chat-input").value = "";
  setBusy(true);
  const thinking = el("p", { className: "msg msg-assistant", role: "status" }, "Thinking…");
  $("#messages").append(thinking);
  try {
    const result = await callAgent((event) => {
      if (event.type === "step") thinking.textContent = `Thinking… ✓ ${event.step.label}`;
    });
    thinking.remove();
    addMessage("assistant", result.reply);
    state.messages.push({ role: "assistant", text: summariseForHistory(result) });
    if (result.air || result.plan) renderResult(result);
  } catch (error) {
    thinking.remove();
    state.messages.pop();
    addMessage("error", error.message);
  } finally {
    setBusy(false);
    $("#chat-input").focus();
  }
}

function init() {
  $("#profile-form").addEventListener("submit", handlePlanSubmit);
  $("#chat-form").addEventListener("submit", (event) => {
    event.preventDefault();
    void sendFollowUp($("#chat-input").value);
  });
  document.querySelectorAll(".chip").forEach((chip) => chip.addEventListener("click", () => void sendFollowUp(chip.textContent ?? "")));
  $("#air-card").hidden = true;
}

init();
