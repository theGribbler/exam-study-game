// Strength labels for the progress view. Pure functions over the concept map, the item bank
// and the progress document; no DOM access.
//
// Per-item answer history is not stored, so a concept's band comes from what the scheduler
// does keep: whether it was ever answered, its box (0-6) and whether a repair is pending.
//
//   new       never answered
//   learning  box 0-2, or a repair is pending
//   solid     box 3-4
//   mastered  box 5-6 with no repair pending
//
// A domain's band is the average of its introduced concepts' bands, rounded down; concepts
// never answered are left out and counted separately. A weak-spot skill's band is the
// weakest band among the concepts mapped to it, and a concept never answered counts as new.

import { unlockedThrough } from "./stages.js";
import { servableItems } from "./composer.js";
import { readinessStatus, percent } from "./readiness.js";

export const BANDS = ["new", "learning", "solid", "mastered"];
export const RECENT_MOCKS = 5;
export const RECENT_DAYS = 14;

export function conceptBand(state) {
  if (!state?.introduced) return "new";
  if (state.repair || state.box <= 2) return "learning";
  return state.box >= 5 ? "mastered" : "solid";
}

const rank = (band) => BANDS.indexOf(band);

// One row per exam domain: { domain, name, weight, band, introduced, total }. `band` is null
// when no concept in the domain has been introduced.
export function domainStats(concepts, progress, exam) {
  return Object.entries(exam.domains).map(([key, { name, weight }]) => {
    const domain = Number(key);
    const ranks = concepts
      .filter((c) => c.domain === domain)
      .map((c) => rank(conceptBand(progress.concepts?.[c.id])));
    const introduced = ranks.filter((r) => r > 0);
    const mean = introduced.length ? Math.floor(introduced.reduce((a, b) => a + b, 0) / introduced.length) : null;
    return { domain, name, weight, band: mean === null ? null : BANDS[mean], introduced: introduced.length, total: ranks.length };
  });
}

const byNumbers = (a, b) => {
  const [x, y] = [a, b].map((s) => s.split(".").map(Number));
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  }
  return 0;
};

// Weak-spot skills grouped by exam task, both in exam order:
// [{ task, skills: [{ skill, band, concepts: [{ id, name, band }] }] }].
export function weakSpotStats(concepts, progress) {
  const tasks = new Map();
  for (const c of concepts.filter((x) => x.tag === "weak")) {
    const skills = tasks.get(c.exam_task) ?? new Map();
    const list = skills.get(c.exam_skill) ?? [];
    list.push({ id: c.id, name: c.name, band: conceptBand(progress.concepts?.[c.id]) });
    skills.set(c.exam_skill, list);
    tasks.set(c.exam_task, skills);
  }
  return [...tasks.keys()].sort(byNumbers).map((task) => ({
    task,
    skills: [...tasks.get(task).keys()].sort(byNumbers).map((skill) => {
      const list = tasks.get(task).get(skill);
      const band = BANDS[Math.min(...list.map((c) => rank(c.band)))];
      return { skill, band, concepts: list };
    }),
  }));
}

// Questions answered per local day, from finished sessions and readiness mocks, newest first:
// [{ date, answered, correct, percent }]. A session quit before its end is not stored, so its
// answers are not counted.
export function dailyStats(progress, limit = RECENT_DAYS) {
  const days = new Map();
  const add = (date, answered, correct) => {
    const day = days.get(date) ?? { date, answered: 0, correct: 0 };
    day.answered += answered;
    day.correct += correct;
    days.set(date, day);
  };
  for (const s of progress.sessions ?? []) add(s.completed_on, s.items, s.correct);
  for (const m of progress.mocks ?? []) add(m.taken_on, m.total, m.correct);
  return [...days.values()]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, limit)
    .map((d) => ({ ...d, percent: percent(d.correct, d.answered) }));
}

// Everything the progress view shows. Mocks are the most recent few, newest first.
export function progressStats({ concepts, items, progress, exam }) {
  const { streak, ready } = readinessStatus(progress, exam);
  const mocks = [...(progress.mocks ?? [])]
    .reverse()
    .slice(0, RECENT_MOCKS)
    .map((m) => ({ ...m, percent: percent(m.correct, m.total) }));
  return {
    stage: unlockedThrough(concepts, servableItems(items, progress), progress),
    lastStage: exam.stages.length,
    readiness: { streak, ready },
    domains: domainStats(concepts, progress, exam),
    weakSpots: weakSpotStats(concepts, progress),
    mocks,
    days: dailyStats(progress),
  };
}
