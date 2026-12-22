// Presentation order for an item's answer options. Content files list the correct option
// first more often than not, so options are shuffled each time an item is served.
// Scoring and feedback use option ids, so display order never affects grading.

// Returns a shuffled copy of the list (Fisher-Yates); the input is left unchanged.
export function shuffle(list, random = Math.random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function shuffleOptions(item, random = Math.random) {
  if (!Array.isArray(item.options)) return item;
  return { ...item, options: shuffle(item.options, random) };
}
