/** Step 3 — the dashboard: answer-first summary, 48-hour ribbon, tabbed plan. */
import { buildCalendar } from "./calendar.js";
import { $, el, richText } from "./dom.js";
import {
  CLEAN_CATEGORIES,
  RISK_CLASS,
  RISK_LABELS,
  categoryClass,
  formatDay,
  formatHour,
  formatNumber,
  formatWindow,
  modelName,
  soonestWindow,
} from "./format.js";
import { stepItem } from "./progress.js";

// ---------------------------------------------------------------- Summary card

function bestTimeCallout(air, windows) {
  const best = soonestWindow(windows);
  if (!best || !air) return null;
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
    el("p", { className: "best-time" }, formatWindow(best, air.observedAt.slice(0, 10))),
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
      `${healthNote ? `${healthNote} ` : ""}PM2.5 are particles smaller than 2.5 micrometres — fine enough to reach deep into the lungs. ` +
        "India's AQI (CPCB) runs from 0 to 500: up to 100 is satisfactory, above 300 is very poor. " +
        "The cigarette comparison is Berkeley Earth's estimate: breathing 22 µg/m³ of PM2.5 for a day is about one cigarette.",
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
  const date = new Date(`${air.observedAt.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  box.replaceChildren(
    el(
      "div",
      {
        className: `aqi-badge ${categoryClass(air.aqi.category)}`,
        role: "img",
        "aria-label": `India AQI ${air.aqi.value}, ${air.aqi.category}`,
      },
      el("div", {}, el("div", { className: "aqi-value" }, air.aqi.value), el("div", { className: "aqi-label" }, air.aqi.category)),
    ),
    el(
      "div",
      {},
      el("h2", { className: "air-place" }, `${air.place ?? "Your area"} right now`),
      el(
        "ul",
        { className: "air-facts" },
        el("li", {}, "PM2.5 ", el("strong", {}, air.pm25), " µg/m³"),
        air.pm10 != null ? el("li", {}, "PM10 ", el("strong", {}, air.pm10), " µg/m³") : null,
        air.no2 != null ? el("li", {}, "NO₂ ", el("strong", {}, air.no2), " µg/m³") : null,
        el("li", {}, "Like smoking ", el("strong", {}, `≈ ${air.cigarettesToday} cigarettes`), " a day"),
        el("li", {}, `Updated ${formatHour(air.observedAt)}, ${date} local time`),
      ),
      plan ? el("span", { className: `risk ${RISK_CLASS[plan.risk_level] ?? ""}` }, RISK_LABELS[plan.risk_level] ?? plan.risk_level) : null,
    ),
    bestTimeCallout(air, windows),
    numbersExplainer(air.aqi.healthNote),
  );
  chip.replaceChildren(
    el("span", {}, air.place?.split(",")[0] ?? ""),
    el("span", { className: `mini-aqi ${categoryClass(air.aqi.category)}` }, `AQI ${air.aqi.value}`),
  );
  chip.hidden = false;
}

// ---------------------------------------------------------------- 48-hour ribbon

/** Hours (as "YYYY-MM-DDTHH") covered by each activity's best window. */
function bestHourKeys(windows) {
  const keys = new Set();
  for (const w of windows ?? []) {
    const best = w.best?.[0];
    if (!best) continue;
    for (let t = Date.parse(`${best.start}:00Z`); t < Date.parse(`${best.end}:00Z`); t += 3_600_000)
      keys.add(new Date(t).toISOString().slice(0, 13));
  }
  return keys;
}

/** Groups activities that share the same window: "Mon 2 PM–3 PM · airing the home, evening walk". */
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

function renderRibbon(air, windows) {
  const ribbon = $("#day-ribbon");
  const axis = $("#ribbon-axis");
  const tbody = $("#forecast-table tbody");
  ribbon.replaceChildren();
  axis.replaceChildren();
  tbody.replaceChildren();
  if (!air?.hourly?.length) return;

  const best = bestHourKeys(windows);
  const referenceDate = air.observedAt.slice(0, 10);
  const hours = air.hourly.slice(0, 48);
  const cleanest = hours.reduce((a, b) => (b.pm25 < a.pm25 ? b : a));
  ribbon.style.gridTemplateColumns = `repeat(${hours.length}, minmax(0, 1fr))`;
  ribbon.setAttribute("role", "img");
  ribbon.setAttribute(
    "aria-label",
    `Next ${hours.length} hours of air. Cleanest hour ${formatDay(cleanest.time, referenceDate)}${formatHour(cleanest.time)} at PM2.5 ${cleanest.pm25}. The full values are in the table below.`,
  );

  hours.forEach((hour, i) => {
    const isBest = best.has(hour.time.slice(0, 13));
    const when = `${formatDay(hour.time, referenceDate)}${formatHour(hour.time)}`;
    const cell = el("span", {
      className: `cell ${categoryClass(hour.category)}${isBest ? " best" : ""}`,
      title: `${when}: PM2.5 ${hour.pm25}, AQI ${hour.aqi} (${hour.category})`,
    });
    cell.style.setProperty("--i", String(i));
    ribbon.append(cell);
    tbody.append(
      el(
        "tr",
        {},
        el("td", {}, `${when}${isBest ? " (cleanest)" : ""}`),
        el("td", {}, hour.pm25),
        el("td", {}, hour.aqi),
        el("td", {}, hour.category),
      ),
    );
  });

  const step = hours.length > 24 ? 8 : 6;
  for (let i = 0; i < hours.length; i += step)
    axis.append(el("span", {}, `${formatDay(hours[i].time, referenceDate)}${formatHour(hours[i].time)}`));
  renderWindowList(windows, referenceDate);
}

// ---------------------------------------------------------------- Plan tabs

function calendarButton(windows, place) {
  const ics = buildCalendar(windows, place);
  if (!ics) return null;
  const button = el("button", { type: "button", className: "btn btn-secondary" }, "Add these times to my calendar");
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
  $("#panel-plan").replaceChildren(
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

function doseRow(label, value, cigarettes, className, max) {
  const bar = el("div", { className: `dose-bar ${className}` });
  bar.style.width = `${Math.max(4, Math.round((value / max) * 100))}%`;
  return el(
    "div",
    { className: "dose-row" },
    el("span", { className: "dose-label" }, label),
    el("div", { className: "dose-track", "aria-hidden": "true" }, bar),
    el("span", { className: "dose-value" }, `${formatNumber(value)} µg ≈ ${cigarettes} cigarettes`),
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
  panel.replaceChildren(
    el(
      "div",
      { className: "dose-hero" },
      el("span", { className: "dose-number" }, `−${dose.reductionPct}%`),
      el("h3", {}, "less smog in your lungs today with this plan"),
    ),
    el(
      "p",
      { className: "why" },
      "PM2.5 one adult in your home would breathe in over the next 24 hours — commute, outdoor time, sleep and time at home.",
    ),
    doseRow("Usual day", dose.usual.micrograms, dose.usual.cigarettes, "dose-usual", max),
    doseRow("With this plan", dose.plan.micrograms, dose.plan.cigarettes, "dose-plan", max),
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
          el(
            "thead",
            {},
            el(
              "tr",
              {},
              el("th", { scope: "col" }, "Part of the day"),
              el("th", { scope: "col" }, "Usual (µg)"),
              el("th", { scope: "col" }, "With plan (µg)"),
            ),
          ),
          el(
            "tbody",
            {},
            dose.breakdown.map((line) =>
              el("tr", {}, el("td", {}, line.label), el("td", {}, formatNumber(line.usual)), el("td", {}, formatNumber(line.plan))),
            ),
          ),
        ),
      ),
      el("p", { className: "hint" }, dose.note),
    ),
  );
}

function impactLine(tag, text) {
  return el("p", { className: "impact" }, el("span", { className: "impact-tag" }, tag), el("span", {}, ...richText(text)));
}

function renderHomeTab(plan) {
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
            impactLine("Impact", tip.impact),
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
            impactLine("Your lungs", swap.exposure_impact),
            impactLine("City air", swap.emission_impact),
            el("p", { className: "why" }, ...richText(swap.why)),
          ),
        ),
      ),
    );
  }
  $("#panel-home").replaceChildren(...(sections.length ? sections : [el("p", { className: "why" }, "No home changes needed today.")]));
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
    el(
      "p",
      { className: "why" },
      "A ready-to-send note for your society or RWA group, so neighbours can plan around the same clean hours.",
    ),
    el("blockquote", { className: "share-quote" }, plan.community_message),
    el(
      "div",
      { className: "panel-actions" },
      el(
        "a",
        {
          className: "btn btn-primary",
          href: `https://wa.me/?text=${encodeURIComponent(plan.community_message)}`,
          target: "_blank",
          rel: "noopener noreferrer",
        },
        "Share on WhatsApp",
      ),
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
    el(
      "p",
      { className: "why" },
      `Reasoning by ${modelName(result.model)}. Every number in your plan comes from these calls — live air data and cited reference tables — never from the model's memory.`,
    ),
    el("ol", { className: "steps" }, result.steps.map(stepItem)),
    windowsText.length ? el("p", { className: "hint" }, `Cleanest windows found: ${windowsText.join("; ")}.`) : null,
  );
}

/** Renders everything the agent returned. `seconds` is shown on the "How it worked" tab for plan runs. */
export function renderResult(result, seconds) {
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

export function selectTab(tab, focus = false) {
  for (const t of document.querySelectorAll('[role="tab"]')) {
    const selected = t === tab;
    t.setAttribute("aria-selected", String(selected));
    t.tabIndex = selected ? 0 : -1;
    document.getElementById(t.getAttribute("aria-controls")).hidden = !selected;
  }
  if (focus) tab.focus();
}

export function initTabs() {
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
