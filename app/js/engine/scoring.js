// Grades one answer to one item as correct (true) or incorrect (false). Pure; no DOM access.
//
// Answer shapes by round type:
//   architecture_gap, pressure (response "single"): { choice: optionId }
//   pressure (response "multiple"):                 { choices: [optionId, ...] }
//   distractor_strike:                              { strikes: [optionId, optionId], choice: optionId }
//   service_duel:                                   { sorts: ["left" | "right", ...] } in card order
// A missing choice (for example when a timer runs out) scores as incorrect.

function correctIds(item) {
  return new Set(item.options.filter((o) => o.correct).map((o) => o.id));
}

function scoreSingle(item, { choice }) {
  return choice != null && correctIds(item).has(choice);
}

// Correct only when every correct option is chosen and no wrong one is.
function scoreMultiple(item, { choices = [] }) {
  const wanted = correctIds(item);
  const chosen = new Set(choices);
  return chosen.size === wanted.size && [...chosen].every((id) => wanted.has(id));
}

// Correct only when the final answer is right and neither strike hit the correct option.
function scoreStrike(item, { strikes = [], choice }) {
  const wanted = correctIds(item);
  return scoreSingle(item, { choice }) && !strikes.some((id) => wanted.has(id));
}

// Correct only when every card is sorted to its side.
function scoreDuel(item, { sorts = [] }) {
  return sorts.length === item.cards.length && item.cards.every((card, i) => sorts[i] === card.answer);
}

export function scoreAnswer(item, answer) {
  switch (item.round_type) {
    case "architecture_gap":
      return scoreSingle(item, answer);
    case "pressure":
      return item.response === "multiple" ? scoreMultiple(item, answer) : scoreSingle(item, answer);
    case "distractor_strike":
      return scoreStrike(item, answer);
    case "service_duel":
      return scoreDuel(item, answer);
    default:
      throw new Error(`Unknown round type: ${item.round_type}`);
  }
}
