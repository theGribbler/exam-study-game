import { test } from "node:test";
import assert from "node:assert/strict";
import {
  percent,
  examRules,
  LONGER_SET_SIZE,
  domainQuota,
  mockUnlocked,
  mockPoolShortfall,
  assembleMock,
  scoreMock,
  recordMock,
  readinessStatus,
  composeLongerSet,
} from "../../app/js/engine/readiness.js";
import { readFileSync } from "node:fs";

const EXAM = examRules(JSON.parse(readFileSync(new URL("../../content/aws/exam.json", import.meta.url), "utf8")));
const SNOWPRO = examRules({
  name: "SnowPro Core",
  short_name: "SnowPro Core",
  code: "COF-C03",
  domains: [
    { id: 1, name: "Snowflake AI Data Cloud Features & Architecture", weight: 0.31 },
    { id: 2, name: "Account Management and Data Governance", weight: 0.2 },
    { id: 3, name: "Data Loading, Unloading, and Connectivity", weight: 0.18 },
    { id: 4, name: "Performance Optimization, Querying, and Transformation", weight: 0.21 },
    { id: 5, name: "Data Collaboration", weight: 0.1 },
  ],
  stages: [1, 2, 3, 4, 5].map((stage) => ({ stage, title: `Domain ${stage}` })),
  mock: { questions: 40, minutes: 46, pass_overall_percent: 80, pass_domain_percent: 70, ready_streak: 2, pool_target: 80 },
});

const NOW = new Date(2027, 2, 15, 9, 0);
const empty = () => ({ schema_version: 1, revision: 0 });
const fixedRandom = () => 0.5;

const WEIGHTS = { 1: 0.31, 2: 0.26, 3: 0.2, 4: 0.12, 5: 0.11 };

// A single-response Pressure item; option "a" is correct.
function pressure(id, { domain = 1, concept = `c${domain}`, pool = "mock", stage = 1 } = {}) {
  return {
    id,
    concept,
    domain,
    stage,
    round_type: "pressure",
    pool,
    response: "single",
    verified_on: "2027-01-01",
    options: [
      { id: "a", correct: true },
      { id: "b", correct: false },
      { id: "c", correct: false },
      { id: "d", correct: false },
    ],
  };
}

// `perDomain` mock-pool items in each domain, concepts c1..c5.
function mockPool(perDomain = 20) {
  const items = [];
  for (let d = 1; d <= 5; d += 1) {
    for (let n = 0; n < perDomain; n += 1) items.push(pressure(`m${d}-${n}`, { domain: d }));
  }
  return items;
}

const RIGHT = { choice: "a" };
const WRONG = { choice: "b" };

// Items and answers with a chosen number correct per domain: spec { domain: [total, correct] }.
function sitting(spec, prefix = "x") {
  const items = [];
  const answers = [];
  for (const [domain, [total, correct]] of Object.entries(spec)) {
    for (let n = 0; n < total; n += 1) {
      items.push(pressure(`${prefix}${domain}-${n}`, { domain: Number(domain) }));
      answers.push(n < correct ? RIGHT : WRONG);
    }
  }
  return { items, answers };
}

const passing84 = () => sitting({ 1: [20, 17], 2: [20, 17], 3: [20, 17], 4: [20, 17], 5: [20, 16] }, "p");
const failingDomain = () => sitting({ 1: [20, 13], 2: [20, 19], 3: [20, 18], 4: [20, 18], 5: [20, 18] }, "f");

// ---- Scoring and the ready-to-book rule ---------------------------------------------------

test("84% then 86% with one domain at 65% is not ready and resets the streak", () => {
  const first = recordMock(empty(), passing84(), NOW, EXAM);
  assert.equal(first.result.correct, 84);
  assert.equal(first.result.passed, true);
  assert.equal(readinessStatus(first.progress, EXAM).streak, 1);

  const second = recordMock(first.progress, failingDomain(), new Date(2027, 2, 16, 9, 0), EXAM);
  assert.equal(second.result.correct, 86);
  assert.equal(second.result.domains[1].correct, 13);
  assert.equal(second.result.passed, false);
  const status = readinessStatus(second.progress, EXAM);
  assert.equal(status.ready, false);
  assert.equal(status.streak, 0);
});

test("two consecutive passing mocks with every domain at 70% or more are ready to book", () => {
  const first = recordMock(empty(), passing84(), NOW, EXAM);
  assert.equal(readinessStatus(first.progress, EXAM).ready, false);
  const second = recordMock(first.progress, passing84(), new Date(2027, 2, 16, 9, 0), EXAM);
  const status = readinessStatus(second.progress, EXAM);
  assert.equal(status.streak, 2);
  assert.equal(status.ready, true);
});

test("a failing mock after being ready resets the streak and clears ready", () => {
  let p = recordMock(empty(), passing84(), NOW, EXAM).progress;
  p = recordMock(p, passing84(), NOW, EXAM).progress;
  p = recordMock(p, failingDomain(), NOW, EXAM).progress;
  assert.deepEqual(
    { streak: readinessStatus(p, EXAM).streak, ready: readinessStatus(p, EXAM).ready },
    { streak: 0, ready: false },
  );
});

test("exactly 80% overall passes and 79% fails", () => {
  const at80 = sitting({ 1: [20, 16], 2: [20, 16], 3: [20, 16], 4: [20, 16], 5: [20, 16] });
  assert.equal(scoreMock(at80.items, at80.answers, EXAM).passed, true);
  const at79 = sitting({ 1: [20, 15], 2: [20, 16], 3: [20, 16], 4: [20, 16], 5: [20, 16] });
  assert.equal(scoreMock(at79.items, at79.answers, EXAM).correct, 79);
  assert.equal(scoreMock(at79.items, at79.answers, EXAM).passed, false);
});

test("exactly 70% in a domain passes that domain and below 70% fails the mock", () => {
  const at70 = sitting({ 1: [10, 7], 2: [10, 10], 3: [10, 10], 4: [10, 10], 5: [10, 10] });
  assert.equal(scoreMock(at70.items, at70.answers, EXAM).passed, true);
  const below = sitting({ 1: [10, 6], 2: [10, 10], 3: [10, 10], 4: [10, 10], 5: [10, 10] });
  assert.equal(scoreMock(below.items, below.answers, EXAM).passed, false);
});

test("timer expiry with 5 questions unanswered scores those 5 as wrong", () => {
  const { items, answers } = sitting({ 1: [13, 13], 2: [10, 10], 3: [8, 8], 4: [5, 5], 5: [4, 4] });
  const answered = answers.slice(0, 35); // the last 5 never got an answer
  const result = scoreMock(items, answered, EXAM);
  assert.equal(result.total, 40);
  assert.equal(result.correct, 35);
  assert.equal(result.domains[5].correct, 0);
});

// ---- Assembly -----------------------------------------------------------------------------

test("a mock is 40 questions in 96 minutes", () => {
  assert.equal(EXAM.questions, 40);
  assert.equal(EXAM.seconds, 96 * 60);
  assert.equal(EXAM.secondsPerQuestion, 144); // the 2:24 Pressure pace AWS sessions have always used
});

test("domain counts in a 40-question mock match the exam weights within one question", () => {
  const quota = domainQuota(EXAM);
  assert.equal(Object.values(quota).reduce((a, b) => a + b, 0), 40);
  const mock = assembleMock(mockPool(), empty(), NOW, EXAM, fixedRandom);
  assert.equal(mock.items.length, 40);
  for (let d = 1; d <= 5; d += 1) {
    const count = mock.items.filter((item) => item.domain === d).length;
    assert.equal(count, quota[d]);
    assert.ok(Math.abs(count - 40 * WEIGHTS[d]) <= 1, `domain ${d}: ${count}`);
  }
});

test("a mock draws only mock-pool items, never session-pool or flagged ones", () => {
  const items = [
    ...mockPool(),
    ...Array.from({ length: 30 }, (_, n) => pressure(`s-${n}`, { domain: 1, pool: "session" })),
  ];
  const progress = { ...empty(), flags: { "m1-0": { flagged_on: "2027-03-01", note: "" } } };
  for (let run = 0; run < 5; run += 1) {
    const mock = assembleMock(items, progress, NOW, EXAM, Math.random);
    assert.ok(mock.items.every((item) => item.pool === "mock"));
    assert.ok(mock.items.every((item) => item.id !== "m1-0"));
  }
});

test("a mock prefers items not used in a mock in the last 14 days", () => {
  const pool = mockPool(); // 20 per domain, more than any quota
  const first = recordMock(empty(), { items: assembleMock(pool, empty(), NOW, EXAM, fixedRandom).items, answers: [] }, NOW, EXAM);
  const used = new Set(first.progress.mocks[0].items);
  const later = new Date(2027, 2, 20, 9, 0); // 5 days later
  const quota = domainQuota(EXAM);
  const second = assembleMock(pool, first.progress, later, EXAM, fixedRandom);
  // Each domain has 20 items, so it holds 20 - quota fresh ones; those are all taken first.
  for (let d = 1; d <= 5; d += 1) {
    const fresh = 20 - quota[d];
    const picked = second.items.filter((item) => item.domain === d);
    const freshPicked = picked.filter((item) => !used.has(item.id)).length;
    assert.equal(freshPicked, Math.min(fresh, quota[d]), `domain ${d}`);
  }
  // Domain 1 has 13 needed and only 7 fresh, so 6 are reused.
  assert.equal(second.reused.length, second.items.filter((item) => used.has(item.id)).length);
  assert.ok(second.reused.length > 0);
});

test("when the pool is short of fresh items it reuses the least recently used and says so", () => {
  const quota = domainQuota(EXAM);
  // Exactly the quota per domain, plus one extra item in domain 1.
  const pool = [];
  for (let d = 1; d <= 5; d += 1) {
    for (let n = 0; n < quota[d]; n += 1) pool.push(pressure(`m${d}-${n}`, { domain: d }));
  }
  pool.push(pressure("m1-extra", { domain: 1 }));
  // Older mock used m1-0 ten days ago; newer mock used m1-1 two days ago.
  const progress = {
    ...empty(),
    mocks: [
      { taken_on: "2027-03-05", total: 1, correct: 1, domains: {}, passed: false, items: ["m1-0"], reused: [] },
      { taken_on: "2027-03-13", total: 1, correct: 1, domains: {}, passed: false, items: ["m1-1", "m1-extra"], reused: [] },
    ],
  };
  const mock = assembleMock(pool, progress, NOW, EXAM, fixedRandom);
  const ids = new Set(mock.items.map((item) => item.id));
  // Domain 1 needs 13 of 14 items; 11 are fresh. Two must be reused: the least recently used
  // is m1-0 (10 days ago), then one of the two used 2 days ago.
  assert.ok(ids.has("m1-0"));
  assert.equal(mock.reused.length, 2);
  assert.ok(mock.reused.includes("m1-0"));
});

test("an item last used 14 or more days ago counts as fresh", () => {
  const quota = domainQuota(EXAM);
  const pool = [];
  for (let d = 1; d <= 5; d += 1) {
    for (let n = 0; n < quota[d]; n += 1) pool.push(pressure(`m${d}-${n}`, { domain: d }));
  }
  const progress = {
    ...empty(),
    mocks: [{ taken_on: "2027-03-01", total: 1, correct: 1, domains: {}, passed: false, items: ["m1-0"], reused: [] }],
  };
  assert.deepEqual(assembleMock(pool, progress, NOW, EXAM, fixedRandom).reused, []);
});

test("a domain the mock pool cannot fill is reported and no short mock is assembled", () => {
  const pool = mockPool().filter((item) => item.domain !== 4);
  pool.push(pressure("m4-only", { domain: 4 }));
  const short = mockPoolShortfall(pool, empty(), EXAM);
  assert.deepEqual(short, [{ domain: 4, have: 1, need: domainQuota(EXAM)[4] }]);
  assert.equal(assembleMock(pool, empty(), NOW, EXAM, fixedRandom), null);
  assert.deepEqual(mockPoolShortfall(mockPool(), empty(), EXAM), []);
});

test("flagged items do not count toward filling the mock pool", () => {
  const quota = domainQuota(EXAM);
  const pool = [];
  for (let d = 1; d <= 5; d += 1) {
    for (let n = 0; n < quota[d]; n += 1) pool.push(pressure(`m${d}-${n}`, { domain: d }));
  }
  const progress = { ...empty(), flags: { "m5-0": { flagged_on: "2027-03-01", note: "" } } };
  assert.deepEqual(mockPoolShortfall(pool, progress, EXAM), [{ domain: 5, have: quota[5] - 1, need: quota[5] }]);
});

// ---- Availability -------------------------------------------------------------------------

const concepts = [1, 2, 3, 4, 5].map((stage) => ({ id: `k${stage}`, stage, domain: 1 }));
const sessionItems = concepts.map((c) => pressure(`s-${c.id}`, { concept: c.id, pool: "session", stage: c.stage }));

test("the mock is unavailable until every stage is unlocked", () => {
  const introduced = (ids) => ({
    ...empty(),
    concepts: Object.fromEntries(ids.map((id) => [id, { introduced: "2027-03-01", recent: [] }])),
  });
  assert.equal(mockUnlocked(concepts, sessionItems, empty(), EXAM), false);
  assert.equal(mockUnlocked(concepts, sessionItems, introduced(["k1", "k2", "k3"]), EXAM), false);
  // Finishing stage 4 unlocks stage 5, the last one.
  assert.equal(mockUnlocked(concepts, sessionItems, introduced(["k1", "k2", "k3", "k4"]), EXAM), true);
});

test("the 10-question set is available from the start, from unlocked stages' session-pool items", () => {
  const items = [
    ...Array.from({ length: 12 }, (_, n) => pressure(`s1-${n}`, { concept: "k1", pool: "session" })),
    ...Array.from({ length: 5 }, (_, n) => pressure(`s2-${n}`, { concept: "k2", pool: "session" })),
    pressure("mock-k1", { concept: "k1", pool: "mock" }),
  ];
  const set = composeLongerSet({ concepts, items, progress: empty(), random: fixedRandom });
  assert.equal(LONGER_SET_SIZE, 10);
  assert.equal(set.length, 10);
  assert.ok(set.every((item) => item.pool === "session" && item.concept === "k1"));
});

test("the 10-question set never serves flagged items", () => {
  const items = Array.from({ length: 12 }, (_, n) => pressure(`s1-${n}`, { concept: "k1", pool: "session" }));
  const flags = Object.fromEntries(items.slice(0, 5).map((item) => [item.id, { flagged_on: "2027-03-01", note: "" }]));
  const set = composeLongerSet({ concepts, items, progress: { ...empty(), flags }, random: fixedRandom });
  assert.equal(set.length, 7);
  assert.ok(set.every((item) => !flags[item.id]));
});

// ---- Effects on progress --------------------------------------------------------------------

test("an abandoned mock changes neither the streak nor the history", () => {
  const before = recordMock(empty(), passing84(), NOW, EXAM).progress;
  const snapshot = structuredClone(before);
  // Starting a mock assembles it; abandoning simply never records it.
  const mock = assembleMock(mockPool(), before, NOW, EXAM, fixedRandom);
  scoreMock(mock.items, mock.items.map(() => WRONG), EXAM);
  assert.deepEqual(before, snapshot);
  assert.equal(readinessStatus(before, EXAM).streak, 1);
  assert.equal(before.mocks.length, 1);
});

test("each missed mock item creates a repair for its concept", () => {
  const items = [
    pressure("a1", { concept: "alpha", domain: 1 }),
    pressure("b1", { concept: "beta", domain: 2 }),
    pressure("g1", { concept: "gamma", domain: 3 }),
  ];
  const { progress } = recordMock(empty(), { items, answers: [WRONG, RIGHT] }, NOW, EXAM); // g1 unanswered
  assert.deepEqual(progress.concepts.alpha.repair, { exclude: "a1" });
  assert.equal(progress.concepts.beta.repair, null);
  assert.deepEqual(progress.concepts.gamma.repair, { exclude: "g1" });
});

test("a scored mock is stored with its date, scores, items and reused note", () => {
  const { items, answers } = passing84();
  const { progress } = recordMock(empty(), { items, answers, reused: ["p1-0"] }, NOW, EXAM);
  const [entry] = progress.mocks;
  assert.equal(entry.taken_on, "2027-03-15");
  assert.equal(entry.total, 100);
  assert.equal(entry.correct, 84);
  assert.equal(entry.passed, true);
  assert.deepEqual(entry.domains[5], { total: 20, correct: 16 });
  assert.equal(entry.items.length, 100);
  assert.deepEqual(entry.reused, ["p1-0"]);
});

test("readiness with no mocks is not measured", () => {
  assert.deepEqual(readinessStatus(empty(), EXAM), { streak: 0, ready: false, last: null });
});

test("scores are shown rounded down, so a shown pass mark is never a fail", () => {
  assert.equal(percent(39, 40), 97);
  assert.equal(percent(32, 40), 80);
  assert.equal(percent(31, 40), 77);
  assert.equal(percent(0, 0), 0);
});

// ---- Another exam track's rules ---------------------------------------------------------

test("SnowPro's 40-question mock follows its own weights, with the tie going to the lower domain", () => {
  assert.deepEqual(domainQuota(SNOWPRO), { 1: 13, 2: 8, 3: 7, 4: 8, 5: 4 });
  assert.equal(SNOWPRO.seconds, 46 * 60);
});

test("a SnowPro mock at 34 of 40 with one domain at 60% does not pass and resets the streak", () => {
  const first = recordMock(empty(), sitting({ 1: [13, 12], 2: [8, 7], 3: [7, 6], 4: [8, 7], 5: [4, 4] }, "a"), NOW, SNOWPRO);
  assert.equal(readinessStatus(first.progress, SNOWPRO).streak, 1);
  const attempt = sitting({ 1: [13, 13], 2: [8, 7], 3: [7, 6], 4: [7, 5], 5: [5, 3] }, "b");
  const second = recordMock(first.progress, attempt, NOW, SNOWPRO);
  assert.equal(second.result.correct, 34);
  assert.equal(second.result.passed, false);
  assert.equal(readinessStatus(second.progress, SNOWPRO).streak, 0);
});

test("two passing SnowPro mocks in a row mean ready to book", () => {
  const pass = () => sitting({ 1: [13, 12], 2: [8, 7], 3: [7, 6], 4: [8, 7], 5: [4, 4] }, "a");
  const first = recordMock(empty(), pass(), NOW, SNOWPRO);
  const second = recordMock(first.progress, pass(), NOW, SNOWPRO);
  assert.equal(readinessStatus(second.progress, SNOWPRO).ready, true);
});

test("mocks stay locked while only the first of the exam's stages has items", () => {
  const stageOne = [{ id: "s1", stage: 1, domain: 1 }];
  const items = [pressure("s1-item", { concept: "s1", pool: "session" })];
  const progress = { ...empty(), concepts: { s1: { introduced: "2027-03-01", recent: [] } } };
  assert.equal(mockUnlocked(stageOne, items, progress, SNOWPRO), false);
});
