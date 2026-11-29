/**
 * Minimal DOM helpers. All text — including model output — is inserted as text nodes,
 * never parsed as HTML, which keeps the page safe from XSS.
 */

/** @typedef {Node | string | number | false | null | undefined} Child */

/** Props written as HTML attributes; everything else is set as a DOM property. */
const ATTRIBUTE_PROPS = new Set(["role", "href", "target", "rel", "type", "title", "tabindex", "scope"]);

/** @param {string} key */
const isAttribute = (key) => key.startsWith("aria-") || key.startsWith("data-") || ATTRIBUTE_PROPS.has(key);

/**
 * The element for a selector. The page markup is static, so a missing element is a bug and fails loudly.
 * @template {Element} [T=HTMLElement]
 * @param {string} selector
 * @param {new (...args: never[]) => T} [type] expected element class, checked at runtime
 * @returns {T}
 */
export function $(selector, type) {
  const node = document.querySelector(selector);
  if (!(node instanceof (type ?? HTMLElement))) throw new Error(`Missing or unexpected element: ${selector}`);
  return /** @type {T} */ (node);
}

/**
 * Every HTML element matching a selector, inside `root` (the whole page by default).
 * @param {string} selector
 * @param {ParentNode} [root]
 * @returns {HTMLElement[]}
 */
export function $$(selector, root = document) {
  return [...root.querySelectorAll(selector)].filter((node) => node instanceof HTMLElement);
}

/**
 * Creates an element: el("p", { className: "why" }, "text", childNode).
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag
 * @param {Record<string, string | number | boolean | null | undefined>} [props]
 * @param {...(Child | Child[])} children
 * @returns {HTMLElementTagNameMap[K]}
 */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "className") node.className = String(value);
    else if (isAttribute(key)) node.setAttribute(key, String(value));
    else Object.assign(node, { [key]: value });
  }
  for (const child of children.flat()) {
    if (child === undefined || child === null || child === false) continue;
    node.append(child instanceof Node ? child : String(child));
  }
  return node;
}

/**
 * Turns "**bold**" into <strong> nodes and strips markdown heading markers; everything stays text.
 * @param {string | null | undefined} text
 * @returns {(string | HTMLElement)[]}
 */
export function richText(text) {
  return (text ?? "")
    .split(/\*\*(.+?)\*\*/g)
    .map((part, i) => (i % 2 === 1 ? el("strong", {}, part) : part.replace(/^#+\s*/gm, "")));
}
