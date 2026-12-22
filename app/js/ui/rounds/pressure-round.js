// Pressure Round: an exam-format question at the exam's pace (2.4 minutes for AWS) with a
// confidence rating. Choosing Guess, Unsure or Sure commits the answer. Multiple-response items ask
// for exactly N options. When time runs out the question is committed unanswered.
// Keys: 1-9 pick or un-pick options; G, U, S rate and submit.

import { h, digitIndex } from "../dom.js";

const CONFIDENCE = [
  ["guess", "Guess", "g"],
  ["unsure", "Unsure", "u"],
  ["sure", "Sure", "s"],
];

function formatTime(seconds) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function render(item, { commit, seconds }) {
  const multiple = item.response === "multiple";
  const needed = multiple ? item.options.filter((o) => o.correct).length : 1;
  const chosen = new Set();
  let remaining = seconds;

  const clock = h("span", { class: "clock", role: "timer" }, formatTime(remaining));
  const buttons = item.options.map((option, i) =>
    h("button", { type: "button", class: "option", "aria-pressed": "false", onclick: () => toggle(i) },
      h("span", { class: "key" }, String(i + 1)), h("span", {}, option.text)),
  );
  const rate = CONFIDENCE.map(([value, label, key]) =>
    h("button", { type: "button", class: "confidence", disabled: true, onclick: () => send(value) },
      label, h("span", { class: "key" }, key.toUpperCase())),
  );

  function toggle(i) {
    const id = item.options[i].id;
    if (!multiple) chosen.clear();
    if (chosen.has(id)) chosen.delete(id);
    else if (chosen.size < needed) chosen.add(id);
    buttons.forEach((b, j) => b.setAttribute("aria-pressed", String(chosen.has(item.options[j].id))));
    rate.forEach((b) => (b.disabled = chosen.size !== needed));
  }

  const answer = () => (multiple ? { choices: [...chosen] } : { choice: [...chosen][0] ?? null });

  function send(confidence) {
    if (chosen.size !== needed) return;
    commit(answer(), confidence);
  }

  const timer = setInterval(() => {
    remaining -= 1;
    clock.textContent = formatTime(Math.max(0, remaining));
    clock.classList.toggle("low", remaining <= 30);
    if (remaining <= 0) {
      clearInterval(timer);
      commit(multiple ? { choices: [] } : { choice: null }, null, { timedOut: true });
    }
  }, 1000);

  const element = h("div", { class: "round" },
    h("div", { class: "clock-row" }, h("span", { class: "muted" }, "Time left"), clock),
    h("p", { class: "stem" }, item.stem),
    h("fieldset", {},
      h("legend", {}, multiple ? `Select ${needed}` : "Select one"),
      h("div", { class: "options" }, buttons),
      h("p", { class: "muted" }, "How sure are you? Your rating submits the answer."),
      h("div", { class: "actions" }, rate),
    ),
  );

  return {
    element,
    cleanup: () => clearInterval(timer),
    onKey(event) {
      const i = digitIndex(event);
      if (i >= 0 && i < buttons.length) return toggle(i);
      const match = CONFIDENCE.find(([, , key]) => key === event.key.toLowerCase());
      if (match) send(match[0]);
    },
  };
}
