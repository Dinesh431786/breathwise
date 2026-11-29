/** Accessible tabs following the WAI-ARIA Authoring Practices tabs pattern (roving tabindex, arrow keys). */
import { $, $$ } from "./dom.js";

/**
 * Index of the tab a key moves focus to, or null for keys the tab list ignores.
 * @param {string} key
 * @param {number} index current tab
 * @param {number} count number of tabs
 * @returns {number | null}
 */
export function nextTabIndex(key, index, count) {
  switch (key) {
    case "ArrowRight":
      return (index + 1) % count;
    case "ArrowLeft":
      return (index - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

/**
 * Selects a tab and shows its panel; the other tabs leave the tab order.
 * @param {HTMLElement} tab
 * @param {boolean} [focus]
 */
export function selectTab(tab, focus = false) {
  for (const t of $$('[role="tab"]')) {
    const selected = t === tab;
    t.setAttribute("aria-selected", String(selected));
    t.tabIndex = selected ? 0 : -1;
    const panelId = t.getAttribute("aria-controls");
    if (panelId) $(`#${panelId}`).hidden = !selected;
  }
  if (focus) tab.focus();
}

export function initTabs() {
  const tabs = $$('[role="tab"]');
  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => {
      selectTab(tab);
    });
    tab.addEventListener("keydown", (event) => {
      const next = nextTabIndex(event.key, index, tabs.length);
      const target = next === null ? undefined : tabs[next];
      if (!target) return;
      event.preventDefault();
      selectTab(target, true);
    });
  });
}
