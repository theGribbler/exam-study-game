// Longer timed sets and readiness mocks. Pure functions over the item bank and the progress
// document, with "now" and the random source passed in; no DOM access.
//
// Each exam track's rules come from its exam.json, turned into an `exam` object by examRules
// and passed into every function that depends on them. For AWS, a readiness mock is 40
// Pressure questions from the reserved mock pool in one 96-minute sitting (2.4 minutes each,
// the real exam's pace), split by the exam's domain weights. It prefers items not used in a
// mock in the last 14 days, then the least recently used, and notes any reuse. Unanswered
// questions score as wrong. A mock passes at 80% overall with every domain at 70% or more;
// two passing mocks in a row mean "ready to book", and any other scored mock resets the
// streak. An abandoned mock is never recorded.
//
// Scored mocks live in the progress document under `mocks`, oldest first:
//
//   mocks: [{
//     taken_on: "YYYY-MM-DD",          // local day the mock was submitted
//     total: number, correct: number,  // overall score
//     domains: { "1": { total, correct }, ... },  // per exam domain present in the mock
//     passed: boolean,                 // 80% overall and every domain at 70% or more
//     items: [itemId, ...],            // every item served, for the 14-day reuse rule
//     reused: [itemId, ...],           // items that had been used in a mock within 14 days
//   }]
//
// The streak and "ready to book" are derived from this list, never stored separately.
//
// The longer timed set is up to 10 session-pool Pressure items from unlocked stages, played
// like Pressure Rounds in a session; it is not a mock and records nothing under `mocks`.

import { scoreAnswer } from "./scoring.js";
import { recordItemAnswer } from "./record.js";
import { localDate, daysBetween } from "./scheduler.js";
import { unlockedThrough } from "./stages.js";
import { servableItems } from "./composer.js";
import { isFlagged } from "./flags.js";
import { shuffle } from "./present.js";

export const LONGER_SET_SIZE = 10;
export const REUSE_WINDOW_DAYS = 14;

// The rules an exam.json sets, in the shape the engine uses: official domains with their
// weights, the stage titles, and the readiness-mock format.
export function examRules(exam) {
  return {
    name: exam.name,
    shortName: exam.short_name,
    code: exam.code,
    domains: Object.fromEntries(exam.domains.map((d) => [d.id, { name: d.name, weight: d.weight }])),
    stages: exam.stages,
    questions: exam.mock.questions,
    seconds: exam.mock.minutes * 60,
    // The exam's pace, used for every timed Pressure question: 144 seconds for AWS.
    secondsPerQuestion: Math.round((exam.mock.minutes * 60) / exam.mock.questions),
    passOverall: exam.mock.pass_overall_percent,
    passDomain: exam.mock.pass_domain_percent,
    readyStreak: exam.mock.ready_streak,
  };
}

// Questions per domain for a mock of `total` questions: the exact shares rounded down, with
// the leftover questions going to the largest remainders (lower domain first on a tie).
export function domainQuota(exam, total = exam.questions) {
  const shares = Object.entries(exam.domains).map(([d, { weight }]) => ({ d: Number(d), exact: total * weight }));
  const quota = Object.fromEntries(shares.map(({ d, exact }) => [d, Math.floor(exact)]));
  let left = total - Object.values(quota).reduce((a, b) => a + b, 0);
  const byRemainder = [...shares].sort((a, b) => (b.exact % 1) - (a.exact % 1) || a.d - b.d);
  for (const { d } of byRemainder) {
    if (left <= 0) break;
    quota[d] += 1;
    left -= 1;
  }
  return quota;
}

// True once every stage the exam lists is unlocked. The count comes from the exam, not from
// the concepts written so far, so mocks stay locked while later stages have no items.
export function mockUnlocked(concepts, items, progress, exam) {
  return unlockedThrough(concepts, servableItems(items, progress), progress) >= exam.stages.length;
}

function mockPoolByDomain(items, progress, exam) {
  const byDomain = new Map(Object.keys(exam.domains).map((d) => [Number(d), []]));
  for (const item of items) {
    if (item.round_type !== "pressure" || item.pool !== "mock" || isFlagged(item, progress)) continue;
    byDomain.get(item.domain)?.push(item);
  }
  return byDomain;
}

// Domains whose unflagged mock-pool items cannot fill their share of a mock:
// [{ domain, have, need }]. Empty when a full mock can be assembled.
export function mockPoolShortfall(items, progress, exam) {
  const quota = domainQuota(exam);
  return [...mockPoolByDomain(items, progress, exam)]
    .filter(([d, pool]) => pool.length < quota[d])
    .map(([d, pool]) => ({ domain: d, have: pool.length, need: quota[d] }));
}

// The latest local day each item was used in a scored mock.
function lastUsedDays(progress) {
  const last = new Map();
  for (const mock of progress.mocks ?? []) {
    for (const id of mock.items ?? []) {
      if (!(last.get(id) > mock.taken_on)) last.set(id, mock.taken_on);
    }
  }
  return last;
}

// Assembles a mock: { items: [the exam's question count, domains mixed], reused: [itemId, ...] },
// or null when the pool cannot fill every domain (see mockPoolShortfall). Never-used items
// come first, then the least recently used; any item used within the last 14 days is listed
// in `reused`.
export function assembleMock(items, progress, now, exam, random = Math.random) {
  if (mockPoolShortfall(items, progress, exam).length > 0) return null;
  const quota = domainQuota(exam);
  const today = localDate(now);
  const lastUsed = lastUsedDays(progress);
  const chosen = [];
  for (const [d, pool] of mockPoolByDomain(items, progress, exam)) {
    // Shuffle first so the stable sort breaks ties at random.
    const ordered = shuffle(pool, random).sort((a, b) =>
      (lastUsed.get(a.id) ?? "").localeCompare(lastUsed.get(b.id) ?? ""));
    chosen.push(...ordered.slice(0, quota[d]));
  }
  const reused = chosen
    .filter((item) => lastUsed.has(item.id) && daysBetween(lastUsed.get(item.id), today) < REUSE_WINDOW_DAYS)
    .map((item) => item.id);
  return { items: shuffle(chosen, random), reused };
}

const meets = (correct, total, percent) => correct * 100 >= percent * total;

// Scores a mock. answers[i] is the answer to items[i]; a missing or null answer is wrong.
// Returns { total, correct, domains: { d: { total, correct } }, passed, results: [boolean] }.
export function scoreMock(items, answers, exam) {
  const results = items.map((item, i) => (answers[i] == null ? false : scoreAnswer(item, answers[i])));
  const domains = {};
  items.forEach((item, i) => {
    const entry = (domains[item.domain] ??= { total: 0, correct: 0 });
    entry.total += 1;
    if (results[i]) entry.correct += 1;
  });
  const correct = results.filter(Boolean).length;
  const passed =
    items.length > 0 &&
    meets(correct, items.length, exam.passOverall) &&
    Object.values(domains).every((d) => meets(d.correct, d.total, exam.passDomain));
  return { total: items.length, correct, domains, passed, results };
}

// Whole-number percent, rounded down so a shown pass mark is always met.
export function percent(correct, total) {
  return total ? Math.floor((correct * 100) / total) : 0;
}

export function overallPasses({ total, correct }, exam) {
  return meets(correct, total, exam.passOverall);
}

export function domainPasses({ total, correct }, exam) {
  return meets(correct, total, exam.passDomain);
}

const unanswered = (item) => (item.response === "multiple" ? { choices: [] } : { choice: null });

// Records a submitted mock: every answer goes through the scheduler (a miss, including an
// unanswered question, schedules a repair for its concept), and the mock joins `mocks`.
// Returns { progress, result } where result is scoreMock's output.
export function recordMock(progress, { items, answers, reused = [] }, now, exam) {
  const result = scoreMock(items, answers, exam);
  let next = progress;
  items.forEach((item, i) => {
    next = recordItemAnswer(next, item, answers[i] ?? unanswered(item), null, now).progress;
  });
  const entry = {
    taken_on: localDate(now),
    total: result.total,
    correct: result.correct,
    domains: result.domains,
    passed: result.passed,
    items: items.map((item) => item.id),
    reused: [...reused],
  };
  return { progress: { ...next, mocks: [...(next.mocks ?? []), entry] }, result };
}

// { streak, ready, last }: passing mocks in a row ending with the latest, whether that makes
// The player ready to book, and the latest scored mock (or null).
export function readinessStatus(progress, exam) {
  const mocks = progress.mocks ?? [];
  let streak = 0;
  for (let i = mocks.length - 1; i >= 0 && mocks[i].passed; i -= 1) streak += 1;
  return { streak, ready: streak >= exam.readyStreak, last: mocks.at(-1) ?? null };
}

// Up to 10 session-pool Pressure items from unlocked stages, never flagged. Concepts already
// introduced come first (so the set does not jump ahead of the story), then items the concept
// has not served recently; ties fall at random.
export function composeLongerSet({ concepts, items, progress, random = Math.random }) {
  const servable = servableItems(items, progress);
  const unlocked = unlockedThrough(concepts, servable, progress);
  const stageOf = new Map(concepts.map((c) => [c.id, c.stage]));
  const states = progress.concepts ?? {};
  const rank = (item) => {
    const state = states[item.concept];
    return (state?.introduced ? 0 : 2) + (state?.recent?.includes(item.id) ? 1 : 0);
  };
  const candidates = servable.filter(
    (item) => item.round_type === "pressure" && item.pool === "session" && stageOf.get(item.concept) <= unlocked,
  );
  return shuffle(candidates, random)
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, LONGER_SET_SIZE);
}
