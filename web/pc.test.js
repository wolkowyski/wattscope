// No part of the drawing may go through another one, whatever PC the user builds.
// Run it with `node --test web/pc.test.js`: it needs nothing installed.
const { test } = require("node:test");
const assert = require("node:assert");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

const Pc3d = new Function(`${readFileSync(join(__dirname, "pc.js"), "utf8")}; return Pc3d;`)();
const TOUCH = 0.6; // millimetres that two parts may share where they rest on each other

const PC = { box: "mid", board: "atx", water: false, radiator: "top", ram: [1, 3, 0, 2], gpus: ["RTX 3090"], disks: ["SSD NVMe", "SSD NVMe", "HDD", "SSD SATA", "USB"], psu: "1000 W", cores: 8, fans: [] };
/** Every wall with all the fans that it can hold. */
const full = (pc) => {
  const { room } = Pc3d.layout(pc);
  return { ...pc, fans: Object.entries(room).map(([place, count]) => ({ place, count, lit: true })) };
};
const boxesOf = (piece) => piece.bounds ?? piece.solid?.boxes ?? [];
const across = (a, b) => [0, 1, 2].every((k) => Math.min(a[k + 3], b[k + 3]) - Math.max(a[k], b[k]) > TOUCH);

function clashes(pc) {
  const pieces = Pc3d.layout(pc).pieces, found = new Set();
  pieces.forEach((p, i) => {
    for (const q of pieces.slice(i + 1)) {
      if (p.key === q.key && p.key !== "fans") continue; // a part and its own cable, label or fan
      if (boxesOf(p).some((a) => boxesOf(q).some((b) => across(a, b)))) found.add(`${p.key ?? "case"}${p.place ? ` ${p.place}` : ""} with ${q.key ?? "case"}${q.place ? ` ${q.place}` : ""}`);
    }
  });
  return [...found];
}

for (const box of ["mid", "full", "dual", "mini"]) for (const board of box === "mini" ? ["itx"] : ["atx", "matx", "itx"]) {
  test(`${box} case, ${board} board: nothing goes through anything`, () => {
    const problems = [];
    // One card of each thickness, lying and upright, and two of them.
    const cards = [...["2", "", "4"].flatMap((thick) => [false, true].map((upright) => ({ gpus: ["A"], thick, upright }))), { gpus: ["A", "B"], thick: "4" }, { gpus: ["A", "B"] }];
    for (const radiator of [null, ...Pc3d.radiators(box)]) for (const card of cards) {
      const pc = { ...PC, box, board, strips: true, ...card, water: !!radiator, radiator: radiator ?? "top" };
      for (const [name, one] of [["full", full(pc)], ["empty", pc]]) for (const clash of clashes(one)) problems.push(`${radiator ?? "air"}, ${card.gpus.length} of ${card.thick || 3} slots${card.upright ? " upright" : ""}, ${name}: ${clash}`);
    }
    assert.deepEqual(problems, []);
  });
}

test("the fans that do not fit are counted, and none is lost", () => {
  const fans = [{ place: "front", count: 9 }, { place: "rear", count: 1 }];
  for (const box of ["mid", "dual"]) {
    const { pieces, missing, room, free } = Pc3d.layout({ ...PC, box, water: true, radiator: "front", fans });
    const drawn = pieces.filter((p) => p.mesh === "frame").length;
    assert.equal(drawn + missing, 10);
    assert.equal(drawn + free.length, Object.values(room).reduce((a, b) => a + b));
  }
});

test("a laptop is drawn with what it has", () => {
  const { pieces } = Pc3d.layout({ ...PC, portable: true, gpus: [], ram: [0], disks: ["SSD NVMe"] });
  const keys = new Set(pieces.map((p) => p.key).filter(Boolean));
  assert.deepEqual([...keys].sort(), ["battery", "board", "cpu", "disks", "fans", "psu", "ram"]);
});
