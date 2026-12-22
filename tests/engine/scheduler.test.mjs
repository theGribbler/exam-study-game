// Run the date tests in a zone with daylight-saving changes so 24-hour arithmetic would show.
process.env.TZ = "America/New_York";

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  INTERVAL_DAYS,
  localDate,
  addDays,
  recordAnswer,
  dueConcepts,
  pendingRepairs,
} from "../../app/js/engine/scheduler.js";

const at = (y, m, d, h = 9, min = 0) => new Date(y, m - 1, d, h, min);
const NOW = at(2027, 1, 10);

const concepts = [
  { id: "a", stage: 1 },
  { id: "b", stage: 2 },
  { id: "c", stage: 3 },
  { id: "d", stage: 4 },
];

function withConcept(id, state) {
  return { schema_version: 1, revision: 3, concepts: { [id]: state } };
}

function stateAt(box, extra = {}) {
  return { box, due: "2027-01-10", level: 1, streak: 0, introduced: "2027-01-01", repair: null, recent: [], ...extra };
}

function answer(progress, fields, now = NOW) {
  return recordAnswer(progress, { concept: "a", item: "item-1", ...fields }, now);
}

test("intervals by box are next session, then 1, 2, 4, 8, 16 and 32 days", () => {
  assert.deepEqual(INTERVAL_DAYS, [0, 1, 2, 4, 8, 16, 32]);
});

test("a correct Sure answer moves the box up one and sets the due date from today", () => {
  const next = answer(withConcept("a", stateAt(2)), { correct: true, confidence: "sure" });
  assert.equal(next.concepts.a.box, 3);
  assert.equal(next.concepts.a.due, "2027-01-14");
});

test("a correct answer with no confidence rating moves the box up one, the same as Unsure", () => {
  const unrated = answer(withConcept("a", stateAt(2)), { correct: true, confidence: null });
  const unsure = answer(withConcept("a", stateAt(2)), { correct: true, confidence: "unsure" });
  assert.equal(unrated.concepts.a.box, 3);
  assert.deepEqual(unrated.concepts.a, unsure.concepts.a);
});

test("a correct Guess keeps the box, so the concept falls due sooner than after a correct Sure", () => {
  const guess = answer(withConcept("a", stateAt(3)), { correct: true, confidence: "guess" });
  const sure = answer(withConcept("a", stateAt(3)), { correct: true, confidence: "sure" });
  assert.equal(guess.concepts.a.box, 3);
  assert.equal(guess.concepts.a.due, "2027-01-14");
  assert.equal(sure.concepts.a.due, "2027-01-18");
  assert.ok(guess.concepts.a.due < sure.concepts.a.due);
});

test("a wrong Sure answer drops the box to 0, falls due next session and marks a repair", () => {
  const next = answer(withConcept("a", stateAt(5)), { correct: false, confidence: "sure", item: "s1-a-strike-01" });
  assert.equal(next.concepts.a.box, 0);
  assert.equal(next.concepts.a.due, "2027-01-10");
  assert.deepEqual(next.concepts.a.repair, { exclude: "s1-a-strike-01" });
});

test("any wrong answer, whatever the rating, drops the box to 0 and marks a repair", () => {
  for (const confidence of ["guess", "unsure", null]) {
    const next = answer(withConcept("a", stateAt(4)), { correct: false, confidence });
    assert.equal(next.concepts.a.box, 0);
    assert.deepEqual(next.concepts.a.repair, { exclude: "item-1" });
  }
});

test("the box caps at 6 and a correct answer at box 6 keeps the 32-day interval", () => {
  const next = answer(withConcept("a", stateAt(6)), { correct: true, confidence: "sure" });
  assert.equal(next.concepts.a.box, 6);
  assert.equal(next.concepts.a.due, "2027-02-11");
});

test("after a missed item the repair names the concept and excludes that item id", () => {
  const missed = answer(withConcept("a", stateAt(2)), { correct: false, confidence: null, item: "s1-a-strike-01" });
  assert.deepEqual(pendingRepairs(missed, concepts, 3), [{ concept: "a", exclude: "s1-a-strike-01" }]);
});

test("a correct answer on the concept clears its pending repair", () => {
  const missed = answer(withConcept("a", stateAt(2)), { correct: false, item: "s1-a-strike-01" });
  const repaired = answer(missed, { correct: true, confidence: "unsure", item: "s1-a-duel-01" });
  assert.equal(repaired.concepts.a.repair, null);
  assert.deepEqual(pendingRepairs(repaired, concepts, 3), []);
});

test("the first answer on a concept introduces it today and starts it from box 0, level 1", () => {
  const next = answer({ schema_version: 1, revision: 0 }, { correct: true, confidence: "unsure" });
  assert.deepEqual(next.concepts.a, {
    box: 1,
    due: "2027-01-11",
    level: 1,
    streak: 1,
    introduced: "2027-01-10",
    repair: null,
    recent: ["item-1"],
  });
});

test("the introduced date is kept on later answers", () => {
  const next = answer(withConcept("a", stateAt(2)), { correct: true });
  assert.equal(next.concepts.a.introduced, "2027-01-01");
});

test("recent item ids are kept newest first and capped at five", () => {
  let progress = withConcept("a", stateAt(1));
  for (let i = 1; i <= 7; i++) progress = answer(progress, { correct: true, item: `i${i}` });
  assert.deepEqual(progress.concepts.a.recent, ["i7", "i6", "i5", "i4", "i3"]);
  progress = answer(progress, { correct: true, item: "i4" });
  assert.deepEqual(progress.concepts.a.recent, ["i4", "i7", "i6", "i5", "i3"]);
});

test("recording an answer leaves the input document unchanged and keeps its other fields", () => {
  const before = { ...withConcept("a", stateAt(2)), flags: [{ item: "x" }] };
  const snapshot = structuredClone(before);
  const next = answer(before, { correct: false });
  assert.deepEqual(before, snapshot);
  assert.deepEqual(next.flags, [{ item: "x" }]);
  assert.equal(next.revision, 3);
  assert.equal(next.schema_version, 1);
});

test("due concepts come most overdue first, and not-yet-due concepts are left out", () => {
  const progress = {
    concepts: {
      a: stateAt(2, { due: "2027-01-09" }),
      b: stateAt(2, { due: "2027-01-05" }),
      c: stateAt(2, { due: "2027-01-10" }),
      x: stateAt(2, { due: "2027-01-11" }),
    },
  };
  const all = [...concepts, { id: "x", stage: 1 }];
  assert.deepEqual(dueConcepts(progress, all, 3, NOW), [
    { concept: "b", due: "2027-01-05", overdue_days: 5 },
    { concept: "a", due: "2027-01-09", overdue_days: 1 },
    { concept: "c", due: "2027-01-10", overdue_days: 0 },
  ]);
});

test("with stages 1 to 3 unlocked, stage 4 concepts are never reported as due or repaired", () => {
  const progress = {
    concepts: {
      c: stateAt(0, { due: "2027-01-01", repair: { exclude: "c1" } }),
      d: stateAt(0, { due: "2027-01-01", repair: { exclude: "d1" } }),
    },
  };
  assert.deepEqual(dueConcepts(progress, concepts, 3, NOW).map((d) => d.concept), ["c"]);
  assert.deepEqual(pendingRepairs(progress, concepts, 3), [{ concept: "c", exclude: "c1" }]);
});

test("concepts missing from the concept map are not reported", () => {
  const progress = { concepts: { gone: stateAt(0, { due: "2027-01-01", repair: { exclude: "g1" } }) } };
  assert.deepEqual(dueConcepts(progress, concepts, 5, NOW), []);
  assert.deepEqual(pendingRepairs(progress, concepts, 5), []);
});

test("a document with no concept state reports nothing due", () => {
  assert.deepEqual(dueConcepts({ schema_version: 1, revision: 0 }, concepts, 5, NOW), []);
  assert.deepEqual(pendingRepairs({ schema_version: 1, revision: 0 }, concepts, 5), []);
});

test("local date uses the calendar day where the player is, even late at night", () => {
  assert.equal(localDate(at(2027, 1, 31, 23, 59)), "2027-01-31");
  assert.equal(localDate(at(2027, 2, 1, 0, 1)), "2027-02-01");
});

test("due-date math crosses month and year ends on the right day", () => {
  assert.equal(addDays("2027-01-30", 4), "2027-02-03");
  assert.equal(addDays("2027-02-27", 2), "2027-03-01");
  assert.equal(addDays("2028-02-28", 1), "2028-02-29");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2027-01-10", 32), "2027-02-11");
});

test("due-date math across the spring daylight-saving change gives the right day", () => {
  // Clocks go forward on 2027-03-14 in New York; confirm the zone really changes offset.
  assert.notEqual(at(2027, 3, 13).getTimezoneOffset(), at(2027, 3, 15).getTimezoneOffset());
  const lateNight = at(2027, 3, 12, 23, 30);
  const next = answer(withConcept("a", stateAt(2)), { correct: true, confidence: "sure" }, lateNight);
  assert.equal(next.concepts.a.due, "2027-03-16");
  assert.equal(addDays("2027-03-13", 1), "2027-03-14");
  assert.equal(addDays("2027-03-14", 1), "2027-03-15");
});

test("due-date math across the autumn daylight-saving change gives the right day", () => {
  // Clocks go back on 2027-11-07 in New York.
  assert.notEqual(at(2027, 11, 6).getTimezoneOffset(), at(2027, 11, 8).getTimezoneOffset());
  const justAfterMidnight = at(2027, 11, 5, 0, 30);
  const next = answer(withConcept("a", stateAt(2)), { correct: true, confidence: "sure" }, justAfterMidnight);
  assert.equal(next.concepts.a.due, "2027-11-09");
  assert.equal(addDays("2027-11-06", 1), "2027-11-07");
  assert.equal(addDays("2027-11-07", 1), "2027-11-08");
});

test("a concept falls due on the morning of its due day, not 24 hours after the answer time", () => {
  const evening = at(2027, 1, 10, 22, 0);
  const next = answer(withConcept("a", stateAt(0)), { correct: true, confidence: "sure" }, evening);
  assert.equal(next.concepts.a.due, "2027-01-11");
  assert.deepEqual(dueConcepts(next, concepts, 1, at(2027, 1, 11, 7, 0)).map((d) => d.concept), ["a"]);
  assert.deepEqual(dueConcepts(next, concepts, 1, at(2027, 1, 10, 23, 59)), []);
});
