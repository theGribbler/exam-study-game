import { test } from "node:test";
import assert from "node:assert/strict";
import { scoreAnswer } from "../../app/js/engine/scoring.js";

const opt = (id, correct) => ({ id, text: id, correct, explanation: "" });

const gap = { round_type: "architecture_gap", options: [opt("a", true), opt("b", false), opt("c", false)] };
const single = { round_type: "pressure", response: "single", options: [opt("a", false), opt("b", true), opt("c", false), opt("d", false)] };
const multiple = {
  round_type: "pressure",
  response: "multiple",
  options: [opt("a", true), opt("b", false), opt("c", true), opt("d", false), opt("e", false)],
};
const strike = { round_type: "distractor_strike", options: [opt("a", true), opt("b", false), opt("c", false), opt("d", false)] };
const duel = {
  round_type: "service_duel",
  cards: [
    { text: "1", answer: "left" },
    { text: "2", answer: "right" },
    { text: "3", answer: "left" },
  ],
};

test("single response: the correct option passes and any other fails", () => {
  assert.equal(scoreAnswer(single, { choice: "b" }), true);
  assert.equal(scoreAnswer(single, { choice: "a" }), false);
  assert.equal(scoreAnswer(gap, { choice: "a" }), true);
  assert.equal(scoreAnswer(gap, { choice: "c" }), false);
});

test("single response: no choice, as when a timer runs out, fails", () => {
  assert.equal(scoreAnswer(single, { choice: null }), false);
  assert.equal(scoreAnswer(single, {}), false);
});

test("multiple response: choosing all correct options passes", () => {
  assert.equal(scoreAnswer(multiple, { choices: ["c", "a"] }), true);
});

test("multiple response: a partial selection fails", () => {
  assert.equal(scoreAnswer(multiple, { choices: ["a"] }), false);
  assert.equal(scoreAnswer(multiple, { choices: [] }), false);
});

test("multiple response: all correct plus one wrong fails", () => {
  assert.equal(scoreAnswer(multiple, { choices: ["a", "c", "d"] }), false);
});

test("distractor strike: right final answer with both strikes on distractors passes", () => {
  assert.equal(scoreAnswer(strike, { strikes: ["b", "c"], choice: "a" }), true);
});

test("distractor strike: a wrong final answer fails", () => {
  assert.equal(scoreAnswer(strike, { strikes: ["b", "c"], choice: "d" }), false);
});

test("distractor strike: striking the correct option fails even if it is then chosen", () => {
  assert.equal(scoreAnswer(strike, { strikes: ["a", "c"], choice: "a" }), false);
});

test("service duel: correct only when every card is sorted correctly", () => {
  assert.equal(scoreAnswer(duel, { sorts: ["left", "right", "left"] }), true);
  assert.equal(scoreAnswer(duel, { sorts: ["left", "right", "right"] }), false);
  assert.equal(scoreAnswer(duel, { sorts: ["left", "right"] }), false, "an unsorted card fails");
});

test("an unknown round type is an error, not a silent pass or fail", () => {
  assert.throws(() => scoreAnswer({ round_type: "quiz", options: [] }, { choice: "a" }), /quiz/);
});
