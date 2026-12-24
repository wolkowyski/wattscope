// The sums of the history and their cost. Run it with `node --test web/history/ledger.test.js`.
const { test } = require("node:test");
const assert = require("node:assert");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

process.env.TZ = "America/New_York"; // the clocks change there, so days of 23 and 25 hours show up
const Ledger = new Function(`${readFileSync(join(__dirname, "ledger.js"), "utf8")}; return Ledger;`)();
const { DAY, startOf, pricing, dayPrice, reprice, within, put, sum, byProgram, marks, move, project, habits } = Ledger;
const FREE = { price: 0, old: [] };
/** An hour with only what the sensors measured, all of it from the CPU. */
const hour = (t, wh) => [t, wh, 0, 0, 0, wh, 0, 0, 0, 3600, 0, 0];

test("each day costs what a kWh cost then", () => {
  const rates = {
      price: 120,
      old: [
        ["2026-12-01", 100],
        ["2026-10-01", 80],
      ],
    },
    priceAt = pricing(rates); // in any order
  assert.equal(priceAt(startOf("2026-09-30")), 80);
  assert.equal(priceAt(startOf("2026-10-01")), 100);
  assert.equal(priceAt(startOf("2026-12-01") - 1), 100);
  assert.equal(priceAt(startOf("2026-12-01")), 120);
  const { cost } = sum(
    ["2026-09-30", "2026-11-05", "2026-12-24"].map((day) => hour(startOf(day), 1000)),
    rates,
  );
  assert.deepEqual([cost.measured, cost.parts[0]], [300, 300]);
});

test("a new price leaves what was already used with the former one", () => {
  const today = "2026-12-22",
    first = { price: 100, old: [["2026-10-01", 80]] };
  const raised = reprice(first, { price: 120 }, today);
  assert.deepEqual(raised, {
    price: 120,
    old: [
      ["2026-10-01", 80],
      [today, 100],
    ],
  });
  // Correcting it on the same day is not another change, and going back undoes it.
  assert.deepEqual(reprice(raised, { price: 125 }, today), { price: 125, old: raised.old });
  assert.deepEqual(reprice(raised, { price: 100 }, today), first);
  // The first one is valid for everything that was used before.
  assert.deepEqual(reprice({ price: 0, old: [] }, { price: 90 }, today), { price: 90, old: [] });
  // While the field is empty nothing is forgotten.
  assert.deepEqual(reprice(raised, { price: 0 }, today), { price: 0, old: raised.old });
  // The hours of the former one go with it.
  const banded = reprice({ price: 100, bands: "18-23:150", old: [] }, { price: 100, bands: "" }, today);
  assert.deepEqual(banded, { price: 100, bands: "", old: [[today, 100, "18-23:150"]] });
});

test("some hours can cost something else", () => {
  const monday = startOf("2026-06-01"),
    saturday = monday + 5 * DAY,
    at = (day, h) => day + h * 3600;
  const rates = { price: 100, bands: "18-23w:150,23-6:80", old: [["2026-05-31", 40, "0-12:10"]] },
    priceAt = pricing(rates);
  assert.deepEqual(
    [12, 18, 22, 23, 3].map((h) => priceAt(at(monday, h))),
    [100, 150, 150, 80, 80],
  );
  assert.deepEqual([priceAt(at(saturday, 20)), priceAt(at(saturday, 2))], [100, 80]);
  assert.deepEqual(
    [3, 15].map((h) => priceAt(at(startOf("2026-05-30"), h))),
    [10, 40],
  );
  // 7 hours at 80, 5 at 150 and 12 at 100.
  assert.equal(dayPrice(rates, monday), (7 * 80 + 5 * 150 + 12 * 100) / 24);
  // A month that is only used at night ends at the price of the night.
  const nights = Array.from({ length: 5 }, (_, d) => hour(at(monday + d * DAY, 1), 1000));
  const { measured, cost } = project(nights, { ...rates, old: [] }, monday, monday + 30 * DAY, monday + 5 * DAY);
  assert.equal(Math.round((cost.measured / measured) * 1000), 80);
});

test("the estimate of the outlet covers the whole time or it is only a minimum", () => {
  const whole = [0, 92, 92, 120, 150, 40, 50, 2, 20];
  const { least, most, total, estimated } = sum([whole, whole], FREE);
  assert.deepEqual([least, most, total, estimated], [240, 300, 270, true]);
  const partly = sum([whole, hour(3600, 100)], FREE);
  assert.deepEqual([partly.measured, partly.least, partly.most], [192, 220, null]);
  assert.equal(sum([], FREE).estimated, false);
});

test("each hour is shared out whole, whoever measured it", () => {
  const shares = (row) => sum([row], FREE).parts;
  // The rest of the estimate goes with the supply; half of the hour without it keeps what is known.
  assert.deepEqual(shares([0, 92, 92, 120, 150, 40, 50, 2, 20]), [40, 50, 2, 43, 0]);
  assert.deepEqual(shares([0, 92, 46, 60, 75, 40, 50, 2, 20]), [40, 50, 2, 31.5, 0]);
  // A smart plug sees the rest too, and then nothing is estimated.
  const plug = [0, 135, 135, 135, 135, 40, 50, 2, 43];
  assert.deepEqual(shares(plug), [40, 50, 2, 43, 0]);
  assert.equal(sum([plug], FREE).exact, true);
  // A processor without a meter: 30 Wh that are only in the estimate.
  assert.deepEqual(shares([0, 50, 50, 90, 130, 30, 50, 0, 10]), [30, 50, 0, 30, 0]);
  const blind = sum([[0, 0, 0, 30, 50, 20, 0, 1, 10]], FREE);
  assert.deepEqual(
    [blind.parts, blind.total, blind.estimated, blind.exact, blind.most],
    [[20, 0, 1, 19, 0], 40, true, false, 50],
  );
  // The first versions only knew the total.
  assert.deepEqual(shares([0, 92, 0, 0, 0, 0, 0, 0, 0]), [0, 0, 0, 0, 92]);
});

test("the degrees of a period weigh by how long they were known", () => {
  const warm = (t, ...degrees) => [...hour(t, 10), ...degrees];
  const { heat } = sum(
    [warm(0, 40, 3600, 55, null, 0, null), warm(3600, 70, 1800, 81, null, 0, null), hour(7200, 10)],
    FREE,
  );
  assert.deepEqual(heat, [{ average: 50, highest: 81 }, null]);
});

test("each program adds up its hours, at the price of each one", () => {
  const rates = { price: 200, old: [["2026-12-02", 100]] },
    before = startOf("2026-12-01"),
    after = startOf("2026-12-02");
  const all = byProgram(
    [
      [before, 1, 3600, 400, 400, 460, 500, 480, 50, 250],
      [after, 1, 1800, 200, 200, 230, 250, 450, 25, 125, 320, 1500],
      [after, 2, 0, 0, 0, 0, 0, 0, 5, 0],
      [after, 0, 0, 0, 0, 0, 0, 0, 30, 20],
    ],
    rates,
  );
  const game = all.get(1);
  assert.deepEqual([game.front, game.top, game.own, game.ownCost], [5400, 480, [75, 375], 60]);
  assert.deepEqual([game.ownTop, game.worked, game.workedWh], [320, 1500, 150]); // only the second one says it
  assert.deepEqual([game.all.measured, game.all.least, game.all.most, game.all.on], [600, 690, 750, 5400]);
  assert.deepEqual([game.all.cost.measured, all.get(2).front, all.get(2).ownCost], [80, 0, 1]);
});

test("the hours stay in order and each period takes its own", () => {
  const hours = [];
  for (const t of [7200, 0, 3600]) put(hours, hour(t, 1));
  put(hours, hour(3600, 5)); // the one that is still being added up
  assert.deepEqual(
    hours.map(([t, wh]) => [t, wh]),
    [
      [0, 1],
      [3600, 5],
      [7200, 1],
    ],
  );
  assert.equal(sum(within(hours, 3600, 7200), FREE).measured, 5);
});

test("a period has the days and the hours that the calendar says", () => {
  const length = (kind, day) => marks(kind, new Date(`${day}T15:00`)).length - 1;
  assert.deepEqual(
    [length("day", "2026-12-22"), length("day", "2026-03-08"), length("day", "2026-11-01")],
    [24, 23, 25],
  );
  assert.deepEqual(
    [length("month", "2026-02-10"), length("month", "2028-02-10"), length("year", "2026-05-05")],
    [28, 29, 12],
  );
  // A week begins on Monday, also when it is seen from a Sunday.
  for (const day of ["2026-12-21", "2026-12-27"])
    assert.equal(marks("week", new Date(`${day}T12:00`))[0], startOf("2026-12-21"));
  assert.equal(marks("month", new Date(2026, 2, 5)).at(-1), startOf("2026-04-01"));
  // Going back from the 31st does not skip a month.
  assert.equal(Ledger.dayOf(move("month", new Date(2026, 2, 31), -1)), "2026-02-28");
  assert.equal(Ledger.dayOf(move("week", new Date(2026, 0, 3), -1)), "2025-12-27");
});

test("the end of a month follows the days so far, at the price of today", () => {
  const from = startOf("2026-06-01"),
    to = startOf("2026-07-01"),
    rates = { price: 200, old: [["2026-06-03", 100]] };
  const hours = Array.from({ length: 10 * 24 }, (_, i) => hour(from + i * 3600, 1000 / 24)); // 1 kWh per day
  const { measured, cost } = project(hours, rates, from, to, from + 10 * DAY);
  assert.deepEqual([measured, cost.measured].map(Math.round), [30000, 2 * 100 + 28 * 200]);
  // If wattscope was not there from the first day, what came before is not made up.
  const late = project(hours.slice(5 * 24), rates, from, to, from + 10 * DAY);
  assert.equal(Math.round(late.measured), 25000);
  assert.equal(project(hours, rates, from, to, from + DAY), null);
  assert.equal(project(hours, rates, from, to, to), null);
});

test("the habits are averages, and an hour that never came has none", () => {
  const monday = startOf("2026-06-01"),
    hours = [hour(monday, 100), hour(monday + 7 * DAY, 50)];
  const week = habits(hours, 0, monday + 8 * DAY);
  assert.deepEqual([week[0][0], week[0][1], week[6][23]], [75, 0, 0]);
  assert.equal(habits(hours, monday + 7 * DAY, monday + 8 * DAY)[1][0], null);
});

test("two whiles are compared by the hour that the PC was on, and not by how long they were", () => {
  // 100 W for a while, off for the rest of the day, and the same with 80 W for three days.
  const day = (from, w, on) =>
    Array.from({ length: on }, (_, h) => [from + h * 3600, w, 0, 0, 0, w, 0, 0, 0, 3600, 0, 0]);
  const hours = [...day(0, 100, 10), ...day(DAY, 80, 5), ...day(2 * DAY, 80, 5), ...day(3 * DAY, 80, 5)];
  const [a, b] = [Ledger.profile(hours, 0, DAY, FREE), Ledger.profile(hours, DAY, 4 * DAY, FREE)];
  assert.deepEqual([a.watts, a.days, a.all.total / a.days], [100, 1, 1000]);
  assert.deepEqual([b.watts, b.days, b.all.total / b.days, b.parts[0], b.calm], [80, 3, 400, 80, 80]);
  const empty = Ledger.profile(hours, 5 * DAY, 6 * DAY, FREE);
  assert.deepEqual([empty.watts, empty.calm, empty.all.total], [null, null, 0]);
});

test("a part is colder only if it was with the same work", () => {
  const at = (t, watts, degrees, on = 3600) => [
    t,
    (watts * on) / 3600,
    0,
    0,
    0,
    (watts * on) / 3600,
    0,
    0,
    0,
    on,
    0,
    0,
    degrees,
    on,
    degrees,
    null,
    0,
    null,
  ];
  const before = [at(0, 42, 60), at(3600, 95, 80)],
    after = [at(DAY, 45, 54, 1800), at(DAY + 3600, 98, 74), at(DAY + 7200, 150, 90)]; // it also worked harder
  const { degrees, seconds } = Ledger.sameWork(before, after, 0);
  assert.deepEqual([Math.round(degrees * 10) / 10, seconds], [-6, 5400]);
  assert.equal(Ledger.sameWork(before, [at(DAY, 150, 90)], 0), null, "it never worked like before");
  assert.equal(Ledger.sameWork(before, after, 1), null, "the video card has no thermometer");
});

test("what the PC would have slept through begins when the wait is over", () => {
  // Left on for 50 minutes in one hour and for half of the next one, counted from the tenth minute; and once for 5.
  const piece = (t, on, wh) => [t, wh, wh, wh * 1.5, wh * 2, wh, 0, 0, 0, on, on, wh, 60, on, 61, null, 0, null];
  const times = [[piece(600, 3000, 100), piece(3600, 1800, 60)], [piece(DAY, 300, 10)]];
  const whole = sum(Ledger.slept(times, 600), FREE);
  assert.deepEqual([whole.on, whole.measured, whole.least, whole.most], [5100, 170, 255, 340]);
  const half = Ledger.slept(times, 600 + 1500);
  assert.deepEqual(
    half.map((hour) => [hour[0], hour[9], hour[1]]),
    [
      [2100, 1500, 50],
      [3600, 1800, 60],
    ],
  );
  assert.deepEqual(half[0].slice(12), [60, 3000, 61, null, 0, null], "the degrees stay as they were");
  assert.equal(Ledger.slept(times, 600 + 3000).length, 1);
  assert.deepEqual(Ledger.slept(times, 7200), []);
});

test("the share of a bill takes the days that are missing for equal to the others", () => {
  const first = startOf("2026-11-10"),
    hours = Array.from({ length: 10 * 24 }, (_, h) => hour(first + h * 3600, 50)),
    now = first + 60 * DAY,
    rates = { price: 100, old: [] };
  const all = Ledger.billed(hours, rates, "2026-11-11", "2026-11-14", now);
  assert.deepEqual(
    [all.days, all.share, all.known.total, all.whole.total, all.whole.cost.measured],
    [4, 1, 4800, 4800, 480],
  );
  // It began ten days before, and the clocks changed meanwhile.
  const half = Ledger.billed(hours.slice(5 * 24), rates, "2026-10-31", "2026-11-19", first + 10 * DAY);
  assert.deepEqual([half.days, half.known.total], [20, 6000]);
  assert.ok(Math.abs(half.whole.total - 24000) < 60, String(half.whole.total));
  // It is still going on, it is from before the history, and only some hours are known.
  assert.equal(Ledger.billed(hours, rates, "2026-11-19", "2026-12-30", first + 9.5 * DAY), null);
  assert.equal(Ledger.billed(hours, rates, "2026-09-01", "2026-10-31", now), null);
  assert.equal(Ledger.billed([], rates, "2026-09-01", "2026-10-31", now), null);
});
