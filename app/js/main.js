import { createStore } from "./store.js";
import { h, setScreen, setKeys, showBanner, digitIndex } from "./ui/dom.js";
import { startSession } from "./ui/session.js";
import { showLonger, readinessText } from "./ui/mock.js";
import { showProgress } from "./ui/progress-view.js";
import { examRules, mockUnlocked } from "./engine/readiness.js";

async function fetchJson(url, { optional = false } = {}) {
  const response = await fetch(url);
  if (optional && response.status === 404) return null;
  if (!response.ok) throw new Error(`${url}: ${response.status} ${response.statusText}`);
  return response.json();
}

// One exam track from content/tracks.json, as the context every screen receives:
// { track, label, exam, content: { concepts, items, caseStudy }, store, goHome, goLonger }.
// A track with no exam settings or no items yet returns null and gets no place on the home
// screen. A missing stage file means that stage has no items yet; a missing story file
// means the track has no story cards.
async function loadTrack(entry) {
  const base = `/content/${entry.content}`;
  const examJson = await fetchJson(`${base}/exam.json`, { optional: true });
  if (!examJson) return null;
  const exam = examRules(examJson);
  const [conceptMap, caseStudy, ...stageFiles] = await Promise.all([
    fetchJson(`${base}/concepts.json`),
    fetchJson(`${base}/case-study.json`, { optional: true }),
    ...exam.stages.map(({ stage }) => fetchJson(`${base}/items/stage-${stage}.json`, { optional: true })),
  ]);
  const items = stageFiles.flatMap((file) => file?.items ?? []);
  if (items.length === 0) return null;
  const store = createStore(entry.id);
  await store.load();
  const ctx = {
    track: entry.id,
    label: entry.label,
    exam,
    content: { concepts: conceptMap.concepts, items, caseStudy: caseStudy ?? undefined },
    store,
    goHome,
    goLonger: () => showLonger(ctx),
  };
  return ctx;
}

let tracks = [];

// Home: one block per track, in registry order. Number keys 1, 2, ... start that track's
// session; Enter no longer starts one, because it cannot tell which track.
function goHome(message) {
  const starts = [];
  const blocks = tracks.map((ctx, i) => {
    const progress = ctx.store.getProgress();
    const start = h("button", { type: "button", class: "primary big", onclick: () => startSession(ctx) },
      h("span", { class: "key" }, String(i + 1)), "Start 5 minutes");
    starts.push(start);
    return h("section", { class: "track" },
      h("h2", {}, ctx.label),
      start,
      h("button", { type: "button", class: "link readiness muted", onclick: () => showProgress(ctx) },
        readinessText(progress, mockUnlocked(ctx.content.concepts, ctx.content.items, progress, ctx.exam), ctx.exam)),
      h("nav", { class: "secondary" },
        h("button", { type: "button", class: "link", onclick: () => showProgress(ctx) }, "Progress"),
        h("button", { type: "button", class: "link", onclick: () => showLonger(ctx) }, "Longer"),
      ),
    );
  });
  setScreen(
    h("section", { class: "home" },
      message ? h("p", { class: "note" }, message) : null,
      blocks,
    ),
  );
  setKeys((event) => {
    const i = digitIndex(event);
    if (i >= 0 && i < tracks.length) {
      event.preventDefault();
      startSession(tracks[i]);
    }
  });
  starts[0]?.focus();
}

async function start() {
  let registry;
  try {
    registry = (await fetchJson("/content/tracks.json")).tracks;
  } catch (err) {
    setScreen();
    showBanner(`Could not load the exam tracks: ${err.message}`);
    return;
  }
  // A track that fails to load is left off the home screen and named in the banner, so a
  // problem in one track never locks the others out.
  const failures = [];
  for (const entry of registry) {
    try {
      const ctx = await loadTrack(entry);
      if (ctx) tracks.push(ctx);
    } catch (err) {
      failures.push(`Could not load ${entry.label}: ${err.message}`);
    }
  }
  if (tracks.length === 0) {
    setScreen();
    showBanner(failures.length > 0 ? failures.join(" ") : "No exam track has any questions yet.");
    return;
  }
  goHome();
  if (failures.length > 0) showBanner(failures.join(" "));
}

start();
