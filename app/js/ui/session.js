// The 5-minute session: compose, play each item, show feedback, end on a win screen.

import { composeSession } from "../engine/composer.js";
import { shuffleOptions } from "../engine/present.js";
import { recordItemAnswer, recordCompletedSession } from "../engine/record.js";
import { scoreAnswer } from "../engine/scoring.js";
import { flagItem } from "../engine/flags.js";
import { ConflictError } from "../store.js";
import { h, setScreen, setKeys, showBanner, hideBanner } from "./dom.js";
import { renderFeedback } from "./feedback.js";
import * as architectureGap from "./rounds/architecture-gap.js";
import * as distractorStrike from "./rounds/distractor-strike.js";
import * as serviceDuel from "./rounds/service-duel.js";
import * as pressureRound from "./rounds/pressure-round.js";

const ROUNDS = {
  architecture_gap: architectureGap,
  distractor_strike: distractorStrike,
  service_duel: serviceDuel,
  pressure: pressureRound,
};

const ROUND_NAMES = {
  architecture_gap: "Architecture Gap",
  distractor_strike: "Distractor Strike",
  service_duel: "Service Duel",
  pressure: "Pressure Round",
};

// ---- Saving -------------------------------------------------------------------------
// Every change is a function of the current progress document, so after a conflict (the
// store has reloaded the newer copy) the same change is applied again to the newer copy.
// A failed save shows the banner and holds everything after it until a retry succeeds.

let retryRequested = null;
const showSaveFailure = (err) =>
  showBanner(`Progress not saved: ${err.message}. The next question waits until it is saved.`, {
    label: "Retry",
    run: () => retryRequested?.(),
  });

async function persist(store, transform) {
  for (let conflicts = 0; ; ) {
    try {
      await store.save(transform(store.getProgress()));
      hideBanner();
      return;
    } catch (err) {
      if (err instanceof ConflictError) {
        conflicts += 1;
        if (conflicts < 3) continue;
        showBanner("Progress keeps changing in another tab. Close the other tab and reload this page.");
        await new Promise(() => {}); // hold: nothing after this change may run
      }
      showSaveFailure(err);
      await new Promise((resolve) => {
        retryRequested = resolve;
      });
    }
  }
}

let saveChain = Promise.resolve();
// Saves run one at a time, in order, across every track's store. Shared with the Longer
// screens (mock.js).
export function queueSave(store, transform) {
  saveChain = saveChain.then(() => persist(store, transform));
  return saveChain;
}

// ---- Session flow -------------------------------------------------------------------

// ctx: one exam track's { track, label, exam, content: { concepts, items, caseStudy }, store,
// goHome(message), goLonger() }. A track without a story file has no caseStudy, so no beats.
export function startSession(ctx) {
  const plan = composeSession({ ...ctx.content, progress: ctx.store.getProgress(), now: new Date() });
  if (plan.items.length === 0) {
    setScreen(
      h("section", { class: "panel" },
        h("h2", {}, "Nothing to play yet"),
        h("p", {}, "The question bank has no items available for a session right now."),
        h("button", { type: "button", class: "primary", onclick: () => ctx.goHome() }, "Back home"),
      ),
    );
    return;
  }

  let index = 0;
  let correctCount = 0;
  let beatShown = false;

  const next = () => {
    if (index >= plan.items.length) return finish();
    const entry = plan.items[index];
    if (!beatShown && plan.beat && entry.reason === "new") {
      beatShown = true;
      return showBeat(plan.beat, ctx.content.caseStudy, () => showItem(entry));
    }
    showItem(entry);
  };

  const showItem = (entry) => {
    const item = shuffleOptions(entry.item);
    const position = index + 1;
    const header = h("header", { class: "item-header" },
      h("span", { class: "round-name" }, ROUND_NAMES[item.round_type]),
      h("span", { class: "muted" }, `Question ${position} of ${plan.items.length}`),
    );
    const area = h("div", { class: "feedback-area" });
    let committed = false;

    const commit = (answer, confidence = null, { timedOut = false } = {}) => {
      if (committed) return;
      committed = true;
      round.cleanup?.();
      round.element.querySelectorAll("fieldset").forEach((fs) => (fs.disabled = true));
      const now = new Date();
      const correct = scoreAnswer(item, answer);
      if (correct) correctCount += 1;
      const saved = queueSave(ctx.store, (p) => recordItemAnswer(p, item, answer, confidence, now).progress);

      const nextButton = h("button", { type: "button", class: "primary", disabled: true }, "Saving...");
      const goNext = () => {
        if (nextButton.disabled) return;
        index += 1;
        next();
      };
      nextButton.addEventListener("click", goNext);
      saved.then(() => {
        nextButton.disabled = false;
        nextButton.textContent = position === plan.items.length ? "Finish" : "Next question";
      });

      const feedback = renderFeedback({
        item,
        answer,
        confidence,
        correct,
        timedOut,
        onFlag: (note) => queueSave(ctx.store, (p) => flagItem(p, item.id, note, new Date())),
      });
      area.replaceChildren(feedback, h("div", { class: "actions" }, nextButton));
      setKeys((event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          goNext();
        }
      });
      feedback.scrollIntoView({ behavior: "smooth", block: "start" });
    };

    const round = ROUNDS[item.round_type].render(item, { commit, seconds: ctx.exam.secondsPerQuestion });
    setScreen(h("section", { class: "item" }, header, round.element, area));
    setKeys(round.onKey ?? null);
  };

  const finish = () => {
    const now = new Date();
    const saved = queueSave(ctx.store, (p) =>
      recordCompletedSession(p, { items: plan.items.length, correct: correctCount }, now),
    );
    const buttons = [
      h("button", { type: "button", class: "primary", onclick: () => ctx.goHome("Session saved.") }, "Stop"),
      h("button", { type: "button", onclick: () => startSession(ctx) }, "Another 5"),
      h("button", { type: "button", onclick: () => ctx.goLonger() }, "Longer"),
    ];
    buttons.forEach((b) => (b.disabled = true));
    saved.then(() => buttons.forEach((b) => (b.disabled = false)));
    setScreen(
      h("section", { class: "panel done" },
        h("h2", {}, "Session complete"),
        h("p", { class: "lead" }, "That's a full session. Well done."),
        h("p", {}, `You answered ${plan.items.length} questions, ${correctCount} correct. ` +
          "Anything you missed comes back as a repair next time."),
        h("div", { class: "actions" }, buttons),
      ),
    );
  };

  next();
}

function showBeat(beat, caseStudy, onContinue) {
  const stage = caseStudy?.stages?.find((s) => s.beats?.some((b) => b.id === beat.id));
  const button = h("button", { type: "button", class: "primary", onclick: onContinue }, "Continue");
  setScreen(
    h("section", { class: "panel beat" },
      h("p", { class: "muted" }, stage ? `New on your desk · Stage ${stage.stage}: ${stage.title}` : "New on your desk"),
      h("p", { class: "lead" }, beat.text),
      h("div", { class: "actions" }, button),
    ),
  );
  setKeys((event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      onContinue();
    }
  });
  button.focus();
}
