import { test } from "node:test";
import assert from "node:assert/strict";
import { createStore, ConflictError, LoadError } from "../../app/js/store.js";

const { load, save, getProgress } = createStore("aws");

// Stand-in for the local helper: each call takes the next scripted response.
function scriptFetch(responses) {
  globalThis.fetch = async () => {
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return {
      ok: next.status >= 200 && next.status < 300,
      status: next.status,
      statusText: String(next.status),
      json: async () => next.body,
    };
  };
}

test("a conflict reloads the newer progress and reports the conflict", async () => {
  scriptFetch([
    { status: 200, body: { schema_version: 1, revision: 3 } },
    { status: 409, body: { error: "Revision conflict" } },
    { status: 200, body: { schema_version: 1, revision: 4, newer: true } },
  ]);
  await load();
  await assert.rejects(save({ ...getProgress(), answered: 1 }), ConflictError);
  assert.equal(getProgress().revision, 4);
  assert.equal(getProgress().newer, true);
});

test("a failed reload after a conflict surfaces as an ordinary save failure, not a conflict", async () => {
  scriptFetch([
    { status: 200, body: { schema_version: 1, revision: 3 } },
    { status: 409, body: { error: "Revision conflict" } },
    new TypeError("Failed to fetch"),
  ]);
  await load();
  const err = await save({ ...getProgress(), answered: 1 }).catch((e) => e);
  assert.ok(err instanceof LoadError, `expected LoadError, got ${err?.constructor?.name}`);
  assert.ok(!(err instanceof ConflictError));
});

test("each track's store uses its own route, and saving one leaves the other's document alone", async () => {
  const calls = [];
  const docs = { "/api/progress/aws": { schema_version: 1, revision: 7 }, "/api/progress/snowpro": { schema_version: 1, revision: 0 } };
  globalThis.fetch = async (url, init = {}) => {
    calls.push([init.method ?? "GET", url]);
    const body = init.method === "PUT" ? { ...JSON.parse(init.body), revision: JSON.parse(init.body).revision + 1 } : docs[url];
    return { ok: true, status: 200, statusText: "200", json: async () => body };
  };
  const aws = createStore("aws");
  const snowpro = createStore("snowpro");
  await aws.load();
  await snowpro.load();
  await snowpro.save({ ...snowpro.getProgress(), answered: 1 });
  assert.equal(snowpro.getProgress().revision, 1);
  assert.deepEqual(aws.getProgress(), { schema_version: 1, revision: 7 });
  assert.deepEqual(calls, [
    ["GET", "/api/progress/aws"],
    ["GET", "/api/progress/snowpro"],
    ["PUT", "/api/progress/snowpro"],
  ]);
});
