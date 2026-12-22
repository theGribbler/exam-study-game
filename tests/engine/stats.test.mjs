import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { conceptBand, domainStats, weakSpotStats, progressStats, dailyStats } from "../../app/js/engine/stats.js";
import { examRules } from "../../app/js/engine/readiness.js";

const EXAM = examRules(JSON.parse(readFileSync(new URL("../../content/aws/exam.json", import.meta.url), "utf8")));

const concept = (id, domain, tag, exam_task, exam_skill, stage = 1) => ({ id, name: `Name ${id}`, domain, tag, exam_task, exam_skill, stage });
const state = (box, repair = null) => ({ box, due: "2027-03-15", level: 1, streak: 0, introduced: "2027-03-01", repair, recent: [] });

test("a concept never answered is new", () => {
  assert.equal(conceptBand(undefined), "new");
  assert.equal(conceptBand({ ...state(6), introduced: null }), "new");
});

test("bands rise with the box", () => {
  assert.equal(conceptBand(state(0)), "learning");
  assert.equal(conceptBand(state(2)), "learning");
  assert.equal(conceptBand(state(3)), "solid");
  assert.equal(conceptBand(state(4)), "solid");
  assert.equal(conceptBand(state(5)), "mastered");
  assert.equal(conceptBand(state(6)), "mastered");
});

test("a pending repair keeps a concept from mastered", () => {
  assert.equal(conceptBand(state(5, { exclude: "q1" })), "learning");
});

test("domain strength aggregates only introduced concepts and says so when none are", () => {
  const concepts = [concept("a", 1, "core", "1.1", "1.1.1"), concept("b", 1, "core", "1.1", "1.1.2"), concept("c", 2, "core", "2.1", "2.1.1")];
  const progress = { concepts: { a: state(6) } };
  const rows = domainStats(concepts, progress, EXAM);
  const d1 = rows.find((r) => r.domain === 1);
  assert.equal(d1.band, "mastered"); // b is new and does not drag it down
  assert.equal(d1.introduced, 1);
  assert.equal(d1.total, 2);
  const d2 = rows.find((r) => r.domain === 2);
  assert.equal(d2.band, null);
  assert.equal(d2.introduced, 0);
  assert.equal(rows.length, 5);
  assert.equal(rows.find((r) => r.domain === 5).band, null);
});

test("a weak-spot skill mapped to several concepts reports the weakest", () => {
  const concepts = [
    concept("a", 2, "weak", "2.5", "2.5.2"),
    concept("b", 2, "weak", "2.5", "2.5.2"),
    concept("c", 2, "core", "2.5", "2.5.9"),
  ];
  const progress = { concepts: { a: state(6), b: state(3) } };
  const tasks = weakSpotStats(concepts, progress);
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].task, "2.5");
  assert.equal(tasks[0].skills.length, 1);
  assert.equal(tasks[0].skills[0].skill, "2.5.2");
  assert.equal(tasks[0].skills[0].band, "solid");
  // an un-introduced concept makes the skill new
  assert.equal(weakSpotStats(concepts, { concepts: { a: state(6) } })[0].skills[0].band, "new");
});

test("weak-spot skills group by exam task in order", () => {
  const concepts = [concept("a", 2, "weak", "2.5", "2.5.1"), concept("b", 1, "weak", "1.2", "1.2.4"), concept("c", 1, "weak", "1.10", "1.10.1")];
  assert.deepEqual(weakSpotStats(concepts, {}).map((t) => t.task), ["1.2", "1.10", "2.5"]);
});

test("progress stats carry the stage, streak and recent mocks newest first", () => {
  const concepts = [concept("a", 1, "weak", "1.1", "1.1.1")];
  const mk = (day, correct, passed) => ({ taken_on: day, total: 40, correct, passed });
  const progress = { mocks: [mk("2027-03-01", 20, false), mk("2027-03-02", 34, true), mk("2027-03-03", 35, true)] };
  const stats = progressStats({ concepts, items: [], progress, exam: EXAM });
  assert.equal(stats.stage, 1);
  assert.equal(stats.readiness.streak, 2);
  assert.equal(stats.readiness.ready, true);
  assert.deepEqual(stats.mocks.map((m) => m.taken_on), ["2027-03-03", "2027-03-02", "2027-03-01"]);
  assert.equal(stats.mocks[0].percent, 87);
  assert.deepEqual(progressStats({ concepts, items: [], progress: {}, exam: EXAM }).mocks, []);
});

test("questions per day add sessions and mocks by date, newest first", () => {
  const progress = {
    sessions: [
      { completed_on: "2027-03-01", items: 6, correct: 5 },
      { completed_on: "2027-03-02", items: 6, correct: 3 },
      { completed_on: "2027-03-01", items: 4, correct: 2 },
    ],
    mocks: [{ taken_on: "2027-03-02", total: 20, correct: 17 }],
  };
  assert.deepEqual(dailyStats(progress), [
    { date: "2027-03-02", answered: 26, correct: 20, percent: 76 },
    { date: "2027-03-01", answered: 10, correct: 7, percent: 70 },
  ]);
  assert.deepEqual(dailyStats(progress, 1).map((d) => d.date), ["2027-03-02"]);
  assert.deepEqual(dailyStats({}), []);
});

test("a track with no weak-spot concepts has no weak-spot skills, and its stage count comes from the exam", () => {
  const concepts = [concept("a", 1, "core", "1.1", "1.1.1")];
  const stats = progressStats({ concepts, items: [], progress: {}, exam: EXAM });
  assert.deepEqual(stats.weakSpots, []);
  assert.equal(stats.lastStage, 5);
});
