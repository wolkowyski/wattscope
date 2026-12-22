// The sums of the history and their cost. Run it with `node --test web/ledger.test.js`.
const { test } = require("node:test");
const assert = require("node:assert");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

const Ledger = new Function(`${readFileSync(join(__dirname, "ledger.js"), "utf8")}; return Ledger;`)();
const { startOf, priceAt, reprice, sum } = Ledger;
const FREE = { price: 0, old: [] };

test("each day costs what a kWh cost then", () => {
  const rates = { price: 120, old: [["2026-12-01", 100], ["2026-10-01", 80]] }; // in any order
  assert.equal(priceAt(rates, startOf("2026-09-30")), 80);
  assert.equal(priceAt(rates, startOf("2026-10-01")), 100);
  assert.equal(priceAt(rates, startOf("2026-12-01") - 1), 100);
  assert.equal(priceAt(rates, startOf("2026-12-01")), 120);
  const day = (name) => [startOf(name), 1000, 0, 0, 0, 0, 0, 0, 0];
  assert.equal(sum([day("2026-09-30"), day("2026-11-05"), day("2026-12-24")], rates).cost.measured, 300);
});

test("a new price leaves what was already used with the former one", () => {
  const today = "2026-12-22", first = { price: 100, old: [["2026-10-01", 80]] };
  const raised = reprice(first, 120, today);
  assert.deepEqual(raised, { price: 120, old: [["2026-10-01", 80], [today, 100]] });
  // Correcting it on the same day is not another change, and going back undoes it.
  assert.deepEqual(reprice(raised, 125, today), { price: 125, old: raised.old });
  assert.deepEqual(reprice(raised, 100, today), first);
  // The first one is valid for everything that was used before.
  assert.deepEqual(reprice({ price: 0, old: [] }, 90, today), { price: 90, old: [] });
  // While the field is empty nothing is forgotten.
  assert.deepEqual(reprice(raised, 0, today), { price: 0, old: raised.old });
});

test("the estimate of the outlet covers the whole time or it is only a minimum", () => {
  const whole = [0, 100, 100, 120, 150, 40, 50, 2, 20];
  const { least, most, parts, estimated } = sum([whole, whole], FREE);
  assert.deepEqual([least, most, parts, estimated], [240, 300, [80, 100, 4, 40], true]);
  const partly = sum([whole, [3600, 100, 0, 0, 0, 0, 0, 0, 0]], FREE);
  assert.deepEqual([partly.measured, partly.least, partly.most], [200, 220, null]);
  assert.equal(sum([], FREE).estimated, false);
});

test("a period leaves out what is before and after it", () => {
  const hours = [0, 3600, 7200].map((t) => [t, 1, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(sum(hours, FREE, 3600, 7200).measured, 1);
});
