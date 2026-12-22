// Composes one standard session: about 5 minutes of mixed items. Pure; no DOM access.
//
// Concepts are taken in this order until the time budget or the item cap is reached:
//   1. pending repairs (serving a different item from the one missed),
//   2. at most one story beat: up to two new concepts from a single beat,
//   3. due and overdue concepts, most overdue first,
//   4. ahead-of-schedule concepts, nearest their due day first.
// The beat is placed before due reviews so a backlog of reviews never splits or starves it.
// A track without a story has no beats: after due concepts, it fills whatever room is left
// with new concepts (up to the item cap) before ahead-of-schedule ones, so a fresh start
// gives a full session and reviews still come first once they are due.
//
// Each concept contributes one item at its difficulty level (or the nearest level with
// items) that is not flagged, not from the mock pool and, for a repair, not the missed
// item; items the concept served recently are used only when nothing else is left.
// Pressure Rounds are held to a quota that grows with the stage, and the final order
// avoids two adjacent items of the same round type when the mix allows it.

import { dueConcepts, pendingRepairs, localDate } from "./scheduler.js";
import { nearestLevel } from "./difficulty.js";
import { unlockedThrough, newConceptCandidates } from "./stages.js";
import { isFlagged } from "./flags.js";

export const BUDGET_SECONDS = 300;
export const MAX_ITEMS = 6;
// Expected answer time per round type, including reading the feedback.
export const EXPECTED_SECONDS = {
  architecture_gap: 40,
  distractor_strike: 40,
  service_duel: 40,
  pressure: 90,
};
const OTHER_TYPES = ["architecture_gap", "distractor_strike", "service_duel"];

// Pressure Rounds per session: 1 at stages 1-2, 2 from stage 3 onward.
export function pressureQuota(stage) {
  return stage >= 3 ? 2 : 1;
}

// Items a session may serve at all: never the mock pool, never a flagged item.
export function servableItems(items, progress) {
  return items.filter((item) => item.pool !== "mock" && !isFlagged(item, progress));
}

function beatFor(caseStudy, conceptId) {
  for (const stage of caseStudy?.stages ?? []) {
    for (const beat of stage.beats ?? []) {
      if (beat.concepts.includes(conceptId)) return beat;
    }
  }
  return null;
}

// Candidate items for one concept, grouped by round type, best first. Items at the concept's
// level come first; an unseen item one level away is borrowed before a recently seen item
// is repeated, because each level holds only a few items per concept.
function choicesFor(conceptId, state, exclude, itemsByConcept) {
  const pool = (itemsByConcept.get(conceptId) ?? []).filter((item) => item.id !== exclude);
  if (pool.length === 0) return null;
  const level = nearestLevel(state?.level ?? 1, [...new Set(pool.map((item) => item.level))]);
  const recent = state?.recent ?? [];
  // Unseen items first, then the least recently seen.
  const rank = (item) => {
    const index = recent.indexOf(item.id);
    return index === -1 ? -Infinity : -index;
  };
  const tier = (item) => {
    const unseen = !recent.includes(item.id);
    if (item.level === level) return unseen ? 0 : 2;
    return unseen ? 1 : 3;
  };
  const near = pool.filter((it) => Math.abs(it.level - level) <= 1);
  const byType = new Map();
  for (const item of near.sort((x, y) => tier(x) - tier(y) || rank(x) - rank(y))) {
    if (item.level !== level && tier(item) === 3) continue; // never repeat an off-level item
    if (!byType.has(item.round_type)) byType.set(item.round_type, item);
  }
  return byType;
}

// Fill slots in priority order aiming for `target` Pressure Rounds.
function fill(candidates, target, missedTypes) {
  const picked = [];
  let seconds = 0;
  let pressure = 0;
  const used = Object.fromEntries(OTHER_TYPES.map((t) => [t, 0]));

  const fits = (cost, pressureStillNeeded) =>
    picked.length + 1 + pressureStillNeeded <= MAX_ITEMS &&
    seconds + cost + pressureStillNeeded * EXPECTED_SECONDS.pressure <= BUDGET_SECONDS;

  for (const candidate of candidates) {
    if (picked.length === MAX_ITEMS) break;
    const needed = Math.max(0, target - pressure);
    let item = null;
    if (needed > 0 && candidate.choices.has("pressure") && fits(EXPECTED_SECONDS.pressure, needed - 1)) {
      item = candidate.choices.get("pressure");
    } else {
      const others = OTHER_TYPES.filter((t) => candidate.choices.has(t));
      if (others.length > 0) {
        // A repair prefers a different form from the item it missed; then unseen items
        // beat recently seen ones (older before newer); then balance the mix.
        const missed = missedTypes.get(candidate.concept);
        const seen = (t) => {
          const index = candidate.recent.indexOf(candidate.choices.get(t).id);
          return index === -1 ? -Infinity : -index;
        };
        others.sort((a, b) => (a === missed) - (b === missed) || seen(a) - seen(b) || used[a] - used[b]);
        const cost = EXPECTED_SECONDS[others[0]];
        // Repairs are never dropped to make room for the Pressure quota.
        const room = candidate.reason === "repair" ? fits(cost, 0) : fits(cost, needed);
        if (room) item = candidate.choices.get(others[0]);
      }
    }
    if (!item) continue;
    picked.push({ item, concept: candidate.concept, reason: candidate.reason });
    seconds += EXPECTED_SECONDS[item.round_type];
    if (item.round_type === "pressure") pressure += 1;
    else used[item.round_type] += 1;
  }
  return { picked, pressure };
}

// Can `rest` be ordered with no adjacent repeats when its first entry must differ from `last`?
function arrangeable(rest, last) {
  const counts = new Map();
  for (const entry of rest) counts.set(entry.item.round_type, (counts.get(entry.item.round_type) ?? 0) + 1);
  for (const [type, count] of counts) {
    const limit = type === last ? Math.floor(rest.length / 2) : Math.ceil(rest.length / 2);
    if (count > limit) return false;
  }
  return true;
}

// Keep the priority order where possible, but avoid adjacent round types.
function interleave(entries) {
  const remaining = [...entries];
  const ordered = [];
  while (remaining.length > 0) {
    const last = ordered.at(-1)?.item.round_type;
    let index = remaining.findIndex(
      (entry, i) =>
        entry.item.round_type !== last &&
        arrangeable(remaining.filter((_, j) => j !== i), entry.item.round_type),
    );
    if (index === -1) index = remaining.findIndex((entry) => entry.item.round_type !== last);
    if (index === -1) index = 0;
    ordered.push(remaining.splice(index, 1)[0]);
  }
  return ordered;
}

// Returns { items: [{ item, concept, reason }], beat, stage, expectedSeconds } where reason
// is "repair", "new", "due" or "ahead", and beat is { id, text, concepts } for the new
// concepts in this session (or null). Nothing in the inputs is changed.
export function composeSession({ concepts, items, caseStudy, progress, now }) {
  const servable = servableItems(items, progress);
  const stage = unlockedThrough(concepts, servable, progress);
  const stageOf = new Map(concepts.map((c) => [c.id, c.stage]));
  const itemsByConcept = new Map();
  for (const item of servable) {
    if (!(stageOf.get(item.concept) <= stage)) continue;
    if (!itemsByConcept.has(item.concept)) itemsByConcept.set(item.concept, []);
    itemsByConcept.get(item.concept).push(item);
  }
  const states = progress.concepts ?? {};
  const itemById = new Map(items.map((item) => [item.id, item]));

  const ordered = [];
  const seen = new Set();
  const add = (concept, reason, exclude = null) => {
    if (seen.has(concept)) return;
    seen.add(concept);
    const choices = choicesFor(concept, states[concept], exclude, itemsByConcept);
    if (choices && choices.size > 0) ordered.push({ concept, reason, choices, recent: states[concept]?.recent ?? [] });
  };

  const missedTypes = new Map();
  for (const { concept, exclude } of pendingRepairs(progress, concepts, stage)) {
    missedTypes.set(concept, itemById.get(exclude)?.round_type);
    add(concept, "repair", exclude);
  }

  let beat = null;
  const storyless = !caseStudy;
  const fresh = storyless ? [] : newConceptCandidates(concepts, servable, progress, stage, 2);
  if (fresh.length > 0) {
    const source = beatFor(caseStudy, fresh[0]);
    const members = source ? fresh.filter((id) => source.concepts.includes(id)) : [fresh[0]];
    for (const id of members) add(id, "new");
    beat = source ? { id: source.id, text: source.text, concepts: members } : null;
  }

  for (const { concept } of dueConcepts(progress, concepts, stage, now)) add(concept, "due");

  if (storyless) {
    for (const id of newConceptCandidates(concepts, servable, progress, stage, MAX_ITEMS)) add(id, "new");
  }

  const today = localDate(now);
  const ahead = Object.entries(states)
    .filter(([id, s]) => stageOf.get(id) <= stage && s.due > today)
    .sort(([, a], [, b]) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0));
  for (const [id] of ahead) add(id, "ahead");

  // Aim for the full Pressure quota; settle for fewer when the bank cannot supply it.
  let result = null;
  for (let target = pressureQuota(stage); target >= 0; target -= 1) {
    result = fill(ordered, target, missedTypes);
    if (result.pressure === target) break;
  }

  const picked = interleave(result.picked);
  const served = new Set(picked.filter((e) => e.reason === "new").map((e) => e.concept));
  if (beat) beat = { ...beat, concepts: beat.concepts.filter((id) => served.has(id)) };
  if (beat && beat.concepts.length === 0) beat = null;

  return {
    items: picked,
    beat,
    stage,
    expectedSeconds: picked.reduce((sum, e) => sum + EXPECTED_SECONDS[e.item.round_type], 0),
  };
}
