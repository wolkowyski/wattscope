// What another part would ask of the supply. Run it with `node --test web/setup/gear.test.js`.
const { test } = require("node:test");
const assert = require("node:assert");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

const Gear = new Function(`${readFileSync(join(__dirname, "gear.js"), "utf8")}; return Gear;`)();

test("a part is found inside the name that Windows gives it, and not a shorter one", () => {
  assert.deepEqual(Gear.named(Gear.CARDS, "NVIDIA GeForce RTX 4070 Ti SUPER"), ["RTX 4070 Ti SUPER", [285, 700]]);
  assert.equal(Gear.named(Gear.CARDS, "NVIDIA GeForce RTX 4070")[0], "RTX 4070");
  assert.equal(Gear.named(Gear.CARDS, "AMD Radeon RX 7900 XTX")[0], "RX 7900 XTX");
  assert.deepEqual(Gear.named(Gear.CHIPS, "AMD Ryzen 5 7600 6-Core Processor"), ["Ryzen 5 7600", 88]);
  assert.deepEqual(Gear.named(Gear.CHIPS, "13th Gen Intel(R) Core(TM) i7-13700K"), ["Core i7-13700K", 253]);
  assert.equal(Gear.named(Gear.CARDS, null), null);
});

test("AMD lets its processors use 1.35 times their TDP, but for the 5600X", () => {
  const all = Object.assign({}, ...Object.values(Gear.CHIPS));
  assert.deepEqual(
    [all["Ryzen 9 9950X"], all["Ryzen 7 9800X3D"], all["Ryzen 5 5600X"], all["Core i9-14900K"]],
    [230, 162, 76, 253],
  );
});

test("a supply stands what fits in it, and the maker of the card has a word too", () => {
  const level = (...all) => Gear.verdict(...all).level;
  assert.deepEqual(
    [level(500, 1000), level(850, 1000), level(950, 1000), level(1001, 1000)],
    ["fine", "close", "tight", "none"],
  );
  assert.equal(level(500, 750, 850), "close");
  assert.deepEqual(Gear.verdict(600, 750), { share: 0.8, level: "fine", room: 150 });
});

test("a month changes with what the parts can use, if they work as hard and as long", () => {
  assert.equal(Gear.added({ month: 10_000, before: 200, after: 300, keeps: 1 }), 5000);
  assert.equal(Gear.added({ month: 9000, before: 300, after: 200, keeps: 0.9 }).toFixed(3), "-3333.333");
  assert.equal(Gear.added({ average: 5, hours: 300 }), 1500);
  assert.equal(
    Gear.added({ month: 9000, before: 0, after: 200 }),
    0,
    "without knowing the old one there is nothing to go by",
  );
});
