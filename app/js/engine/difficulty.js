// Per-concept difficulty level: 1 recognize the service, 2 compare similar options,
// 3 multi-constraint scenario. Pure functions; no DOM access.

export const MIN_LEVEL = 1;
export const MAX_LEVEL = 3;
const CORRECT_TO_LEVEL_UP = 2;

// Returns the concept's next { level, streak } after one answer.
// streak counts consecutive correct answers rated Unsure or Sure (unrated counts as Unsure)
// at the current level. Two in a row raise the level. A correct Guess does not count and
// breaks the run. A miss lowers the level one step, never below 1.
export function applyLevel({ level, streak }, correct, confidence) {
  if (!correct) {
    return { level: Math.max(MIN_LEVEL, level - 1), streak: 0 };
  }
  if (confidence === "guess") {
    return { level, streak: 0 };
  }
  if (streak + 1 >= CORRECT_TO_LEVEL_UP) {
    return { level: Math.min(MAX_LEVEL, level + 1), streak: 0 };
  }
  return { level, streak: streak + 1 };
}

// The level to serve: the concept's own level when it has items, otherwise the nearest
// level that does (the easier one on a tie). null when no level has items.
export function nearestLevel(level, availableLevels) {
  let best = null;
  for (const candidate of availableLevels) {
    if (best === null) {
      best = candidate;
      continue;
    }
    const distance = Math.abs(candidate - level);
    const bestDistance = Math.abs(best - level);
    if (distance < bestDistance || (distance === bestDistance && candidate < best)) best = candidate;
  }
  return best;
}
