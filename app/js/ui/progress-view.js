// The progress screen: questions answered per day, strength per exam domain and weak-spot
// skill, the current stage, the readiness streak and recent mock scores.

import { h, setScreen, setKeys } from "./dom.js";
import { progressStats } from "../engine/stats.js";

const band = (value) => h("span", { class: `band band-${value}` }, value);

function domainSection(domains) {
  return h("section", {},
    h("h3", {}, "Exam domains"),
    h("ul", { class: "stat-list" },
      domains.map((d) =>
        h("li", {},
          h("span", { class: "stat-name" }, `Domain ${d.domain}: ${d.name} `, h("span", { class: "muted" }, `(${Math.round(d.weight * 100)}% of the exam)`)),
          d.band
            ? h("span", {}, band(d.band), h("span", { class: "muted" }, ` ${d.introduced} of ${d.total} concepts started`))
            : h("span", { class: "muted" }, `Nothing started yet (0 of ${d.total} concepts)`),
        ),
      ),
    ),
  );
}

function weakSpotSection(tasks) {
  return h("section", {},
    h("h3", {}, "Weak-spot skills"),
    tasks.map((t) =>
      h("div", { class: "task" },
        h("h4", {}, `Exam task ${t.task}`),
        h("ul", { class: "stat-list" },
          t.skills.map((s) =>
            h("li", {},
              h("span", { class: "stat-name" }, `Skill ${s.skill}: `, s.concepts.map((c) => c.name).join("; ")),
              band(s.band),
            ),
          ),
        ),
      ),
    ),
  );
}

function mockSection(stats, exam) {
  const { streak, ready } = stats.readiness;
  return h("section", {},
    h("h3", {}, "Readiness"),
    h("p", {}, ready
      ? `Ready to book. Your last ${exam.readyStreak} mocks passed.`
      : `Passing mocks in a row: ${streak} of ${exam.readyStreak}.`),
    stats.mocks.length === 0
      ? h("p", { class: "muted" }, "No readiness mocks taken yet.")
      : h("ul", { class: "stat-list" },
        stats.mocks.map((m) =>
          h("li", {}, h("span", {}, m.taken_on), h("span", {}, `${m.percent}% (${m.correct} of ${m.total}) `, h("span", { class: m.passed ? "badge good" : "badge bad" }, m.passed ? "passed" : "not passed"))),
        )),
  );
}

function dailySection(days) {
  return h("section", {},
    h("h3", {}, "Questions per day"),
    days.length === 0
      ? h("p", { class: "muted" }, "No finished sessions yet.")
      : h("ul", { class: "stat-list" },
        days.map((d) =>
          h("li", {}, h("span", {}, d.date), h("span", {}, `${d.answered} answered `, h("span", { class: "muted" }, `(${d.correct} correct, ${d.percent}%)`))),
        )),
  );
}

// ctx: one exam track's { label, exam, content: { concepts, items }, store, goHome(message) }
export function showProgress(ctx) {
  const { concepts, items } = ctx.content;
  const { exam } = ctx;
  const progress = ctx.store.getProgress();
  const stats = progressStats({ concepts, items, progress, exam });
  const stageInfo = exam.stages.find((s) => s.stage === stats.stage);
  const back = h("button", { type: "button", class: "primary", onclick: () => ctx.goHome() }, "Back home");
  setScreen(
    h("section", { class: "panel progress" },
      h("h2", {}, `${ctx.label} progress`),
      h("p", {}, `Current stage: ${stats.stage} of ${stats.lastStage}${stageInfo ? `: ${stageInfo.title}` : ""}`),
      dailySection(stats.days),
      domainSection(stats.domains),
      stats.weakSpots.length > 0 ? weakSpotSection(stats.weakSpots) : null,
      mockSection(stats, exam),
      h("div", { class: "actions" }, back),
    ),
  );
  setKeys((event) => {
    if (event.key === "Escape") ctx.goHome();
  });
  back.focus();
}
