// What could be saved, by the hours of the history.
// Run it with `node --test web/history/saving.test.js`: it needs nothing installed.
const { test } = require("node:test");
const assert = require("node:assert");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

const read = (name) => readFileSync(join(__dirname, name), "utf8");
const Saving = new Function(`${read("ledger.js")}${read("saving.js")}; return Saving;`)();
const START = new Date(2026, 11, 7).getTime() / 1000; // a Monday, at midnight
/** An hour of the history with the watt-hours of its video card and the seconds that the PC was on. */
const hour = (h, gpu, on = 3600, all = gpu) => [START + h * 3600, all, 0, 0, 0, 0, gpu, 0, 0, on];

test("a limit only counts for the hours that went over it", () => {
  const hours = [hour(0, 300), hour(1, 100), hour(2, 300, 1800), hour(3, 50, 0)];
  // In half an hour, 300 Wh are 600 W: 200 W of limit would have left 100 Wh.
  assert.deepEqual(Saving.limited(hours, 200), [
    [hours[0][0], 100],
    [hours[2][0], 200],
  ]);
  assert.deepEqual(Saving.limited(hours, 700), []);
});

test("a program only counts while it is not the window in use", () => {
  const row = (place, front, wh, worked) => [START, place, front, 0, 0, 0, 0, 0, wh / 2, wh / 2, 0, worked];
  const found = Saving.behind([row(1, 0, 10, 3600), row(2, 900, 40, 3600), row(3, 3600, 90, 3600), row(4, 10, 9, 0)]);
  assert.deepEqual(
    found.map(([place, list]) => [place, list[0][1]]),
    [
      [2, 30],
      [1, 10],
    ],
  );
});

test("each saving costs what the kWh cost at that moment", () => {
  const rates = { price: 100, bands: "18-24:300", old: [] };
  const { wh, cost } = Saving.worth(
    [
      [START, 1000],
      [START + 20 * 3600, 500],
    ],
    rates,
  );
  assert.deepEqual([wh, cost], [1500, 250]);
});

test("moving the use to another hour only saves with more than one price", () => {
  const hours = [hour(10, 1000), hour(20, 500)];
  assert.equal(Saving.moved(hours, { price: 100, bands: "18-24:300", old: [] }, START), 100);
  assert.equal(Saving.moved(hours, { price: 100, bands: "", old: [] }, START), 0);
});
