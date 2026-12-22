// Small DOM helpers shared by the screens and round renderers.

// h("p", { class: "x", onclick: fn }, "text", childNode, [more]) builds an element.
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith("on") && typeof value === "function") el.addEventListener(key.slice(2), value);
    else if (key === "class") el.className = value;
    else if (key in el && typeof value !== "string") el[key] = value;
    else el.setAttribute(key, value === true ? "" : value);
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

const app = () => document.getElementById("app");

export function badge(text, kind) {
  return h("span", { class: `badge ${kind}` }, text);
}

// Replace the whole screen. Clears the previous screen's keyboard handler.
export function setScreen(...children) {
  setKeys(null);
  app().replaceChildren(...children);
  window.scrollTo(0, 0);
}

// One keyboard handler at a time, for the screen on show. Keys typed into a text field or a
// dropdown are left alone, and Enter on a focused button activates that button.
let keyHandler = null;
export function setKeys(handler) {
  keyHandler = handler;
}
document.addEventListener("keydown", (event) => {
  if (!keyHandler || event.metaKey || event.ctrlKey || event.altKey) return;
  const tag = event.target?.tagName;
  if (tag === "TEXTAREA" || tag === "INPUT" || tag === "SELECT") return;
  if (tag === "BUTTON" && event.key === "Enter" && !event.target.matches(":disabled")) return;
  keyHandler(event);
});

// The digit pressed (1-9) as a zero-based index, or -1.
export function digitIndex(event) {
  return /^[1-9]$/.test(event.key) ? Number(event.key) - 1 : -1;
}

// The red banner at the top of the page. An optional action adds one button.
export function showBanner(message, action) {
  const banner = document.getElementById("banner");
  banner.replaceChildren(h("span", {}, message));
  if (action) banner.append(h("button", { type: "button", onclick: action.run }, action.label));
  banner.hidden = false;
}

export function hideBanner() {
  document.getElementById("banner").hidden = true;
}
