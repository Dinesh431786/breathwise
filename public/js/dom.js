/**
 * Minimal DOM helpers. All text — including model output — is inserted as text nodes,
 * never parsed as HTML, which keeps the page safe from XSS.
 */

/** @param {string} selector */
export const $ = (selector) => document.querySelector(selector);

const ATTRIBUTE_PROPS = new Set(["role", "href", "target", "rel", "type", "title", "tabindex", "scope"]);

/**
 * Creates an element: el("p", { className: "why" }, "text", childNode).
 * @param {string} tag
 * @param {Record<string, unknown>} [props]
 * @param {...unknown} children
 */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "className") node.className = String(value);
    else if (key.startsWith("aria-") || key.startsWith("data-") || ATTRIBUTE_PROPS.has(key)) node.setAttribute(key, String(value));
    else node[key] = value;
  }
  for (const child of children.flat()) {
    if (child === undefined || child === null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

/**
 * Turns "**bold**" into <strong> nodes and strips markdown heading markers; everything stays text.
 * @param {unknown} text
 */
export function richText(text) {
  return String(text ?? "")
    .split(/\*\*(.+?)\*\*/g)
    .map((part, i) => (i % 2 === 1 ? el("strong", {}, part) : part.replace(/^#+\s*/gm, "")));
}
