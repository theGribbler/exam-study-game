import { test } from "node:test";
import assert from "node:assert/strict";
import { unlockedThrough, newConceptCandidates } from "../../app/js/engine/stages.js";

const concepts = [
  { id: "a1", stage: 1 },
  { id: "a2", stage: 1 },
  { id: "a3", stage: 1 },
  { id: "b1", stage: 2 },
  { id: "b2", stage: 2 },
  { id: "c1", stage: 3 },
  { id: "d1", stage: 4 },
  { id: "e1", stage: 5 },
];

const itemsFor = (...ids) => ids.map((concept, i) => ({ id: `item-${i}-${concept}`, concept }));

function introduced(...ids) {
  const state = {};
  for (const id of ids) state[id] = { box: 1, due: "2027-01-01", level: 1, streak: 0, introduced: "2027-01-01", repair: null, recent: [] };
  return { schema_version: 1, revision: 1, concepts: state };
}

test("stage 1 is unlocked from the start", () => {
  assert.equal(unlockedThrough(concepts, itemsFor("a1", "b1"), { schema_version: 1, revision: 0 }), 1);
  assert.equal(unlockedThrough(concepts, [], { schema_version: 1, revision: 0 }), 1);
});

test("a stage is not finished while a concept with items is still un-introduced", () => {
  assert.equal(unlockedThrough(concepts, itemsFor("a1", "a2", "b1"), introduced("a1")), 1);
});

test("introducing every concept with items unlocks the next stage; concepts with zero items do not block it", () => {
  const items = itemsFor("a1", "a2", "b1", "c1");
  assert.equal(unlockedThrough(concepts, items, introduced("a1", "a2")), 2);
});

test("finishing stages in turn unlocks each next stage", () => {
  const items = itemsFor("a1", "b1", "b2", "c1", "d1");
  assert.equal(unlockedThrough(concepts, items, introduced("a1", "b1", "b2")), 3);
  assert.equal(unlockedThrough(concepts, items, introduced("a1", "b1", "b2", "c1")), 4);
});

test("with stages 3 to 5 empty, finishing stage 2 does not unlock stage 3", () => {
  const items = itemsFor("a1", "b1", "b2");
  assert.equal(unlockedThrough(concepts, items, introduced("a1", "b1", "b2")), 2);
});

test("a stage with no items at all is never finished, so later stages wait behind it", () => {
  const items = itemsFor("a1", "c1");
  assert.equal(unlockedThrough(concepts, items, introduced("a1")), 1);
});

test("the last stage never unlocks a stage beyond the concept map", () => {
  const items = itemsFor("a1", "b1", "b2", "c1", "d1", "e1");
  assert.equal(unlockedThrough(concepts, items, introduced("a1", "a2", "a3", "b1", "b2", "c1", "d1", "e1")), 5);
});

test("items added later to an earlier stage do not lock a stage the player has already started", () => {
  const items = itemsFor("a1", "a2", "b1");
  assert.equal(unlockedThrough(concepts, items, introduced("a1", "b1")), 2);
});

test("a new beat offers un-introduced concepts with items from the lowest unlocked stage that has any", () => {
  const items = itemsFor("a1", "a2", "a3", "b1");
  assert.deepEqual(newConceptCandidates(concepts, items, introduced("a1"), 2), ["a2", "a3"]);
});

test("after items are added to an already-unlocked earlier stage, the next beat introduces them", () => {
  const items = itemsFor("a1", "b1", "b2", "a3");
  const progress = introduced("a1", "b1");
  assert.equal(unlockedThrough(concepts, items, progress), 2);
  assert.deepEqual(newConceptCandidates(concepts, items, progress, 2), ["a3"]);
});

test("a new beat moves on to the next unlocked stage once the lower one is fully introduced", () => {
  const items = itemsFor("a1", "b1", "b2", "c1");
  assert.deepEqual(newConceptCandidates(concepts, items, introduced("a1"), 2), ["b1", "b2"]);
});

test("a new beat never offers concepts from a locked stage, and offers nothing when all are introduced", () => {
  const items = itemsFor("a1", "b1", "c1");
  assert.deepEqual(newConceptCandidates(concepts, items, introduced("a1", "b1"), 2), []);
});

test("a new beat offers concepts in concept-map order", () => {
  const items = itemsFor("a3", "a1", "a2");
  assert.deepEqual(newConceptCandidates(concepts, items, { schema_version: 1, revision: 0 }, 1, 3), ["a1", "a2", "a3"]);
});
