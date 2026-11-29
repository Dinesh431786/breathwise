// BreatheWise front end — plain ES module, no build step.
// Flow: 1) your home  2) the agent plans (live)  3) your day (dashboard with tabs).
// All model and user text is rendered with textContent (never innerHTML) to prevent XSS.

const $ = (selector) => document.querySelector(selector);

const state = {
  profile: null,
  language: "English",
  /** Conversation sent to the agent: [{ role: "user" | "assistant", text }] */
  messages: [],
  busy: false,
  lastResult: null,
};

const MODEL_NAMES = {
  "gemini-4-hydrogen": "Gemini 4 Hydrogen",
  "gemini-3.5-flash-lite": "Gemini 3.5 Flash-Lite",
};
const modelName = (id) => MODEL_NAMES[id] ?? id;

const RISK_LABELS = {
  low: "Low risk today",
  moderate: "Moderate risk today",
  high: "High risk today",
  very_high: "Very high risk today",
  severe: "Severe risk today",
};
const RISK_CLASS = {
  low: "cat-good",
  moderate: "cat-moderate",
  high: "cat-poor",
  very_high: "cat-very-poor",
  severe: "cat-severe",
};

/** Typical number of tool steps in a plan; drives the progress bar (goal-gradient). */
const EXPECTED_STEPS = 6;

// ---------------------------------------------------------------- Helpers

/** Small DOM helper: el("p", { className: "x" }, "text", childNode) */
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "className") node.className = value;
    else if (key.startsWith("aria-") || ["role", "href", "target", "rel", "type", "title", "tabindex"].includes(key)) node.setAttribute(key, value);
    else node[key] = value;
  }
  for (const child of children.flat()) {
    if (child === undefined || child === null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

/** Turns "**bold**" into <strong> nodes; everything stays text (no HTML parsing). */
function richText(text) {
  return String(text ?? "")
    .split(/\*\*(.+?)\*\*/g)
    .map((part, i) => (i % 2 === 1 ? el("strong", {}, part) : part.replace(/^#+\s*/gm, "")));
}

const categoryClass = (category) => `cat-${String(category).toLowerCase().replace(/\s+/g, "-")}`;
const fmtNumber = (n) => Number(n).toLocaleString("en-IN");

/** "2026-11-29T14:00" → "2 PM" */
function formatHour(localTime) {
  const hour = Number.parseInt(localTime.slice(11, 13), 10);
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12} ${hour >= 12 ? "PM" : "AM"}`;
}

function formatDay(localTime, referenceDate) {
  const date = localTime.slice(0, 10);
  if (date === referenceDate) return "";
  return `${new Date(`${date}T12:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", timeZone: "UTC" })} `;
}

const formatWindow = (w, referenceDate) => `${formatDay(w.start, referenceDate)}${formatHour(w.start)}–${formatHour(w.end)}`;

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
    throw new Error(data?.error ?? `The request failed (HTTP ${response.status}). Try again.`);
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
  if (!result) throw new Error("The connection closed before the plan arrived. Try again.");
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

// ---------------------------------------------------------------- Step 2: live progress

function stepItem(step) {
  return el(
    "li",
    { className: step.ok ? "" : "step-failed" },
    el("span", { className: "step-mark", "aria-hidden": "true" }, step.ok ? "✓" : "✗"),
    el("span", {}, `${step.label}${step.ok ? "" : " (failed — the agent adapted)"} `, el("span", { className: "step-time" }, `${step.ms} ms`)),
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
    detail.textContent = detail.dataset.default ?? detail.textContent;
    detail.dataset.default = detail.textContent;
  });
}

/** Ticks off the stage a tool belongs to and highlights the next one still pending. */
function markStage(step) {
  const stage = document.querySelector(`.stages li[data-stage="${step.tool}"]`);
  if (!stage) return;
  stage.classList.remove("active");
  stage.classList.add(step.ok ? "done" : "failed");
  stage.querySelector(".stage-detail").textContent = `${step.label} · ${step.ms} ms`;
  const next = document.querySelector(".stages li:not(.done):not(.failed)");
  document.querySelectorAll(".stages li.active").forEach((s) => s.classList.remove("active"));
  next?.classList.add("active");
}

function startProgress() {
  $("#live-steps").replaceChildren();
  resetStages();
  $("#progress-status").textContent = "Gemini is deciding which data it needs…";
  setProgress(0.06);
}

/** Live agent events → visible progress (Doherty threshold: something changes every second or two). */
function showProgressEvent(event) {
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
    setProgress(event.step.tool === "show_plan" ? 1 : Math.min(0.92, 0.1 + done / (EXPECTED_STEPS + 1)));
    status.textContent = event.step.tool === "show_plan" ? "Your plan is ready." : `Step ${done} done — choosing the next one…`;
  }
}

// ---------------------------------------------------------------- Step 3: dashboard

/** The single most useful answer: the soonest cleanest window the agent found (answer-first UX). */
function soonestWindow(windows) {
  return (windows ?? [])
    .map((w) => w.best?.[0])
    .filter(Boolean)
    .sort((a, b) => a.start.localeCompare(b.start))[0];
}

function bestTimeCallout(air, windows) {
  const best = soonestWindow(windows);
  if (!best || !air) return null;
  const referenceDate = air.observedAt.slice(0, 10);
  if (best.avgPm25 >= air.pm25 * 0.9) {
    return el(
      "div",
      { className: "best-callout" },
      el("p", { className: "best-label" }, "No cleaner window in the next 48 hours"),
      el("p", { className: "why" }, "Keep windows shut, limit time outdoors and wear a well-fitted N95 if you must go out."),
    );
  }
  const clean = CLEAN_CATEGORIES.includes(best.category);
  return el(
    "div",
    { className: "best-callout" },
    el("p", { className: "best-label" }, clean ? "Best time to step out" : "Least-bad time to step out"),
    el("p", { className: "best-time" }, formatWindow(best, referenceDate)),
    el("p", { className: "why" }, `${best.category} air (PM2.5 ${best.avgPm25} vs ${air.pm25} now). Until then, keep windows shut.`),
  );
}

function numbersExplainer(healthNote) {
  return el(
    "details",
    { className: "explain" },
    el("summary", {}, "What do these numbers mean?"),
    el(
      "p",
      { className: "why" },
      `${healthNote ? `${healthNote} ` : ""}PM2.5 are particles smaller than 2.5 micrometres — fine enough to reach deep into the lungs. India's AQI (CPCB) runs from 0 to 500: up to 100 is satisfactory, above 300 is very poor. The cigarette comparison is Berkeley Earth's estimate: breathing 22 µg/m³ of PM2.5 for a day is about one cigarette.`,
    ),
  );
}

function renderSummary(air, plan, windows) {
  const box = $("#air-summary");
  const chip = $("#summary-chip");
  if (!air) {
    box.replaceChildren();
    chip.hidden = true;
    return;
  }
  const observed = `${formatHour(air.observedAt)}, ${new Date(`${air.observedAt.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" })}`;
  box.replaceChildren(
    el(
      "div",
      { className: `aqi-badge ${categoryClass(air.aqi.category)}`, role: "img", "aria-label": `India AQI ${air.aqi.value}, ${air.aqi.category}` },
      el("div", {}, el("div", { className: "aqi-value" }, air.aqi.value), el("div", { className: "aqi-label" }, air.aqi.category)),
    ),
    el(
      "div",
      {},
      el("p", { className: "air-place" }, `${air.place ?? "Your area"} right now`),
      el(
        "ul",
        { className: "air-facts" },
        el("li", {}, "PM2.5 ", el("strong", {}, air.pm25), " µg/m³"),
        air.pm10 != null ? el("li", {}, "PM10 ", el("strong", {}, air.pm10), " µg/m³") : null,
        air.no2 != null ? el("li", {}, "NO₂ ", el("strong", {}, air.no2), " µg/m³") : null,
        el("li", {}, "Like smoking ", el("strong", {}, `≈ ${air.cigarettesToday} cigarettes`), " a day"),
        el("li", {}, `Updated ${observed} local time`),
      ),
      plan ? el("span", { className: `risk ${RISK_CLASS[plan.risk_level] ?? ""}` }, RISK_LABELS[plan.risk_level] ?? plan.risk_level) : null,
    ),
    bestTimeCallout(air, windows),
    numbersExplainer(air.aqi.healthNote),
  );

  chip.replaceChildren(el("span", {}, air.place?.split(",")[0] ?? ""), el("span", { className: `mini-aqi ${categoryClass(air.aqi.category)}` }, `AQI ${air.aqi.value}`));
  chip.hidden = false;
}

function renderRibbon(air, windows) {
  const ribbon = $("#day-ribbon");
  const axis = $("#ribbon-axis");
  const tbody = $("#forecast-table tbody");
  ribbon.replaceChildren();
  axis.replaceChildren();
  tbody.replaceChildren();
  if (!air?.hourly?.length) return;

  const bestHours = new Set();
  for (const w of windows ?? []) {
    for (const b of w.best?.slice(0, 1) ?? []) {
      for (let t = Date.parse(`${b.start}:00Z`); t < Date.parse(`${b.end}:00Z`); t += 3_600_000) {
        bestHours.add(new Date(t).toISOString().slice(0, 13));
      }
    }
  }
  const referenceDate = air.observedAt.slice(0, 10);
  const hours = air.hourly.slice(0, 48);
  ribbon.style.gridTemplateColumns = `repeat(${hours.length}, minmax(0, 1fr))`;
  const cleanest = hours.reduce((a, b) => (b.pm25 < a.pm25 ? b : a));
  ribbon.setAttribute("role", "img");
  ribbon.setAttribute(
    "aria-label",
    `Next ${hours.length} hours of air. Cleanest hour ${formatDay(cleanest.time, referenceDate)}${formatHour(cleanest.time)} at PM2.5 ${cleanest.pm25}. The full values are in the table below.`,
  );

  hours.forEach((hour, i) => {
    const best = bestHours.has(hour.time.slice(0, 13));
    const cell = el("span", { className: `cell ${categoryClass(hour.category)}${best ? " best" : ""}`, title: `${formatHour(hour.time)}: PM2.5 ${hour.pm25}, AQI ${hour.aqi} (${hour.category})` });
    cell.style.setProperty("--i", String(i));
    ribbon.append(cell);
    tbody.append(
      el(
        "tr",
        {},
        el("td", {}, `${formatDay(hour.time, referenceDate)}${formatHour(hour.time)}${best ? " (cleanest)" : ""}`),
        el("td", {}, hour.pm25),
        el("td", {}, hour.aqi),
        el("td", {}, hour.category),
      ),
    );
  });
  const step = hours.length > 24 ? 8 : 6;
  for (let i = 0; i < hours.length; i += step) axis.append(el("span", {}, `${formatDay(hours[i].time, referenceDate)}${formatHour(hours[i].time)}`));

  renderWindowList(windows, referenceDate);
}

/** Groups activities that share the same cleanest window: "Tue 2–3 PM · Moderate — airing the home, evening walk". */
function renderWindowList(windows, referenceDate) {
  const list = $("#ribbon-windows");
  const groups = new Map();
  for (const w of windows ?? []) {
    const best = w.best?.[0];
    if (!best) continue;
    const key = `${best.start}|${best.end}`;
    const group = groups.get(key) ?? { best, activities: [] };
    group.activities.push(w.activity);
    groups.set(key, group);
  }
  list.replaceChildren(
    ...[...groups.values()].map(({ best, activities }) =>
      el(
        "li",
        {},
        el("span", { className: `window-time ${categoryClass(best.category)}` }, formatWindow(best, referenceDate)),
        el("span", {}, `${activities.join(", ")} · PM2.5 ${best.avgPm25}, ${best.category}`),
      ),
    ),
  );
  list.hidden = groups.size === 0;
}

/** "2026-11-29T15:00" → "20261129T150000" (floating local time, as shown in the app). */
const toIcsTime = (local) => `${local.slice(0, 16).replace(/[-:]/g, "")}00`;
const escapeIcs = (text) => String(text).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
const CLEAN_CATEGORIES = ["Good", "Satisfactory", "Moderate"];

/** The cleanest windows as an .ics file (Google, Apple and Outlook calendars), with a 15-minute reminder. */
function buildCalendar(windows, place) {
  const stamp = `${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`;
  const events = (windows ?? [])
    .filter((w) => w.best?.length)
    .map((w, i) => {
      const best = w.best[0];
      const kind = CLEAN_CATEGORIES.includes(best.category) ? "Clean-air window" : "Least-polluted hours";
      return [
        "BEGIN:VEVENT",
        `UID:breathewise-${toIcsTime(best.start)}-${i}@breathewise`,
        `DTSTAMP:${stamp}`,
        `DTSTART:${toIcsTime(best.start)}`,
        `DTEND:${toIcsTime(best.end)}`,
        `SUMMARY:${escapeIcs(`${kind}: ${w.activity}`)}`,
        `DESCRIPTION:${escapeIcs(`Cleanest forecast hours${place ? ` in ${place}` : ""}: average PM2.5 ${best.avgPm25} µg/m³ (India AQI ${best.indiaAqi}, ${best.category}). Planned with BreatheWise.`)}`,
        "BEGIN:VALARM",
        "TRIGGER:-PT15M",
        "ACTION:DISPLAY",
        `DESCRIPTION:${escapeIcs(`Coming up: ${w.activity}`)}`,
        "END:VALARM",
        "END:VEVENT",
      ].join("\r\n");
    });
  if (events.length === 0) return null;
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//BreatheWise//Clean-air windows//EN", "CALSCALE:GREGORIAN", ...events, "END:VCALENDAR", ""].join("\r\n");
}

function calendarButton(windows, place) {
  const ics = buildCalendar(windows, place);
  if (!ics) return null;
  const button = el("button", { type: "button", className: "btn btn-secondary calendar-btn" }, "Add these times to my calendar");
  button.addEventListener("click", () => {
    const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
    const link = el("a", { href: url });
    link.download = "breathewise-clean-air-windows.ics";
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    button.textContent = "Added — calendar file downloaded";
  });
  return button;
}

function renderPlanTab(plan, result) {
  const panel = $("#panel-plan");
  panel.replaceChildren(
    el("h3", {}, "Your low-exposure routine"),
    el(
      "ol",
      { className: "timeline" },
      plan.routine.map((item) =>
        el(
          "li",
          {},
          el("span", { className: "time" }, item.time),
          el("div", {}, el("p", { className: "action" }, ...richText(item.action)), el("p", { className: "why" }, ...richText(item.why))),
        ),
      ),
    ),
    el("div", { className: "panel-actions" }, calendarButton(result.windows, result.air?.place)),
  );
}

/** USP: the plan's total effect on what one adult breathes in today (usual day vs. plan). */
function renderDoseTab(dose) {
  const panel = $("#panel-dose");
  if (!dose) {
    panel.replaceChildren(el("p", { className: "why" }, "Add your commute under “More details” to see your full daily smog dose."));
    return;
  }
  const max = Math.max(dose.usual.micrograms, dose.plan.micrograms, 1);
  const row = (label, value, cigs, className) => {
    const bar = el("div", { className: `dose-bar ${className}` });
    bar.style.width = `${Math.max(4, Math.round((value / max) * 100))}%`;
    return el(
      "div",
      { className: "dose-row" },
      el("span", { className: "dose-label" }, label),
      el("div", { className: "dose-track", "aria-hidden": "true" }, bar),
      el("span", { className: "dose-value" }, `${fmtNumber(value)} µg ≈ ${cigs} cigarettes`),
    );
  };
  panel.replaceChildren(
    el("div", { className: "dose-hero" }, el("span", { className: "dose-number" }, `−${dose.reductionPct}%`), el("h3", {}, "less smog in your lungs today with this plan")),
    el("p", { className: "why" }, "PM2.5 one adult in your home would breathe in over the next 24 hours — commute, outdoor time, sleep and time at home."),
    row("Usual day", dose.usual.micrograms, dose.usual.cigarettes, "dose-usual"),
    row("With this plan", dose.plan.micrograms, dose.plan.cigarettes, "dose-plan"),
    el(
      "details",
      { className: "dose-details" },
      el("summary", {}, "See where the dose comes from"),
      el(
        "div",
        { className: "table-scroll" },
        el(
          "table",
          {},
          el("caption", { className: "visually-hidden" }, "Smog dose by part of the day"),
          el("thead", {}, el("tr", {}, el("th", { scope: "col" }, "Part of the day"), el("th", { scope: "col" }, "Usual (µg)"), el("th", { scope: "col" }, "With plan (µg)"))),
          el("tbody", {}, dose.breakdown.map((line) => el("tr", {}, el("td", {}, line.label), el("td", {}, fmtNumber(line.usual)), el("td", {}, fmtNumber(line.plan))))),
        ),
      ),
      el("p", { className: "hint" }, dose.note),
    ),
  );
}

function renderHomeTab(plan) {
  const panel = $("#panel-home");
  const sections = [];
  if (plan.indoor_tips.length) {
    sections.push(
      el("h3", {}, "Indoor air, tailored to your home"),
      el(
        "ul",
        { className: "item-list" },
        plan.indoor_tips.map((tip) =>
          el(
            "li",
            {},
            el("p", { className: "item-title" }, ...richText(tip.tip)),
            el("p", { className: "impact" }, el("span", { className: "impact-tag" }, "Impact"), el("span", {}, ...richText(tip.impact))),
            el("p", { className: "why" }, ...richText(tip.why)),
          ),
        ),
      ),
    );
  }
  if (plan.swaps.length) {
    sections.push(
      el("h3", {}, "Swaps that protect you and pollute less"),
      el(
        "ul",
        { className: "item-list" },
        plan.swaps.map((swap) =>
          el(
            "li",
            {},
            el("p", { className: "item-title" }, ...richText(swap.swap)),
            el("p", { className: "impact" }, el("span", { className: "impact-tag" }, "Your lungs"), el("span", {}, ...richText(swap.exposure_impact))),
            el("p", { className: "impact" }, el("span", { className: "impact-tag" }, "City air"), el("span", {}, ...richText(swap.emission_impact))),
            el("p", { className: "why" }, ...richText(swap.why)),
          ),
        ),
      ),
    );
  }
  panel.replaceChildren(...(sections.length ? sections : [el("p", { className: "why" }, "No home changes needed today.")]));
}

function renderShareTab(plan) {
  const copyButton = el("button", { type: "button", className: "btn btn-secondary" }, "Copy message");
  copyButton.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(plan.community_message);
      copyButton.textContent = "Copied";
    } catch {
      copyButton.textContent = "Copy failed — select the text instead";
    }
    window.setTimeout(() => (copyButton.textContent = "Copy message"), 2500);
  });
  $("#panel-share").replaceChildren(
    el("h3", {}, "Share with your housing society"),
    el("p", { className: "why" }, "A ready-to-send note for your society or RWA group, so neighbours can plan around the same clean hours."),
    el("blockquote", { className: "share-quote" }, plan.community_message),
    el(
      "div",
      { className: "panel-actions" },
      el("a", { className: "btn btn-primary", href: `https://wa.me/?text=${encodeURIComponent(plan.community_message)}`, target: "_blank", rel: "noopener noreferrer" }, "Share on WhatsApp"),
      copyButton,
    ),
  );
}

function renderHowTab(result, seconds) {
  const referenceDate = result.air?.observedAt?.slice(0, 10);
  const windowsText = (result.windows ?? [])
    .filter((w) => w.best?.length)
    .map((w) => `${w.activity}: ${formatWindow(w.best[0], referenceDate)}`);
  $("#panel-how").replaceChildren(
    el("h3", {}, `The agent made ${result.steps.length} tool calls in ${seconds} s`),
    el("p", { className: "why" }, `Reasoning by ${modelName(result.model)}. Every number in your plan comes from these calls — live air data and cited reference tables — never from the model's memory.`),
    el("ol", { className: "steps" }, result.steps.map(stepItem)),
    windowsText.length ? el("p", { className: "hint" }, `Cleanest windows found: ${windowsText.join("; ")}.`) : null,
  );
}

function renderResult(result, seconds) {
  state.lastResult = result;
  renderSummary(result.air, result.plan, result.windows);
  renderRibbon(result.air, result.windows);
  if (result.plan) {
    $("#dash-title").replaceChildren(...richText(result.plan.headline));
    renderPlanTab(result.plan, result);
    renderDoseTab(result.dayExposure);
    renderHomeTab(result.plan);
    renderShareTab(result.plan);
  }
  if (seconds !== undefined) renderHowTab(result, seconds);
}

// ---------------------------------------------------------------- Tabs (WAI-ARIA tabs pattern)

function selectTab(tab, focus = false) {
  const tabs = [...document.querySelectorAll('[role="tab"]')];
  for (const t of tabs) {
    const selected = t === tab;
    t.setAttribute("aria-selected", String(selected));
    t.tabIndex = selected ? 0 : -1;
    document.getElementById(t.getAttribute("aria-controls")).hidden = !selected;
  }
  if (focus) tab.focus();
}

function initTabs() {
  const tabs = [...document.querySelectorAll('[role="tab"]')];
  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => selectTab(tab));
    tab.addEventListener("keydown", (event) => {
      const moves = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 };
      if (!(event.key in moves)) return;
      event.preventDefault();
      selectTab(tabs[(moves[event.key] + tabs.length) % tabs.length], true);
    });
  });
}

// ---------------------------------------------------------------- Step 1: form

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

function setBusy(busy) {
  state.busy = busy;
  $("#submit-btn").disabled = busy;
  $("#chat-send").disabled = busy;
  $("#submit-btn").textContent = busy ? "Building your plan…" : "Build my clean-air plan";
  $("main").setAttribute("aria-busy", String(busy));
}

function showFieldError(message) {
  const city = $("#city");
  const error = $("#city-error");
  if (message) {
    city.setAttribute("aria-invalid", "true");
    error.textContent = message;
    error.hidden = false;
    city.focus();
  } else {
    city.removeAttribute("aria-invalid");
    error.hidden = true;
  }
}

async function handlePlanSubmit(event) {
  event.preventDefault();
  if (state.busy) return;
  const form = event.currentTarget;
  const formError = $("#form-error");
  const profile = readProfile(form);

  if (profile.city.length < 2) {
    showFieldError("Enter your city or town, or pick one above.");
    return;
  }
  showFieldError(null);
  formError.hidden = true;

  state.profile = profile;
  state.language = String(new FormData(form).get("language") ?? "English");
  state.messages = [
    {
      role: "user",
      text: `Create today's clean-air plan for my household in ${profile.city}.${profile.outdoorActivity ? ` Include the best time for: ${profile.outdoorActivity}.` : ""}`,
    },
  ];
  $("#messages").replaceChildren();

  setBusy(true);
  showView("working");
  startProgress();
  const startedAt = performance.now();
  try {
    const result = await callAgent(showProgressEvent);
    if (!result.plan) {
      // e.g. an unknown city: stay on the form and show the agent's explanation instead of an empty dashboard.
      state.messages = [];
      showView("start");
      formError.textContent = result.reply;
      formError.hidden = false;
      $("#city").focus();
      return;
    }
    state.messages.push({ role: "assistant", text: summariseForHistory(result) });
    renderResult(result, ((performance.now() - startedAt) / 1000).toFixed(1));
    // Empty state as an invitation: the assistant opens the conversation.
    $("#messages").replaceChildren(
      el(
        "div",
        { className: "msg msg-intro" },
        el("p", {}, `I've planned your day for ${profile.city}. Ask me anything — when to step out, masks, purifiers or your commute — and I'll check the live forecast before answering.`),
      ),
    );
    selectTab($("#tab-plan"));
    showView("dashboard");
    $("#dash-title").focus({ preventScroll: true });
  } catch (error) {
    state.messages = [];
    showView("start");
    formError.textContent = error.message;
    formError.hidden = false;
  } finally {
    setBusy(false);
  }
}

// ---------------------------------------------------------------- Ask panel

function addMessage(role, text, chart = null) {
  // Chart first, then the words: the picture answers "when" at a glance.
  const node = el("div", { className: `msg msg-${role}` }, chart, el("p", {}, ...richText(text)));
  const box = $("#messages");
  box.append(node);
  // Scroll only the conversation (never the page): answers align to their start, questions to the end.
  if (box.scrollHeight > box.clientHeight) {
    box.scrollTo({ top: role === "assistant" ? node.offsetTop - 4 : box.scrollHeight, behavior: "smooth" });
  } else {
    node.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
  return node;
}

/**
 * Answers about timing come with a picture: a mini 48-hour ribbon with the window the
 * agent found for this question outlined, so the answer is visible at a glance.
 */
function answerChart(result) {
  const air = result.air;
  // The agent may refine its search; the last window found is the one the answer cites.
  const window = [...(result.windows ?? [])].reverse().find((w) => w.best?.length);
  if (!air?.hourly?.length || !window) return null;
  const best = window.best[0];
  const referenceDate = air.observedAt.slice(0, 10);
  const start = Date.parse(`${best.start}:00Z`);
  const end = Date.parse(`${best.end}:00Z`);
  const hours = air.hourly.slice(0, 48);

  const ribbon = el("div", { className: "ribbon ribbon-mini", "aria-hidden": "true" });
  ribbon.style.gridTemplateColumns = `repeat(${hours.length}, minmax(0, 1fr))`;
  for (const hour of hours) {
    const t = Date.parse(`${hour.time.slice(0, 16)}:00Z`);
    ribbon.append(el("span", { className: `cell ${categoryClass(hour.category)}${t >= start && t < end ? " best" : ""}` }));
  }
  const label = `${window.activity}: ${formatWindow(best, referenceDate)} · ${best.category}, PM2.5 ${best.avgPm25}`;
  return el(
    "figure",
    { className: "msg-chart", role: "img", "aria-label": `Next ${hours.length} hours of air; best window for ${label}` },
    ribbon,
    el("div", { className: "ribbon-axis", "aria-hidden": "true" }, el("span", {}, "Now"), el("span", {}, `+${hours.length} h`)),
    el("figcaption", {}, el("span", { className: `window-time ${categoryClass(best.category)}` }, formatWindow(best, referenceDate)), ` ${window.activity}`),
  );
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
      if (event.type === "step") thinking.textContent = `Thinking… ${event.step.label}`;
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

function init() {
  $("#profile-form").addEventListener("submit", handlePlanSubmit);
  document.querySelectorAll(".pick").forEach((pick) => pick.setAttribute("aria-pressed", "false"));
  document.querySelectorAll(".pick").forEach((pick) =>
    pick.addEventListener("click", () => {
      $("#city").value = pick.dataset.city ?? "";
      document.querySelectorAll(".pick").forEach((p) => p.setAttribute("aria-pressed", String(p === pick)));
      showFieldError(null);
    }),
  );
  $("#city").addEventListener("input", () => document.querySelectorAll(".pick").forEach((p) => p.setAttribute("aria-pressed", "false")));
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
