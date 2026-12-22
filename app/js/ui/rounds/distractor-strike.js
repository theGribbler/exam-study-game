// Distractor Strike: the player strikes two wrong options, tags each with a reason, then answers
// from what is left. Keys: 1-9 strike or un-strike an option until two strikes are tagged,
// then pick the answer; Enter submits.

import { h, digitIndex } from "../dom.js";

export const REASON_TAGS = {
  "wrong-service": "Wrong service: it does a different job",
  "misses-constraint": "Misses a requirement in the question",
  "extra-overhead": "Works, but with extra code or operations",
  "wrong-scope": "Wrong layer or wrong resource",
  insecure: "Weakens security, privacy or compliance",
};

const STRIKES_NEEDED = 2;

export function render(item, { commit }) {
  const tags = new Map(); // struck option id -> tag ("" until chosen)
  let choice = null;
  let element = null;

  const status = h("p", { class: "muted", "aria-live": "polite" });
  const submit = h("button", { type: "button", class: "primary", disabled: true }, "Submit answer");
  const rows = item.options.map((option, i) => {
    const strikeButton = h("button", { type: "button", class: "strike", onclick: () => toggleStrike(i) }, "Strike");
    const select = h("select", { "aria-label": `Reason for striking option ${i + 1}`, onchange: (e) => setTag(i, e.target.value) },
      h("option", { value: "" }, "Why is it wrong?"),
      Object.entries(REASON_TAGS).map(([value, label]) => h("option", { value }, label)),
    );
    const pick = h("button", { type: "button", class: "option", "aria-pressed": "false", onclick: () => pickAnswer(i) },
      h("span", { class: "key" }, String(i + 1)), h("span", {}, option.text));
    const reason = h("div", { class: "reason", hidden: true }, select);
    const row = h("div", { class: "strike-row" }, pick, strikeButton, reason);
    return { row, pick, strikeButton, select, reason };
  });

  const strikesDone = () =>
    tags.size === STRIKES_NEEDED && [...tags.values()].every((tag) => tag !== "");

  function update() {
    rows.forEach((r, i) => {
      const id = item.options[i].id;
      const struck = tags.has(id);
      r.row.classList.toggle("struck", struck);
      r.reason.hidden = !struck;
      r.strikeButton.textContent = struck ? "Undo strike" : "Strike";
      r.strikeButton.disabled = !struck && tags.size >= STRIKES_NEEDED;
      r.pick.disabled = struck || !strikesDone();
      r.pick.setAttribute("aria-pressed", String(choice === id));
    });
    if (choice && (tags.has(choice) || !strikesDone())) choice = null;
    submit.disabled = !(strikesDone() && choice);
    submit.textContent = submit.disabled ? (strikesDone() ? "Pick an answer first" : "Strike two first") : "Submit answer";
    status.textContent = strikesDone()
      ? choice
        ? "Answer picked. Submit it, or click a different option."
        : "Now click the answer you think is right (or press its number), then submit."
      : `Strike ${STRIKES_NEEDED} wrong options and tag why (${tags.size} of ${STRIKES_NEEDED} struck).`;
    element?.classList.toggle("picking", strikesDone() && !choice);
  }

  function toggleStrike(i) {
    const id = item.options[i].id;
    if (tags.has(id)) tags.delete(id);
    else if (tags.size < STRIKES_NEEDED) {
      tags.set(id, "");
      queueMicrotask(() => rows[i].select.focus());
    }
    rows[i].select.value = tags.get(id) ?? "";
    update();
  }

  function setTag(i, value) {
    tags.set(item.options[i].id, value);
    update();
  }

  function pickAnswer(i) {
    const id = item.options[i].id;
    if (!strikesDone() || tags.has(id)) return;
    choice = id;
    update();
  }

  const send = () => {
    if (submit.disabled) return;
    commit({ strikes: [...tags.keys()], tags: Object.fromEntries(tags), choice });
  };
  submit.addEventListener("click", send);

  element = h("div", { class: "round" },
    h("p", { class: "stem" }, item.stem),
    h("fieldset", {},
      h("legend", {}, "Strike two, then answer"),
      status,
      h("div", { class: "options" }, rows.map((r) => r.row)),
      h("div", { class: "actions" }, submit),
    ),
  );
  update();

  return {
    element,
    onKey(event) {
      const i = digitIndex(event);
      if (i >= 0 && i < rows.length) {
        const id = item.options[i].id;
        if (strikesDone() && !tags.has(id)) pickAnswer(i);
        else toggleStrike(i);
      } else if (event.key === "Enter") {
        event.preventDefault();
        send();
      }
    },
  };
}
