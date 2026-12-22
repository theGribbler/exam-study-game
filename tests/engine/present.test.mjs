import { test } from "node:test";
import assert from "node:assert/strict";
import { shuffleOptions } from "../../app/js/engine/present.js";

const option = (id, correct = false) => ({ id, text: `Option ${id}`, correct });
const pressure = () => ({
  id: "s1-a-pressure-01",
  round_type: "pressure",
  options: [option("a", true), option("b"), option("c"), option("d")],
});

// Deterministic stand-in for Math.random that always swaps with the first slot.
const firstSlot = () => 0;

test("options come back in a different order without changing the input item", () => {
  const item = pressure();
  const shown = shuffleOptions(item, firstSlot);
  assert.deepEqual(item.options.map((o) => o.id), ["a", "b", "c", "d"]);
  assert.notDeepEqual(shown.options.map((o) => o.id), ["a", "b", "c", "d"]);
  assert.deepEqual(shown.options.map((o) => o.id).sort(), ["a", "b", "c", "d"]);
  assert.equal(shown.id, item.id);
});

test("the correct answer is not always shown first", () => {
  let firstIsCorrect = 0;
  for (let i = 0; i < 200; i += 1) {
    if (shuffleOptions(pressure()).options[0].correct) firstIsCorrect += 1;
  }
  assert.ok(firstIsCorrect < 120, `correct option was first ${firstIsCorrect} of 200 times`);
});

test("an item without options, such as a service duel, is returned unchanged", () => {
  const duel = { id: "s1-a-duel-01", round_type: "service_duel", cards: [{ text: "x", answer: "left" }] };
  assert.equal(shuffleOptions(duel), duel);
});
