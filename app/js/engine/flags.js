// Flags on questions the player thinks are wrong or unclear. Pure functions; no DOM access.
//
// Flags live in the progress document under `flags`, keyed by item id:
//
//   flags: { "<itemId>": { flagged_on: "YYYY-MM-DD", note: "..." } }
//
// A flagged item is withheld from every session until the item is re-checked against its
// doc page, which gives it a new `verified_on` date. The flag counts as cleared only when
// `verified_on` is a strictly later day than `flagged_on`: an item re-verified on the same
// day it was flagged is still withheld, because the day alone cannot tell whether the check
// came before or after the flag.

import { localDate } from "./scheduler.js";

export function isFlagged(item, progress) {
  const flag = progress.flags?.[item.id];
  if (!flag) return false;
  return !(item.verified_on > flag.flagged_on);
}

// Returns a new progress document with the item flagged today; the input is not changed.
export function flagItem(progress, itemId, note, now) {
  const flag = { flagged_on: localDate(now), note: (note ?? "").trim() };
  return { ...progress, flags: { ...progress.flags, [itemId]: flag } };
}
