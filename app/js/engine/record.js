// Turns what happened in a session into progress-document updates. Pure; no DOM access.

import { scoreAnswer } from "./scoring.js";
import { recordAnswer, localDate } from "./scheduler.js";

// Scores one committed answer and records it on the item's concept.
// confidence is "guess", "unsure", "sure", or null for rounds without a rating and for
// a Pressure Round whose timer ran out. Returns { correct, progress }.
export function recordItemAnswer(progress, item, answer, confidence, now) {
  const correct = scoreAnswer(item, answer);
  const next = recordAnswer(progress, { concept: item.concept, item: item.id, correct, confidence: confidence ?? null }, now);
  return { correct, progress: next };
}

// Appends a finished standard session to `sessions` as
// { completed_on: "YYYY-MM-DD", items, correct }.
export function recordCompletedSession(progress, { items, correct }, now) {
  const entry = { completed_on: localDate(now), items, correct };
  return { ...progress, sessions: [...(progress.sessions ?? []), entry] };
}
