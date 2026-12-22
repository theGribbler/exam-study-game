// Concept-level spaced repetition. Pure functions over the progress document; "now" is
// always passed in as a Date and read in local time. No DOM access.
//
// The engine's part of the progress document is `concepts`, keyed by concept id. A concept
// is absent until the player first answers one of its items. Each entry:
//
//   {
//     box: 0-6,               // spaced-repetition box; interval is INTERVAL_DAYS[box]
//     due: "YYYY-MM-DD",      // local calendar day it falls due (box 0: the day answered,
//                             //   so it is due again next session)
//     level: 1-3,             // difficulty level (see difficulty.js)
//     streak: number,         // consecutive Unsure/Sure correct answers at this level
//     introduced: "YYYY-MM-DD", // local day of the first answer on this concept
//     repair: { exclude: itemId } | null, // pending repair after a miss; serve a
//                             //   different item than `exclude`
//     recent: [itemId, ...],  // last-seen item ids, newest first, at most RECENT_LIMIT
//   }
//
// Dates are calendar days, never 24-hour multiples, so month ends and daylight-saving
// changes cannot shift a due day.

import { applyLevel } from "./difficulty.js";

export const INTERVAL_DAYS = [0, 1, 2, 4, 8, 16, 32];
export const MAX_BOX = INTERVAL_DAYS.length - 1;
export const RECENT_LIMIT = 5;

const pad = (n) => String(n).padStart(2, "0");

function formatDate(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function parseDate(day) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d, 12);
}

// The local calendar day of a moment, as "YYYY-MM-DD".
export function localDate(now) {
  return formatDate(now);
}

// The calendar day `days` after `day` ("YYYY-MM-DD").
export function addDays(day, days) {
  const date = parseDate(day);
  date.setDate(date.getDate() + days);
  return formatDate(date);
}

// Whole calendar days from `from` to `to` (both "YYYY-MM-DD").
export function daysBetween(from, to) {
  const [a, b] = [from, to].map((day) => {
    const [y, m, d] = day.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  });
  return Math.round((b - a) / 86400000);
}

function freshState() {
  return { box: 0, due: null, level: 1, streak: 0, introduced: null, repair: null, recent: [] };
}

// Record one answer and return a new progress document; the input is not changed.
// answer: { concept, item, correct, confidence } where confidence is "guess", "unsure",
// "sure", or null/undefined for rounds without a rating (treated as "unsure").
//
// Correct: box up one (capped at 6); a correct Guess keeps the box; a pending repair clears.
// Wrong (any rating, including Sure): box 0 and a repair that excludes this item.
export function recordAnswer(progress, { concept, item, correct, confidence }, now) {
  const today = localDate(now);
  const prev = progress.concepts?.[concept] ?? freshState();

  let box;
  if (!correct) box = 0;
  else if (confidence === "guess") box = prev.box;
  else box = Math.min(MAX_BOX, prev.box + 1);

  const { level, streak } = applyLevel(prev, correct, confidence);
  const recent = [item, ...prev.recent.filter((id) => id !== item)].slice(0, RECENT_LIMIT);

  const next = {
    box,
    due: addDays(today, INTERVAL_DAYS[box]),
    level,
    streak,
    introduced: prev.introduced ?? today,
    repair: correct ? null : { exclude: item },
    recent,
  };
  return { ...progress, concepts: { ...progress.concepts, [concept]: next } };
}

function unlockedEntries(progress, concepts, unlockedThrough) {
  const stageOf = new Map(concepts.map((c) => [c.id, c.stage]));
  return Object.entries(progress.concepts ?? {}).filter(([id]) => {
    const stage = stageOf.get(id);
    return stage !== undefined && stage <= unlockedThrough;
  });
}

// Concepts due today or earlier in stages 1..unlockedThrough, most overdue first.
// Returns [{ concept, due, overdue_days }].
export function dueConcepts(progress, concepts, unlockedThrough, now) {
  const today = localDate(now);
  return unlockedEntries(progress, concepts, unlockedThrough)
    .filter(([, state]) => state.due <= today)
    .map(([id, state]) => ({ concept: id, due: state.due, overdue_days: daysBetween(state.due, today) }))
    .sort((a, b) => b.overdue_days - a.overdue_days);
}

// Pending repairs in stages 1..unlockedThrough. Returns [{ concept, exclude }].
export function pendingRepairs(progress, concepts, unlockedThrough) {
  return unlockedEntries(progress, concepts, unlockedThrough)
    .filter(([, state]) => state.repair)
    .map(([id, state]) => ({ concept: id, exclude: state.repair.exclude }));
}
