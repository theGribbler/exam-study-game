// Architecture Gap: a scenario and a left-to-right architecture with one blank; the player picks
// the component that fills it. Keys: 1-9 pick an option, Enter submits.

import { h, digitIndex } from "../dom.js";

function diagram(item) {
  const parts = [];
  item.nodes.forEach((label, i) => {
    if (i > 0) parts.push(h("span", { class: "arrow", "aria-hidden": "true" }, "→"));
    const isGap = i === item.gap_index;
    parts.push(h("div", { class: isGap ? "node gap" : "node" }, isGap ? "?" : label));
  });
  return h("div", { class: "diagram", role: "img", "aria-label": `Architecture: ${item.nodes.join(", then ")}` }, parts);
}

export function render(item, { commit }) {
  let chosen = null;
  const submit = h("button", { type: "button", class: "primary", disabled: true }, "Submit answer");
  const buttons = item.options.map((option, i) =>
    h("button", { type: "button", class: "option", "aria-pressed": "false", onclick: () => choose(i) },
      h("span", { class: "key" }, String(i + 1)), h("span", {}, option.text)),
  );

  function choose(i) {
    chosen = item.options[i].id;
    buttons.forEach((b, j) => b.setAttribute("aria-pressed", String(i === j)));
    submit.disabled = false;
  }
  const send = () => chosen && commit({ choice: chosen });
  submit.addEventListener("click", send);

  const element = h("div", { class: "round" },
    h("p", { class: "stem" }, item.stem),
    diagram(item),
    h("fieldset", {},
      h("legend", {}, "Which component fills the gap?"),
      h("div", { class: "options" }, buttons),
      h("div", { class: "actions" }, submit),
    ),
  );

  return {
    element,
    onKey(event) {
      const i = digitIndex(event);
      if (i >= 0 && i < buttons.length) choose(i);
      else if (event.key === "Enter") {
        event.preventDefault();
        send();
      }
    },
  };
}
