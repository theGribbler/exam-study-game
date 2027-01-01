// The "Longer" screen: a 10-question Pressure set, and the readiness mock once every stage
// is unlocked. Also formats the readiness line for the home screen.

import {
  LONGER_SET_SIZE,
  mockUnlocked,
  mockPoolShortfall,
  assembleMock,
  scoreMock,
  recordMock,
  readinessStatus,
  overallPasses,
  percent,
  domainPasses,
  composeLongerSet,
} from "../engine/readiness.js";
import { recordItemAnswer, recordCompletedSession } from "../engine/record.js";
import { scoreAnswer } from "../engine/scoring.js";
import { flagItem } from "../engine/flags.js";
import { unlockedThrough } from "../engine/stages.js";
import { servableItems } from "../engine/composer.js";
import { h, badge, setScreen, setKeys, digitIndex } from "./dom.js";
import { renderFeedback } from "./feedback.js";
import { shuffleOptions } from "../engine/present.js";
import { queueSave } from "./session.js";
import * as pressureRound from "./rounds/pressure-round.js";


function formatClock(seconds) {
  const s = Math.max(0, seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

const flagHandler = (ctx, item) => (note) => queueSave(ctx.store, (p) => flagItem(p, item.id, note, new Date()));

// ---- Home screen readiness line -------------------------------------------------------

export function readinessText(progress, unlocked, exam) {
  const { streak, ready, last } = readinessStatus(progress, exam);
  if (ready) return `Readiness: ready to book. Your last ${exam.readyStreak} mocks passed.`;
  if (last) {
    return `Readiness: last mock ${percent(last.correct, last.total)}%, ${last.passed ? "passed" : "not passed"}. ` +
      `Passing mocks in a row: ${streak} of ${exam.readyStreak}.`;
  }
  return unlocked
    ? "Readiness: not measured yet. Start a readiness mock from Longer."
    : "Readiness: mocks are not available yet. They open once every stage is unlocked.";
}

// ---- The Longer screen ----------------------------------------------------------------

// ctx: one exam track's { label, exam, content: { concepts, items }, store, goHome(message) }
export function showLonger(ctx) {
  const { concepts, items } = ctx.content;
  const { exam } = ctx;
  const progress = ctx.store.getProgress();
  const setSize = composeLongerSet({ concepts, items, progress }).length;
  const unlocked = mockUnlocked(concepts, items, progress, exam);
  const shortfall = unlocked ? mockPoolShortfall(items, progress, exam) : [];
  const lastStage = exam.stages.length;
  const stage = unlockedThrough(concepts, servableItems(items, progress), progress);

  const setButton = h("button", { type: "button", class: "primary", disabled: setSize === 0, onclick: () => startLongerSet(ctx) },
    `Start ${setSize < LONGER_SET_SIZE ? setSize : LONGER_SET_SIZE}-question set`);

  let mockPart;
  if (!unlocked) {
    mockPart = h("p", { class: "muted" },
      `Opens once every stage is unlocked. You have unlocked stage ${stage} of ${lastStage}.`);
  } else if (shortfall.length > 0) {
    mockPart = [
      h("p", { class: "muted" },
        "The mock question pool is not finished yet, so a full mock cannot start. Short domains:"),
      h("ul", {}, shortfall.map(({ domain, have, need }) =>
        h("li", {}, `Domain ${domain} (${exam.domains[domain].name}): ${have} of ${need} questions`))),
    ];
  } else {
    mockPart = h("button", { type: "button", class: "primary", onclick: () => startMock(ctx) }, "Start readiness mock");
  }

  const back = h("button", { type: "button", onclick: () => ctx.goHome() }, "Back home");
  setScreen(
    h("section", { class: "panel longer" },
      h("h2", {}, `${ctx.label}: Longer`),
      h("div", { class: "choice" },
        h("h3", {}, `${LONGER_SET_SIZE}-question Pressure set`),
        h("p", {}, `Exam-format questions from the stages you have unlocked, at exam pace (${formatClock(exam.secondsPerQuestion)} each), ` +
          "with feedback after each one. Misses come back as repairs. This is practice, not a readiness mock."),
        setSize === 0
          ? h("p", { class: "muted" }, "No Pressure questions are available yet.")
          : setSize < LONGER_SET_SIZE
            ? h("p", { class: "muted" }, `Only ${setSize} questions are available right now.`)
            : null,
        setButton,
      ),
      h("div", { class: "choice" },
        h("h3", {}, "Readiness mock"),
        h("p", {}, `${exam.questions} questions in ${exam.seconds / 60} minutes, weighted like the exam, ` +
          "in one sitting with no pause. You pass at " +
          `${exam.passOverall}% overall with every domain at ${exam.passDomain}% or more; ` +
          `${exam.readyStreak} passes in a row mean you are ready to book.`),
        h("p", { class: "muted" }, readinessText(progress, unlocked, exam)),
        mockPart,
      ),
      h("div", { class: "actions" }, back),
    ),
  );
  setKeys((event) => {
    if (event.key === "Escape") ctx.goHome();
  });
  (setSize > 0 ? setButton : back).focus();
}

// ---- The 10-question Pressure set -----------------------------------------------------

function startLongerSet(ctx) {
  const set = composeLongerSet({ ...ctx.content, progress: ctx.store.getProgress() }).map((item) => shuffleOptions(item));
  let index = 0;
  let correctCount = 0;

  const showItem = () => {
    const item = set[index];
    const position = index + 1;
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
        if (index < set.length) showItem();
        else finish();
      };
      nextButton.addEventListener("click", goNext);
      saved.then(() => {
        nextButton.disabled = false;
        nextButton.textContent = position === set.length ? "Finish" : "Next question";
      });
      const feedback = renderFeedback({ item, answer, confidence, correct, timedOut, onFlag: flagHandler(ctx, item) });
      area.replaceChildren(feedback, h("div", { class: "actions" }, nextButton));
      setKeys((event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          goNext();
        }
      });
      feedback.scrollIntoView({ behavior: "smooth", block: "start" });
    };

    const round = pressureRound.render(item, { commit, seconds: ctx.exam.secondsPerQuestion });
    setScreen(
      h("section", { class: "item" },
        h("header", { class: "item-header" },
          h("span", { class: "round-name" }, "Pressure set"),
          h("span", { class: "muted" }, `Question ${position} of ${set.length}`)),
        round.element,
        area,
      ),
    );
    setKeys(round.onKey ?? null);
  };

  const finish = () => {
    // Each answer already updated its concept; this adds the set to the per-day counts.
    const saved = queueSave(ctx.store, (p) =>
      recordCompletedSession(p, { items: set.length, correct: correctCount }, new Date()),
    );
    const home = h("button", { type: "button", class: "primary", onclick: () => ctx.goHome("Pressure set saved.") }, "Back home");
    const longer = h("button", { type: "button", onclick: () => showLonger(ctx) }, "Longer");
    const buttons = [home, longer];
    buttons.forEach((b) => (b.disabled = true));
    setScreen(
      h("section", { class: "panel done" },
        h("h2", {}, "Pressure set complete"),
        h("p", { class: "lead" }, `${correctCount} of ${set.length} correct.`),
        h("p", {}, "Anything you missed comes back as a repair next session."),
        h("div", { class: "actions" }, ...buttons),
      ),
    );
    setKeys((event) => {
      if (event.key === "Enter" && !home.disabled) ctx.goHome("Pressure set saved.");
    });
    saved.then(() => {
      buttons.forEach((b) => (b.disabled = false));
      home.focus();
    });
  };

  if (set.length === 0) return showLonger(ctx);
  showItem();
}

// ---- The readiness mock ---------------------------------------------------------------

const ABANDON_PROMPT = "Abandon mock? It will not be scored, and your readiness streak stays as it is.";

function warnBeforeUnload(event) {
  event.preventDefault();
  event.returnValue = "";
}

function startMock(ctx) {
  const { exam } = ctx;
  const mock = assembleMock(ctx.content.items, ctx.store.getProgress(), new Date(), exam);
  if (!mock) return showLonger(ctx);
  const items = mock.items.map((item) => shuffleOptions(item));
  const { reused } = mock;
  const answers = new Array(items.length).fill(null);
  const deadline = Date.now() + exam.seconds * 1000;
  let index = 0;
  let over = false;

  const clock = h("span", { class: "clock", role: "timer" }, formatClock(exam.seconds));
  const tick = () => {
    const left = Math.ceil((deadline - Date.now()) / 1000);
    clock.textContent = formatClock(left);
    clock.classList.toggle("low", left <= 5 * 60);
    if (left <= 0) submit(true);
  };
  const timer = setInterval(tick, 1000);
  window.addEventListener("beforeunload", warnBeforeUnload);

  const stop = () => {
    over = true;
    clearInterval(timer);
  };

  const abandon = () => {
    if (over || !window.confirm(ABANDON_PROMPT)) return;
    stop();
    window.removeEventListener("beforeunload", warnBeforeUnload);
    ctx.goHome("Mock abandoned. Nothing was scored and your streak is unchanged.");
  };

  const showQuestion = () => {
    const item = items[index];
    const multiple = item.response === "multiple";
    const needed = multiple ? item.options.filter((o) => o.correct).length : 1;
    const chosen = new Set();
    const last = index === items.length - 1;

    const buttons = item.options.map((option, i) =>
      h("button", { type: "button", class: "option", "aria-pressed": "false", onclick: () => toggle(i) },
        h("span", { class: "key" }, String(i + 1)), h("span", {}, option.text)),
    );
    const nextButton = h("button", { type: "button", class: "primary", disabled: true, onclick: () => advance(true) },
      last ? "Submit mock" : "Next question");
    const skipButton = h("button", { type: "button", class: "link", onclick: () => advance(false) },
      last ? "Submit without answering" : "Skip (counts as wrong)");

    function toggle(i) {
      const id = item.options[i].id;
      if (!multiple) chosen.clear();
      if (chosen.has(id)) chosen.delete(id);
      else if (chosen.size < needed) chosen.add(id);
      buttons.forEach((b, j) => b.setAttribute("aria-pressed", String(chosen.has(item.options[j].id))));
      nextButton.disabled = chosen.size !== needed;
    }

    function advance(withAnswer) {
      if (over) return;
      if (withAnswer && chosen.size !== needed) return;
      answers[index] = withAnswer ? (multiple ? { choices: [...chosen] } : { choice: [...chosen][0] }) : null;
      if (last) return submit(false);
      index += 1;
      showQuestion();
    }

    setScreen(
      h("section", { class: "item mock" },
        h("header", { class: "item-header" },
          h("span", { class: "round-name" }, "Readiness mock"),
          h("span", { class: "muted" }, `Question ${index + 1} of ${items.length}`),
          h("span", { class: "clock-row" }, h("span", { class: "muted" }, "Time left"), clock),
        ),
        h("p", { class: "stem" }, item.stem),
        h("fieldset", {},
          h("legend", {}, multiple ? `Select ${needed}` : "Select one"),
          h("div", { class: "options" }, buttons),
          h("div", { class: "actions" }, nextButton, skipButton),
        ),
        h("div", { class: "actions" },
          h("button", { type: "button", class: "link", onclick: abandon }, "Abandon mock")),
      ),
    );
    setKeys((event) => {
      const i = digitIndex(event);
      if (i >= 0 && i < buttons.length) return toggle(i);
      if (event.key === "Enter") {
        event.preventDefault();
        advance(true);
      } else if (event.key === "Escape") {
        abandon();
      }
    });
  };

  const submit = (expired) => {
    if (over) return;
    stop();
    const now = new Date();
    const result = scoreMock(items, answers, exam);
    setScreen(h("section", { class: "panel" }, h("h2", {}, "Saving your mock..."),
      h("p", { class: "muted" }, "Keep this page open until the results appear.")));
    queueSave(ctx.store, (p) => recordMock(p, { items, answers, reused }, now, exam).progress).then(() => {
      window.removeEventListener("beforeunload", warnBeforeUnload);
      showResults(ctx, { items, answers, reused, result, expired });
    });
  };

  showQuestion();
}

function showResults(ctx, { items, answers, reused, result, expired }) {
  const { exam } = ctx;
  const { streak, ready } = readinessStatus(ctx.store.getProgress(), exam);
  const overallOk = overallPasses(result, exam);
  const unansweredCount = answers.filter((a) => a == null).length;

  const domainRows = Object.keys(exam.domains).map(Number).filter((d) => result.domains[d]).map((d) => {
    const score = result.domains[d];
    const ok = domainPasses(score, exam);
    return h("tr", {},
      h("td", {}, `${d}. ${exam.domains[d].name}`),
      h("td", { class: "num" }, `${score.correct} / ${score.total}`),
      h("td", { class: "num" }, `${percent(score.correct, score.total)}%`),
      h("td", {}, badge(ok ? `${exam.passDomain}%+ met` : `below ${exam.passDomain}%`, ok ? "good" : "bad")),
    );
  });

  const review = items.map((item, i) => {
    const answer = answers[i];
    const correct = result.results[i];
    const label = answer == null ? "Not answered" : correct ? "Correct" : "Missed";
    return h("details", { class: `review ${correct ? "is-correct" : "is-wrong"}` },
      h("summary", {}, `Question ${i + 1} · Domain ${item.domain} · `, badge(label, correct ? "good" : "bad")),
      h("p", { class: "stem" }, item.stem),
      renderFeedback({
        item,
        answer: answer ?? (item.response === "multiple" ? { choices: [] } : { choice: null }),
        confidence: null,
        correct,
        timedOut: expired && answer == null,
        onFlag: flagHandler(ctx, item),
      }),
    );
  });

  const home = h("button", { type: "button", class: "primary", onclick: () => ctx.goHome("Mock saved.") }, "Back home");
  setScreen(
    h("section", { class: "panel results" },
      h("h2", {}, result.passed ? "Mock passed" : "Mock not passed"),
      expired ? h("p", { class: "muted" }, `Time ran out. ${unansweredCount} unanswered questions count as wrong.`) : null,
      h("p", { class: "lead" },
        `Overall: ${result.correct} of ${result.total} (${percent(result.correct, result.total)}%) `,
        badge(overallOk ? `${exam.passOverall}%+ met` : `below ${exam.passOverall}%`, overallOk ? "good" : "bad")),
      h("table", { class: "domains" },
        h("thead", {}, h("tr", {}, h("th", {}, "Domain"), h("th", {}, "Score"), h("th", {}, "%"), h("th", {}, ""))),
        h("tbody", {}, domainRows)),
      h("p", { class: "streak" },
        ready
          ? `Ready to book: ${exam.readyStreak} passing mocks in a row.`
          : result.passed
            ? `Passing mocks in a row: ${streak} of ${exam.readyStreak}.`
            : `This mock resets the streak. Passing mocks in a row: 0 of ${exam.readyStreak}.`),
      reused.length > 0
        ? h("p", { class: "muted" },
          `Reused: ${reused.length} of these questions were also in a mock in the last 14 days, ` +
          "because the pool had no fresher ones.")
        : null,
      result.total - result.correct > 0
        ? h("p", {}, "Every miss comes back as a repair in your next sessions.")
        : null,
      h("div", { class: "actions" }, home),
      h("h3", {}, "Question review"),
      review,
      h("div", { class: "actions" }, h("button", { type: "button", onclick: () => ctx.goHome("Mock saved.") }, "Back home")),
    ),
  );
  setKeys((event) => {
    if (event.key === "Escape") ctx.goHome("Mock saved.");
  });
  home.focus();
}
