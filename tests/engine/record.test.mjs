import { test } from "node:test";
import assert from "node:assert/strict";
import { recordItemAnswer, recordCompletedSession } from "../../app/js/engine/record.js";

const NOW = new Date(2027, 0, 10, 9, 0);
const empty = () => ({ schema_version: 1, revision: 0 });

const duel = {
  id: "s1-x-duel-01",
  concept: "x",
  round_type: "service_duel",
  cards: [{ answer: "left" }, { answer: "right" }],
};

test("a correct answer is scored and recorded against the item's concept", () => {
  const { correct, progress } = recordItemAnswer(empty(), duel, { sorts: ["left", "right"] }, null, NOW);
  assert.equal(correct, true);
  assert.equal(progress.concepts.x.introduced, "2027-01-10");
  assert.deepEqual(progress.concepts.x.recent, ["s1-x-duel-01"]);
  assert.equal(progress.concepts.x.repair, null);
});

test("a wrong answer schedules a repair that excludes the missed item", () => {
  const { correct, progress } = recordItemAnswer(empty(), duel, { sorts: ["left", "left"] }, null, NOW);
  assert.equal(correct, false);
  assert.deepEqual(progress.concepts.x.repair, { exclude: "s1-x-duel-01" });
});

const pressure = (response) => ({
  id: `s1-x-pressure-${response}`,
  concept: "x",
  round_type: "pressure",
  response,
  options: [
    { id: "a", correct: true },
    { id: "b", correct: response === "multiple" },
    { id: "c", correct: false },
    { id: "d", correct: false },
    { id: "e", correct: false },
  ],
});

test("a Pressure Round that times out is recorded as incorrect with no confidence and schedules a repair", () => {
  for (const [item, unanswered] of [
    [pressure("single"), { choice: null }],
    [pressure("multiple"), { choices: [] }],
  ]) {
    const { correct, progress } = recordItemAnswer(empty(), item, unanswered, null, NOW);
    assert.equal(correct, false);
    assert.equal(progress.concepts.x.box, 0);
    assert.deepEqual(progress.concepts.x.repair, { exclude: item.id });
  }
});

test("a Distractor Strike that strikes the correct option is a miss for the concept, even with the right final choice", () => {
  const strike = {
    id: "s1-x-strike-01",
    concept: "x",
    round_type: "distractor_strike",
    options: [{ id: "a", correct: true }, { id: "b", correct: false }, { id: "c", correct: false }, { id: "d", correct: false }],
  };
  const answer = { strikes: ["a", "b"], tags: { a: "wrong-service", b: "insecure" }, choice: "a" };
  const { correct, progress } = recordItemAnswer(empty(), strike, answer, null, NOW);
  assert.equal(correct, false);
  assert.deepEqual(progress.concepts.x.repair, { exclude: "s1-x-strike-01" });
});

test("finishing a session records it as completed with its counts", () => {
  const first = recordCompletedSession(empty(), { items: 5, correct: 3 }, NOW);
  const second = recordCompletedSession(first, { items: 6, correct: 6 }, NOW);
  assert.deepEqual(second.sessions, [
    { completed_on: "2027-01-10", items: 5, correct: 3 },
    { completed_on: "2027-01-10", items: 6, correct: 6 },
  ]);
  assert.equal(first.sessions.length, 1);
});
