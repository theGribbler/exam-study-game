// Stage unlocking. Pure functions over the concept map, the item bank and the progress
// document; no DOM access.
//
// A stage is finished when every concept in it that has items has been introduced; a stage
// with no items at all is never finished. Finishing a stage unlocks the next one once that
// next stage has items. Stage 1 is unlocked from the start. Unlocking is derived, not
// stored: a stage holding any introduced concept stays unlocked, so items added later to an
// earlier stage never lock the player out of a stage already started.

function isIntroduced(progress, conceptId) {
  return Boolean(progress.concepts?.[conceptId]?.introduced);
}

function stageSummary(concepts, items, progress) {
  const withItems = new Set(items.map((item) => item.concept));
  const stages = new Map();
  for (const concept of concepts) {
    if (!stages.has(concept.stage)) stages.set(concept.stage, { withItems: [], anyIntroduced: false });
    const stage = stages.get(concept.stage);
    if (withItems.has(concept.id)) stage.withItems.push(concept.id);
    if (isIntroduced(progress, concept.id)) stage.anyIntroduced = true;
  }
  return stages;
}

// The highest unlocked stage number; stages 1..that number are unlocked.
export function unlockedThrough(concepts, items, progress) {
  const stages = stageSummary(concepts, items, progress);
  const lastStage = Math.max(1, ...stages.keys());
  let unlocked = 1;
  while (unlocked < lastStage) {
    const current = stages.get(unlocked);
    const next = stages.get(unlocked + 1);
    const finished =
      current !== undefined &&
      current.withItems.length > 0 &&
      current.withItems.every((id) => isIntroduced(progress, id));
    const nextHasItems = next !== undefined && next.withItems.length > 0;
    const laterStarted = [...stages].some(([stage, s]) => stage > unlocked && s.anyIntroduced);
    if (!((finished && nextHasItems) || laterStarted)) break;
    unlocked += 1;
  }
  return unlocked;
}

// Up to `count` un-introduced concepts with items, from the lowest stage within
// 1..unlockedThrough that still has any, in concept-map order.
export function newConceptCandidates(concepts, items, progress, unlockedThrough, count = 2) {
  const withItems = new Set(items.map((item) => item.concept));
  const fresh = concepts.filter(
    (c) => c.stage <= unlockedThrough && withItems.has(c.id) && !isIntroduced(progress, c.id),
  );
  if (fresh.length === 0) return [];
  const lowest = Math.min(...fresh.map((c) => c.stage));
  return fresh.filter((c) => c.stage === lowest).slice(0, count).map((c) => c.id);
}
