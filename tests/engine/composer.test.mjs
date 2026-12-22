import { test } from "node:test";
import assert from "node:assert/strict";
import {
  composeSession,
  BUDGET_SECONDS,
  MAX_ITEMS,
  EXPECTED_SECONDS,
  pressureQuota,
} from "../../app/js/engine/composer.js";

const NOW = new Date(2027, 0, 10, 9, 0);
const TODAY = "2027-01-10";

// Five stages, four concepts each: a1..a4 in stage 1, b1..b4 in stage 2, and so on.
const LETTERS = ["a", "b", "c", "d", "e"];
const concepts = LETTERS.flatMap((letter, s) =>
  [1, 2, 3, 4].map((n) => ({ id: `${letter}${n}`, stage: s + 1 })),
);

const caseStudy = {
  company: { name: "Test Co" },
  stages: LETTERS.map((letter, s) => ({
    stage: s + 1,
    title: `Stage ${s + 1}`,
    beats: [
      { id: `${letter}-b1`, concepts: [`${letter}1`, `${letter}2`], text: `Beat one of ${letter}` },
      { id: `${letter}-b2`, concepts: [`${letter}3`, `${letter}4`], text: `Beat two of ${letter}` },
    ],
  })),
};

const ROUND_TYPES = ["architecture_gap", "distractor_strike", "service_duel", "pressure"];

function item(concept, roundType, extra = {}) {
  const level = extra.level ?? 1;
  const n = extra.n ?? 1;
  return {
    id: `${concept}-${roundType}-l${level}-${n}`,
    concept,
    round_type: roundType,
    level,
    verified_on: "2027-01-01",
    ...(roundType === "pressure" ? { pool: "session" } : {}),
    ...extra,
  };
}

// Every concept gets one item of each round type at level 1.
const fullBank = concepts.flatMap((c) => ROUND_TYPES.map((rt) => item(c.id, rt)));

function state(overrides = {}) {
  return { box: 2, due: "2027-01-20", level: 1, streak: 0, introduced: "2027-01-01", repair: null, recent: [], ...overrides };
}

function progressWith(conceptStates, extra = {}) {
  return { schema_version: 1, revision: 3, concepts: conceptStates, ...extra };
}

function introduceAll(ids, overrides = {}) {
  return Object.fromEntries(ids.map((id) => [id, state(overrides)]));
}

function expectedTime(session) {
  return session.items.reduce((sum, entry) => sum + EXPECTED_SECONDS[entry.item.round_type], 0);
}

function noAdjacentRepeats(session) {
  return session.items.every((entry, i) => i === 0 || entry.item.round_type !== session.items[i - 1].item.round_type);
}

const compose = (progress, items = fullBank, now = NOW) =>
  composeSession({ concepts, items, caseStudy, progress, now });

test("at stage 1 with two repairs, three due concepts and a beat available: up to 6 items, repairs first, the beat's two new concepts included", () => {
  const progress = progressWith({
    a1: state({ box: 0, due: "2027-01-09", repair: { exclude: "a1-pressure-l1-1" } }),
    a2: state({ box: 0, due: "2027-01-09", repair: { exclude: "a2-service_duel-l1-1" } }),
  });
  // Stage 1 here has seven concepts: 2 repairs, 3 due and 2 not yet introduced.
  const bigConcepts = [
    ...["a1", "a2", "a3", "a4", "a5", "a6", "a7"].map((id) => ({ id, stage: 1 })),
    ...concepts.filter((c) => c.stage > 1),
  ];
  const bigStudy = {
    ...caseStudy,
    stages: [
      {
        stage: 1,
        title: "Stage 1",
        beats: [
          { id: "a-b1", concepts: ["a1", "a2"], text: "one" },
          { id: "a-b2", concepts: ["a3", "a4"], text: "two" },
          { id: "a-b3", concepts: ["a5"], text: "three" },
          { id: "a-b4", concepts: ["a6", "a7"], text: "four" },
        ],
      },
      ...caseStudy.stages.slice(1),
    ],
  };
  const bigBank = bigConcepts.flatMap((c) => ROUND_TYPES.map((rt) => item(c.id, rt)));
  progress.concepts.a3 = state({ due: "2027-01-05" });
  progress.concepts.a4 = state({ due: "2027-01-08" });
  progress.concepts.a5 = state({ due: TODAY });

  const session = composeSession({ concepts: bigConcepts, items: bigBank, caseStudy: bigStudy, progress, now: NOW });
  assert.ok(session.items.length <= MAX_ITEMS);
  assert.equal(session.items.length, 6);
  const byConcept = Object.fromEntries(session.items.map((e) => [e.concept, e.reason]));
  assert.equal(byConcept.a1, "repair");
  assert.equal(byConcept.a2, "repair");
  assert.equal(byConcept.a6, "new");
  assert.equal(byConcept.a7, "new");
  assert.equal(session.beat.id, "a-b4");
  // Two of the three due concepts fit; the most overdue go first.
  assert.equal(byConcept.a3, "due");
  assert.equal(byConcept.a4, "due");
  assert.equal(byConcept.a5, undefined);
  // A repair never serves the item that was missed.
  const served = new Set(session.items.map((e) => e.item.id));
  assert.ok(!served.has("a1-pressure-l1-1"));
  assert.ok(!served.has("a2-service_duel-l1-1"));
});

test("repairs come before due concepts when the session is too small for both", () => {
  const ids = ["a1", "a2", "a3", "a4", "b1", "b2", "b3", "b4", "c1", "c2"];
  const states = introduceAll(ids, { due: "2027-01-01" });
  states.c1 = state({ box: 0, due: TODAY, repair: { exclude: "c1-pressure-l1-1" } });
  const session = compose(progressWith(states));
  assert.ok(session.items.some((e) => e.concept === "c1" && e.reason === "repair"));
});

test("with all stages unlocked, the session stays within the 5-minute budget and includes 2 Pressure Rounds", () => {
  const all = concepts.map((c) => c.id);
  const states = introduceAll(all, { due: "2027-01-05" });
  const session = compose(progressWith(states));
  assert.equal(session.stage, 5);
  assert.ok(expectedTime(session) <= BUDGET_SECONDS, `expected time ${expectedTime(session)}`);
  assert.equal(session.items.filter((e) => e.item.round_type === "pressure").length, 2);
  assert.equal(session.items.length, 5);
});

test("with nothing due and no repairs, the session still fills 6 items from the next beat and ahead-of-schedule concepts", () => {
  const states = introduceAll(["a1", "a2", "a3", "a4", "b1", "b2"], { due: "2027-01-15" });
  states.a3.due = "2027-01-12";
  states.b1.due = "2027-01-11";
  const session = compose(progressWith(states));
  assert.equal(session.items.length, 6);
  const reasons = session.items.map((e) => e.reason);
  assert.equal(reasons.filter((r) => r === "new").length, 2);
  assert.equal(reasons.filter((r) => r === "ahead").length, 4);
  assert.deepEqual(session.beat.concepts, ["b3", "b4"]);
  // The ahead-of-schedule concepts nearest their due day are taken first.
  const ahead = session.items.filter((e) => e.reason === "ahead").map((e) => e.concept);
  assert.ok(ahead.includes("b1"));
  assert.ok(ahead.includes("a3"));
});

test("no two adjacent items share a round type when the pool allows it", () => {
  for (const unlockedIds of [["a1", "a2", "a3", "a4"], concepts.map((c) => c.id)]) {
    const session = compose(progressWith(introduceAll(unlockedIds, { due: "2027-01-02" })));
    assert.ok(noAdjacentRepeats(session), session.items.map((e) => e.item.round_type).join(","));
  }
});

test("round types are interleaved even when the bank leans on one type", () => {
  // Every concept has a Distractor Strike; only some have other types.
  const items = [
    ...concepts.filter((c) => c.stage === 1).map((c) => item(c.id, "distractor_strike")),
    item("a1", "service_duel"),
    item("a2", "architecture_gap"),
    item("a3", "pressure"),
  ];
  const session = compose(progressWith(introduceAll(["a1", "a2", "a3", "a4"], { due: "2027-01-02" })), items);
  assert.equal(session.items.length, 4);
  assert.ok(noAdjacentRepeats(session), session.items.map((e) => e.item.round_type).join(","));
});

test("the Pressure quota is 1 at stages 1-2 and 2 from stage 3 onward", () => {
  assert.equal(pressureQuota(1), 1);
  assert.equal(pressureQuota(2), 1);
  assert.equal(pressureQuota(3), 2);
  assert.equal(pressureQuota(5), 2);

  const stage1 = compose(progressWith(introduceAll(["a1", "a2"], { due: "2027-01-02" })));
  assert.equal(stage1.stage, 1);
  assert.equal(stage1.items.filter((e) => e.item.round_type === "pressure").length, 1);

  const stage2Ids = ["a1", "a2", "a3", "a4", "b1", "b2"];
  const stage2 = compose(progressWith(introduceAll(stage2Ids, { due: "2027-01-02" })));
  assert.equal(stage2.stage, 2);
  assert.equal(stage2.items.filter((e) => e.item.round_type === "pressure").length, 1);

  const stage3Ids = ["a1", "a2", "a3", "a4", "b1", "b2", "b3", "b4", "c1"];
  const stage3 = compose(progressWith(introduceAll(stage3Ids, { due: "2027-01-02" })));
  assert.equal(stage3.stage, 3);
  assert.equal(stage3.items.filter((e) => e.item.round_type === "pressure").length, 2);
});

test("a flagged item is never selected", () => {
  // a1 has only one non-mock item and it is flagged; it must not appear.
  const items = [
    item("a1", "service_duel"),
    item("a2", "architecture_gap"),
    item("a2", "pressure"),
  ];
  const progress = progressWith(introduceAll(["a1", "a2"], { due: "2027-01-02" }), {
    flags: { "a1-service_duel-l1-1": { flagged_on: "2027-01-05", note: "" } },
  });
  const session = compose(progress, items);
  assert.ok(session.items.every((e) => e.item.id !== "a1-service_duel-l1-1"));
  assert.ok(session.items.every((e) => e.concept !== "a1"));
});

test("an item flagged and then re-verified on a later day is served again", () => {
  const items = [item("a1", "service_duel", { verified_on: "2027-01-06" })];
  const progress = progressWith(introduceAll(["a1"], { due: "2027-01-02" }), {
    flags: { "a1-service_duel-l1-1": { flagged_on: "2027-01-05", note: "" } },
  });
  assert.equal(compose(progress, items).items.length, 1);
});

test("a concept with no item at its level falls back to the nearest level", () => {
  const items = [
    item("a1", "service_duel", { level: 1 }),
    item("a1", "architecture_gap", { level: 2 }),
    item("a2", "distractor_strike", { level: 1 }),
  ];
  const progress = progressWith({ a1: state({ level: 3, due: "2027-01-02" }), a2: state({ level: 2, due: "2027-01-02" }) });
  const session = compose(progress, items);
  const pick = Object.fromEntries(session.items.map((e) => [e.concept, e.item.id]));
  assert.equal(pick.a1, "a1-architecture_gap-l2-1");
  assert.equal(pick.a2, "a2-distractor_strike-l1-1");
});

test("prefers an item the concept has not seen recently", () => {
  const items = [item("a1", "service_duel", { n: 1 }), item("a1", "service_duel", { n: 2 })];
  const progress = progressWith({ a1: state({ due: "2027-01-02", recent: ["a1-service_duel-l1-1"] }) });
  assert.equal(compose(progress, items).items[0].item.id, "a1-service_duel-l1-2");
});

test("prefers an unseen item of another round type over repeating the one just seen", () => {
  const items = [item("a1", "architecture_gap"), item("a1", "distractor_strike")];
  const progress = progressWith({ a1: state({ due: "2027-01-02", recent: ["a1-architecture_gap-l1-1"] }) });
  assert.equal(compose(progress, items).items[0].item.id, "a1-distractor_strike-l1-1");
});

test("borrows an unseen item from an adjacent level before repeating a recently seen one", () => {
  const items = [
    item("a1", "architecture_gap", { level: 1, n: 1 }),
    item("a1", "service_duel", { level: 1, n: 1 }),
    item("a1", "distractor_strike", { level: 2, n: 1 }),
  ];
  const progress = progressWith({
    a1: state({ due: "2027-01-02", level: 1, recent: ["a1-architecture_gap-l1-1", "a1-service_duel-l1-1"] }),
  });
  assert.equal(compose(progress, items).items[0].item.id, "a1-distractor_strike-l2-1");
});

test("still prefers the concept's own level when it has an unseen item", () => {
  const items = [item("a1", "architecture_gap", { level: 1, n: 1 }), item("a1", "distractor_strike", { level: 2, n: 1 })];
  const progress = progressWith({ a1: state({ due: "2027-01-02", level: 1 }) });
  assert.equal(compose(progress, items).items[0].item.id, "a1-architecture_gap-l1-1");
});

test("a repair serves a different item from the one missed", () => {
  const items = [item("a1", "service_duel"), item("a1", "distractor_strike")];
  const progress = progressWith({ a1: state({ box: 0, due: TODAY, repair: { exclude: "a1-service_duel-l1-1" } }) });
  const session = compose(progress, items);
  assert.equal(session.items[0].item.id, "a1-distractor_strike-l1-1");
  assert.equal(session.items[0].reason, "repair");
});

test("with fewer than 6 eligible concepts, the session returns what is available instead of failing", () => {
  const items = [item("a1", "service_duel"), item("a2", "pressure")];
  const session = compose(progressWith({}), items);
  assert.equal(session.items.length, 2);
  assert.deepEqual(session.items.map((e) => e.reason), ["new", "new"]);
  assert.equal(session.beat.id, "a-b1");

  const empty = compose(progressWith({}), []);
  assert.deepEqual(empty.items, []);
  assert.equal(empty.beat, null);
});

test("mock-pool items are never selected for a session", () => {
  const items = [
    item("a1", "pressure", { pool: "mock", n: 1 }),
    item("a1", "pressure", { pool: "session", n: 2 }),
    item("a2", "pressure", { pool: "mock" }),
  ];
  const session = compose(progressWith(introduceAll(["a1", "a2"], { due: "2027-01-02" })), items);
  assert.deepEqual(session.items.map((e) => e.item.id), ["a1-pressure-l1-2"]);
});

test("a new beat only introduces concepts from one beat", () => {
  // a1 already introduced, so a2 is the only fresh concept of beat one; the session takes
  // a2 alone rather than mixing in a3 from the next beat.
  const session = compose(progressWith({ a1: state({ due: "2027-01-20" }) }));
  const fresh = session.items.filter((e) => e.reason === "new").map((e) => e.concept);
  assert.deepEqual(fresh, ["a2"]);
  assert.equal(session.beat.id, "a-b1");
  assert.deepEqual(session.beat.concepts, ["a2"]);
});

test("composing does not change the progress document", () => {
  const progress = progressWith(introduceAll(["a1", "a2"], { due: "2027-01-02" }));
  const before = JSON.stringify(progress);
  compose(progress);
  assert.equal(JSON.stringify(progress), before);
});

test("a track without a story has no beat but still introduces its next concept", () => {
  const session = composeSession({ concepts, items: fullBank, caseStudy: undefined, progress: progressWith({}), now: NOW });
  assert.equal(session.beat, null);
  assert.ok(session.items.some((e) => e.reason === "new" && e.concept === "a1"));
});

test("a track without a story fills a short session with new concepts, after anything due", () => {
  const fresh = composeSession({ concepts, items: fullBank, caseStudy: undefined, progress: progressWith({}), now: NOW });
  assert.deepEqual(fresh.items.map((e) => e.concept).sort(), ["a1", "a2", "a3", "a4"]);
  assert.ok(fresh.items.every((e) => e.reason === "new"));

  const states = introduceAll(["a1", "a2"], { due: TODAY });
  const session = composeSession({ concepts, items: fullBank, caseStudy: undefined, progress: progressWith(states), now: NOW });
  const byReason = (r) => session.items.filter((e) => e.reason === r).map((e) => e.concept).sort();
  assert.deepEqual(byReason("due"), ["a1", "a2"]);
  assert.deepEqual(byReason("new"), ["a3", "a4"]);
});
