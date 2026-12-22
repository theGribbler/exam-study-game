// Feedback after a committed answer: the verdict, every option (or card) with its
// explanation, the evidence quote and doc links, and a control to flag the question.

import { h, badge } from "./dom.js";
import { REASON_TAGS } from "./rounds/distractor-strike.js";
import { quoteLink } from "../engine/source-links.js";

const CONFIDENCE_LABELS = { guess: "Guess", unsure: "Unsure", sure: "Sure" };

function chosenIds(answer) {
  if (answer.choices) return new Set(answer.choices);
  return new Set(answer.choice ? [answer.choice] : []);
}

function optionList(item, answer) {
  const chosen = chosenIds(answer);
  const struck = new Set(answer.strikes ?? []);
  return h("ul", { class: "explain" },
    item.options.map((option) => {
      const marks = [];
      if (option.correct) marks.push(badge("Correct answer", "good"));
      if (chosen.has(option.id)) marks.push(badge("Your answer", option.correct ? "good" : "bad"));
      let strikeNote = null;
      if (struck.has(option.id)) {
        const tag = answer.tags?.[option.id];
        const strikeOk = !option.correct;
        marks.push(badge(strikeOk ? "Struck: right" : "Struck: this was the answer", strikeOk ? "good" : "bad"));
        const tagOk = strikeOk && tag === option.reason_tag;
        strikeNote = h("p", { class: "strike-note" },
          `Your reason: ${REASON_TAGS[tag] ?? tag}. `,
          strikeOk
            ? tagOk ? badge("Reason right", "good") : [badge("Reason off", "bad"), ` Best reason: ${REASON_TAGS[option.reason_tag] ?? option.reason_tag}.`]
            : null,
        );
      }
      return h("li", { class: option.correct ? "correct" : "" },
        h("p", { class: "option-text" }, option.text, " ", marks),
        strikeNote,
        h("p", { class: "explanation" }, option.explanation),
        ownSource(option),
      );
    }),
  );
}

function cardList(item, answer) {
  return h("ul", { class: "explain" },
    item.cards.map((card, i) => {
      const yours = answer.sorts?.[i];
      const ok = yours === card.answer;
      return h("li", { class: ok ? "correct" : "" },
        h("p", { class: "option-text" }, card.text, " ",
          badge(item.duel[card.answer], "good"),
          ok ? null : badge(`You sorted: ${item.duel[yours] ?? "none"}`, "bad")),
        h("p", { class: "explanation" }, card.explanation),
        ownSource(card),
      );
    }),
  );
}

// Each link opens its page at its quote, in a new tab.
const link = (url, quote, text = url) =>
  h("a", { href: quoteLink(url, quote), target: "_blank", rel: "noopener noreferrer" }, text);

// A card or option that carries its own quote gets a short link to it; its quote is not shown.
function ownSource(entry) {
  if (!entry.source_url || !entry.evidence) return null;
  return h("p", { class: "own-source" }, link(entry.source_url, entry.evidence, "Source"));
}

function sources(item) {
  // The visible text of these links stays the plain URL.
  return h("div", { class: "sources" },
    h("blockquote", {}, item.evidence),
    h("p", {}, "Source: ", link(item.source_url, item.evidence)),
    (item.extra_sources ?? []).map((extra) =>
      h("div", {}, h("blockquote", {}, extra.evidence), h("p", {}, "Also: ", link(extra.url, extra.evidence)))),
  );
}

function flagControl(onFlag) {
  const box = h("div", { class: "flag" });
  const note = h("textarea", { rows: 2, placeholder: "What looks wrong or unclear? (optional)", "aria-label": "Flag note" });
  const open = () => {
    const saveButton = h("button", { type: "button" }, "Save flag");
    saveButton.addEventListener("click", async () => {
      saveButton.disabled = true;
      saveButton.textContent = "Saving...";
      await onFlag(note.value);
      box.replaceChildren(h("p", { class: "muted" }, "Flagged. This question won't be served again until it is re-checked."));
    });
    box.replaceChildren(note, h("div", { class: "actions" },
      saveButton,
      h("button", { type: "button", class: "link", onclick: closed }, "Cancel")));
    note.focus();
  };
  const closed = () => box.replaceChildren(h("button", { type: "button", class: "link", onclick: open }, "Flag this question"));
  closed();
  return box;
}

// { item, answer, confidence, correct, timedOut, onFlag(note) -> Promise }
export function renderFeedback({ item, answer, confidence, correct, timedOut, onFlag }) {
  const verdict = timedOut
    ? "Time ran out. This counts as a miss."
    : correct ? "Correct." : "Not this time.";
  return h("section", { class: `feedback ${correct ? "is-correct" : "is-wrong"}` },
    h("h2", {}, verdict),
    confidence ? h("p", { class: "muted" }, `You rated it: ${CONFIDENCE_LABELS[confidence]}.`) : null,
    correct ? null : h("p", { class: "muted" }, "This concept comes back next session as a repair, in a different question."),
    item.round_type === "service_duel" ? cardList(item, answer) : optionList(item, answer),
    sources(item),
    flagControl(onFlag),
  );
}
