// Changing the language replaces what is inside the element, so the English text has to bring back
// every element that it replaces. An icon lost that way stopped the animations of the page.
// And the scripts travel as one, so a name used twice would silently take the place of the other.
// Run it with `node --test web/page.test.js`: it needs nothing installed.
const { test } = require("node:test");
const assert = require("node:assert");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { Script } = require("node:vm");

test("the English texts keep the elements of the Spanish ones", () => {
  const html = readFileSync(join(__dirname, "index.html"), "utf8"),
    tags = (text) => text.match(/<[a-z]\w*/g) ?? [];
  const texts = [
    ...html.matchAll(/<(\w+)(?: [\w-]+(?:="[^"]*")?)*? data-en="([^"]*)"(?: [\w-]+(?:="[^"]*")?)*>(.*?)<\/\1>/gs),
  ];
  assert.equal(texts.length, html.match(/ data-en="/g).length, "every text is read");
  for (const [, , english, spanish] of texts) assert.deepEqual(tags(english), tags(spanish), english);
});

test("each version tells what is new in both languages", () => {
  const read = (name) => readFileSync(join(__dirname, "..", name), "utf8").replaceAll("\r\n", "\n");
  /** The versions, each one with how many points it tells. */
  const told = (text) =>
    text
      .split(/^## /m)
      .slice(1)
      .map((part) => [part.split("\n", 1)[0], part.match(/^- /gm)?.length]);
  const [spanish, english] = ["CHANGELOG.md", "CHANGELOG.en.md"].map((name) => told(read(name)));
  assert.deepEqual(english, spanish);
  assert.equal(
    spanish[0][0],
    read("Cargo.toml").match(/^version = "(.+)"/m)[1],
    "the latest one is the one of the program",
  );
});

test("no two scripts give the same name to different things", () => {
  const read = (name) => readFileSync(join(__dirname, name), "utf8");
  const program = read("../src/page/http.rs"),
    listed = program.slice(program.indexOf("const APP_JS"), program.indexOf("const STYLE"));
  const scripts = [...listed.matchAll(/^ {4}include_str!\("..\/..\/web\/(\w+\/\w+\.js)"\)/gm)].map(([, name]) => name);
  assert.ok(scripts.length > 10);
  const names = scripts.flatMap((name) =>
    [...read(name).matchAll(/^(?:async )?(?:function|const|let|class) (\w+)/gm)].map(([, given]) => given),
  );
  assert.deepEqual(
    names.filter((name, i) => names.indexOf(name) !== i),
    [],
  );
  new Script(scripts.map(read).join("")); // throws at any other name that is there twice
});
