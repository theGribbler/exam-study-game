import { test } from "node:test";
import assert from "node:assert/strict";
import { isFlagged, flagItem } from "../../app/js/engine/flags.js";
import { composeSession } from "../../app/js/engine/composer.js";

const NOW = new Date(2027, 0, 10, 9, 0);
const base = () => ({ schema_version: 1, revision: 0 });
const item = (verified_on) => ({ id: "s1-a-duel-01", concept: "a", round_type: "service_duel", level: 1, verified_on });

test("flagging records the day and a trimmed note without changing the input", () => {
  const before = base();
  const after = flagItem(before, "s1-a-duel-01", "  answer key looks wrong ", NOW);
  assert.deepEqual(after.flags, { "s1-a-duel-01": { flagged_on: "2027-01-10", note: "answer key looks wrong" } });
  assert.equal(before.flags, undefined);
  assert.deepEqual(flagItem(base(), "x", undefined, NOW).flags.x.note, "");
});

test("an unflagged item is not flagged", () => {
  assert.equal(isFlagged(item("2027-01-01"), base()), false);
});

test("a flagged item stays withheld until re-verified on a later day", () => {
  const flagged = flagItem(base(), "s1-a-duel-01", "", NOW);
  assert.equal(isFlagged(item("2027-01-01"), flagged), true);
  assert.equal(isFlagged(item("2027-01-10"), flagged), true, "same-day verification does not clear it");
  assert.equal(isFlagged(item("2027-01-11"), flagged), false);
});

test("once flagged, a session never serves the item, and serves it again after a later re-verification", () => {
  const concepts = [{ id: "a", stage: 1 }];
  const caseStudy = { stages: [{ stage: 1, beats: [{ id: "b1", concepts: ["a"], text: "" }] }] };
  const progress = {
    ...flagItem(base(), "s1-a-duel-01", "unclear", NOW),
    concepts: { a: { box: 1, due: "2027-01-10", level: 1, streak: 0, introduced: "2027-01-09", repair: null, recent: [] } },
  };
  const compose = (items) => composeSession({ concepts, items, caseStudy, progress, now: NOW }).items;
  assert.deepEqual(compose([item("2027-01-01")]), []);
  assert.equal(compose([item("2027-01-12")])[0].item.id, "s1-a-duel-01");
});
