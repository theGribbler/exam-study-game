import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { quoteLink } from "../../app/js/engine/source-links.js";

const PAGE = "https://docs.aws.amazon.com/bedrock/latest/userguide/encryption-custom-job.html";

test("a short quote is linked whole", () => {
  assert.equal(
    quoteLink(PAGE, "AWS owned keys are free."),
    `${PAGE}#:~:text=AWS%20owned%20keys%20are%20free.`,
  );
});

test("a long quote is linked by its first and last five words", () => {
  assert.equal(
    quoteLink(PAGE, "Amazon Bedrock automatically enables encryption at rest using AWS owned keys at no charge."),
    `${PAGE}#:~:text=Amazon%20Bedrock%20automatically%20enables%20encryption,owned%20keys%20at%20no%20charge.`,
  );
});

test("ten words are linked whole and eleven by range", () => {
  const ten = "one two three four five six seven eight nine ten";
  assert.equal(quoteLink(PAGE, ten), `${PAGE}#:~:text=one%20two%20three%20four%20five%20six%20seven%20eight%20nine%20ten`);
  assert.equal(quoteLink(PAGE, `${ten} eleven`), `${PAGE}#:~:text=one%20two%20three%20four%20five,seven%20eight%20nine%20ten%20eleven`);
});

test("hyphens, commas, ampersands, dashes and percent signs are encoded", () => {
  assert.equal(
    quoteLink(PAGE, "Pay-as-you-go, A & B – 50% off"),
    `${PAGE}#:~:text=Pay%2Das%2Dyou%2Dgo%2C%20A%20%26%20B%20%E2%80%93%2050%25%20off`,
  );
});

test("a curly apostrophe stays curly so it matches the page", () => {
  assert.equal(quoteLink(PAGE, "you don’t pay"), `${PAGE}#:~:text=you%20don%E2%80%99t%20pay`);
});

test("a missing or blank quote leaves the link unchanged", () => {
  assert.equal(quoteLink(PAGE, undefined), PAGE);
  assert.equal(quoteLink(PAGE, ""), PAGE);
  assert.equal(quoteLink(PAGE, "   "), PAGE);
});

test("a link that already has a fragment keeps it", () => {
  assert.equal(quoteLink(`${PAGE}#encryption-monitor-key`, "short quote"), `${PAGE}#encryption-monitor-key:~:text=short%20quote`);
});

test("every evidence quote in the bank produces a well-formed link", () => {
  const content = new URL("../../content/", import.meta.url);
  const { tracks } = JSON.parse(readFileSync(new URL("tracks.json", content), "utf8"));
  const pairs = [];
  for (const track of tracks) {
    const dir = new URL(`${track.content}/items/`, content);
    if (!existsSync(dir)) continue;
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
      for (const item of JSON.parse(readFileSync(new URL(file, dir), "utf8")).items) {
        pairs.push([item.source_url, item.evidence]);
        for (const extra of item.extra_sources ?? []) pairs.push([extra.url, extra.evidence]);
      }
    }
  }
  assert.ok(pairs.length > 700);
  for (const [url, quote] of pairs) {
    const link = quoteLink(url, quote);
    const prefix = `${url}${url.includes("#") ? "" : "#"}:~:text=`; // SnowPro links name a section
    assert.ok(link.startsWith(prefix), link);
    const directive = link.slice(prefix.length);
    assert.doesNotMatch(directive, /[-&\s]/, link);
    assert.ok((directive.match(/,/g) ?? []).length <= 1, link);
  }
});
