import { test } from "node:test";
import assert from "node:assert/strict";
import { applyLevel, nearestLevel } from "../../app/js/engine/difficulty.js";

const start = (level, streak = 0) => ({ level, streak });

test("two consecutive correct Unsure or Sure answers at level 2 raise the level to 3", () => {
  const once = applyLevel(start(2), true, "unsure");
  assert.deepEqual(once, { level: 2, streak: 1 });
  assert.deepEqual(applyLevel(once, true, "sure"), { level: 3, streak: 0 });
});

test("an unrated correct answer counts as Unsure toward a level-up", () => {
  assert.deepEqual(applyLevel(applyLevel(start(1), true, null), true, undefined), { level: 2, streak: 0 });
});

test("a single correct answer does not raise the level", () => {
  assert.deepEqual(applyLevel(start(1), true, "sure"), { level: 1, streak: 1 });
});

test("a correct answer rated Guess does not count toward a level-up and breaks the run", () => {
  assert.deepEqual(applyLevel(start(1, 1), true, "guess"), { level: 1, streak: 0 });
  const afterGuess = applyLevel(applyLevel(start(1), true, "guess"), true, "sure");
  assert.deepEqual(afterGuess, { level: 1, streak: 1 });
});

test("a miss lowers the level one step and clears the run", () => {
  assert.deepEqual(applyLevel(start(3, 1), false, "sure"), { level: 2, streak: 0 });
  assert.deepEqual(applyLevel(start(2, 1), false, null), { level: 1, streak: 0 });
});

test("a miss at level 1 stays at level 1", () => {
  assert.deepEqual(applyLevel(start(1), false, "unsure"), { level: 1, streak: 0 });
});

test("level 3 is the top: two more correct answers keep it at 3", () => {
  assert.deepEqual(applyLevel(applyLevel(start(3), true, "sure"), true, "sure"), { level: 3, streak: 0 });
});

test("item selection prefers the concept's level and falls back to the nearest level with items", () => {
  assert.equal(nearestLevel(2, [1, 2, 3]), 2);
  assert.equal(nearestLevel(3, [1, 2]), 2);
  assert.equal(nearestLevel(1, [3]), 3);
  assert.equal(nearestLevel(2, [1, 3]), 1, "ties go to the easier level");
  assert.equal(nearestLevel(2, []), null);
});
