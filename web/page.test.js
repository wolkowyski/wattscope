// Changing the language replaces what is inside the element, so the English text has to bring back
// every element that it replaces. An icon lost that way stopped the animations of the page.
// Run it with `node --test web/page.test.js`: it needs nothing installed.
const { test } = require("node:test");
const assert = require("node:assert");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

test("the English texts keep the elements of the Spanish ones", () => {
  const html = readFileSync(join(__dirname, "index.html"), "utf8"), tags = (text) => text.match(/<[a-z]\w*/g) ?? [];
  const texts = [...html.matchAll(/<(\w+)(?: [\w-]+(?:="[^"]*")?)*? data-en="([^"]*)"(?: [\w-]+(?:="[^"]*")?)*>(.*?)<\/\1>/gs)];
  assert.equal(texts.length, html.match(/ data-en="/g).length, "every text is read");
  for (const [, , english, spanish] of texts) assert.deepEqual(tags(english), tags(spanish), english);
});
