// No part of the drawing may go through another one, whatever PC the user builds.
// Run it with `node --test web/drawing/models.test.js`: it needs nothing installed.
const { test } = require("node:test");
const assert = require("node:assert");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

const Pc3d = new Function(
  `${["solid", "details", "models", "light", "render"].map((name) => readFileSync(join(__dirname, `${name}.js`), "utf8")).join("")}; return Pc3d;`,
)();
const TOUCH = 0.6; // millimetres that two parts may share where they rest on each other

const PC = {
  box: "mid",
  board: "atx",
  water: false,
  radiator: "top",
  ram: [1, 3, 0, 2],
  gpus: ["RTX 3090"],
  disks: ["SSD NVMe", "SSD NVMe", "HDD", "SSD SATA", "USB"],
  psu: "1000 W",
  cores: Array(8).fill(false),
  fans: [],
};
/** Every wall with all the fans that it can hold. */
const full = (pc, { room }) => ({
  ...pc,
  fans: Object.entries(room).map(([place, count]) => ({ place, count, lit: true })),
});
const boxesOf = (piece) => piece.bounds ?? piece.solid?.boxes ?? [];
const across = (a, b) => [0, 1, 2].every((k) => Math.min(a[k + 3], b[k + 3]) - Math.max(a[k], b[k]) > TOUCH);

function clashes(layout) {
  const pieces = layout.pieces.filter((p) => boxesOf(p).length),
    found = new Set();
  const around = pieces.map((p) =>
    [0, 1, 2, 3, 4, 5].map((k) =>
      boxesOf(p).reduce((edge, b) => Math[k < 3 ? "min" : "max"](edge, b[k]), k < 3 ? Infinity : -Infinity),
    ),
  );
  pieces.forEach((p, i) => {
    for (let j = i + 1; j < pieces.length; j++) {
      const q = pieces[j];
      if (p.key === q.key && p.key !== "fans") continue; // a part and its own cable, label or fan
      if (!across(around[i], around[j])) continue;
      const near = boxesOf(q).filter((b) => across(around[i], b)); // most of what they have is far from the other one
      if (near.length && boxesOf(p).some((a) => across(a, around[j]) && near.some((b) => across(a, b))))
        found.add(
          `${p.key ?? "case"}${p.place ? ` ${p.place}` : ""} with ${q.key ?? "case"}${q.place ? ` ${q.place}` : ""}`,
        );
    }
  });
  return [...found];
}

/** What a case measures outside, `[depth, height, width]`: the usual one, and from the smallest to the biggest that are drawn. */
const SIZES = {
  mid: [undefined, [390, 440, 200], [463, 474, 230]],
  full: [undefined, [720, 698, 380]],
  dual: [undefined, [400, 384, 250], [456, 462, 292], [600, 580, 390]],
  mini: [undefined],
};
for (const box in SIZES)
  for (const size of SIZES[box])
    for (const board of box === "mini" ? ["itx"] : size ? ["atx"] : ["atx", "matx", "itx"]) {
      test(`${box} case${size ? ` of ${size.join("x")}` : ""}, ${board} board: nothing goes through anything`, () => {
        const problems = [];
        // One card of each thickness and length, lying and upright, and two of them. In the other sizes, only the smallest and the biggest.
        const cards = [
          ...(size
            ? [
                [1, 2],
                [3, 4, 360],
              ]
            : [
                [1, 2],
                [2, 2],
                [2, 3],
                [3, 3],
                [3, 4, 360],
              ]
          ).flatMap(([fans, thick, long]) =>
            [false, true].map((upright) => ({ gpus: ["A"], cards: [{ fans, thick, long }], upright })),
          ),
          ...(size ? [4] : [3, 4]).map((thick) => ({
            gpus: ["A", "B"],
            cards: [
              { fans: 3, thick },
              { fans: 2, thick },
            ],
          })),
        ];
        for (const radiator of [null, ...Pc3d.shape(box, size).radiators])
          for (const card of cards) {
            const pc = {
              ...PC,
              box,
              size,
              board,
              strips: true,
              glow: "fans",
              ...card,
              water: !!radiator,
              radiator: radiator ?? "top",
            };
            const empty = Pc3d.layout(pc);
            for (const [name, one] of [
              ["full", Pc3d.layout(full(pc, empty))],
              ["empty", empty],
            ])
              for (const clash of clashes(one))
                problems.push(
                  `${radiator ?? "air"}, ${card.gpus.length} of ${card.cards[0].thick} slots and ${card.cards[0].fans} fans${card.upright ? " upright" : ""}, ${name}: ${clash}`,
                );
          }
        assert.deepEqual(problems, []);
      });
    }

test("nothing goes through anything in any of the models that are known", () => {
  const list = readFileSync(join(__dirname, "cases.js"), "utf8").match(/const CASE_MODELS = (\{[\s\S]*?\n\});/)[1],
    problems = [];
  for (const [kind, all] of Object.entries(new Function(`return ${list}`)()))
    for (const [name, size] of Object.entries(all))
      if (size) {
        const box = kind || "mid",
          pc = {
            ...PC,
            box,
            size,
            water: true,
            radiator: "side",
            cards: [{ fans: 3, thick: 4, long: 400 }],
            strips: true,
          },
          made = Pc3d.layout(full(pc, Pc3d.layout(pc)));
        for (const clash of clashes(made)) problems.push(`${name}: ${clash}`);
        // From outside it is as the maker says, unless it is smaller than what it has to hold.
        Pc3d.shape(box, size).outside.forEach((mm, k) => {
          if (mm < size[k] - 1) problems.push(`${name}: ${mm} mm instead of ${size[k]}`);
        });
      }
  assert.deepEqual(problems, []);
});

test("the fans that do not fit are counted, and none is lost", () => {
  const fans = [
    { place: "front", count: 9 },
    { place: "rear", count: 1 },
  ];
  for (const box of ["mid", "dual"]) {
    const { pieces, missing, room, free } = Pc3d.layout({ ...PC, box, water: true, radiator: "front", fans });
    const drawn = pieces.filter((p) => p.key === "fans" && p.mesh === "frame").length;
    assert.equal(drawn + missing, 10);
    assert.equal(
      drawn + free.length,
      Object.values(room).reduce((a, b) => a + b),
    );
  }
});

test("each USB stick has a port under it", () => {
  for (const box of ["mid", "full", "dual", "mini"])
    for (const sticks of [1, 3, 5, 9]) {
      const { pieces } = Pc3d.layout({ ...PC, box, disks: Array(sticks).fill("USB") });
      const shell = pieces.filter((p) => p.shell).flatMap(boxesOf),
        drawn = pieces.filter((p) => p.key === "disks");
      assert.equal(drawn.length, Math.min(sticks, 5));
      for (const stick of drawn) {
        const [x, y, z, X, , Z] = boxesOf(stick)[0]; // its connector
        assert(
          shell.some((b) => b[0] < x && b[3] > X && b[2] < z && b[5] > Z && Math.abs(b[4] - y) < TOUCH),
          `${box}, ${sticks}: a stick on nothing`,
        );
      }
    }
});

test("in a fish tank the supply is behind the motherboard, away from the radiator of the side", () => {
  const { pieces } = Pc3d.layout({ ...PC, box: "dual", water: true, radiator: "side" }),
    across = (key) => {
      const all = pieces.filter((p) => p.key === key && p.pin).flatMap(boxesOf);
      return [Math.min(...all.map((b) => b[0])), Math.max(...all.map((b) => b[3]))];
    };
  const [, end] = across("psu"),
    [, board] = across("board");
  assert(end < board, "it ends before the motherboard does");
});

for (const form of ["laptop", "mini", "aio"])
  test(`${form}: nothing goes through anything`, () => {
    const mixed = [...Array(8).fill(false), ...Array(16).fill(true)]; // an i9-13980HX
    for (const desk of [null, ["A", "B"]])
      assert.deepEqual(
        clashes(Pc3d.layout({ ...PC, form, desk, cores: mixed, fans: [{ place: "front", count: 1 }] })),
        [],
      );
  });

test("the desk goes beside any PC, with as many monitors as there are", () => {
  for (const box of ["mid", "full", "dual", "mini"])
    for (const count of [0, 1, 3, 5]) {
      const names = Array.from({ length: count }, (_, i) => `M${i}`),
        made = Pc3d.layout({ ...PC, box, desk: names }),
        [, [W, H, D]] = made.box;
      assert.deepEqual(clashes(made), []);
      assert.equal(made.pieces.filter((p) => p.key === "monitor" && p.solid).length, Math.min(count, 3));
      for (const p of made.pieces)
        for (const b of boxesOf(p))
          assert(b[3] <= W + 60 && b[4] <= H + 60 && b[5] <= D + 60, "the camera would leave it out");
    }
});

test("the light of the fans fills the case and does not go through what holds the motherboard", () => {
  for (const box of ["mid", "full", "dual", "mini"]) {
    const made = Pc3d.layout(full({ ...PC, box }, Pc3d.layout({ ...PC, box }))),
      beams = Pc3d.beamsOf(made.lamps),
      {
        low,
        size: [w, h],
        full: solid,
        seen,
      } = Pc3d.cellsOf(made, beams);
    assert(
      beams.length <= 8 && beams.reduce((sum, { own }) => sum + own.length, 0) === made.lamps.length,
      "every lamp counts",
    );
    const [[, , back], [W, H, D]] = made.box,
      cell = (p, size, [w, h]) => {
        const [x, y, z] = p.map((v, k) => Math.floor((v - low[k]) / size));
        return x + w * (y + h * z);
      };
    const reaching = (p) =>
      beams.reduce((sum, _, n) => sum + seen[n >> 2][cell(p, 22, [w / 2, h / 2]) * 4 + (n % 4)], 0) / 255;
    const inside = [],
      behind = [];
    for (let x = 30; x < W - 30; x += 20)
      for (let y = 130; y < H - 30; y += 20) {
        const p = [x, y, D - 30];
        if (!solid[cell(p, 11, [w, h])]) inside.push(reaching(p));
        if (back) behind.push(reaching([x, y, back / 2]));
      }
    assert(inside.reduce((a, b) => a + b) / inside.length > 1, `${box}: it is dark behind the glass`);
    if (back) assert(behind.reduce((a, b) => a + b) / behind.length < 0.7, `${box}: the light goes through the tray`);
  }
});

test("every core has its place, and the efficient ones are smaller", () => {
  for (const form of ["desktop", "laptop", "mini", "aio"])
    for (const [fast, slow] of [
      [6, 0],
      [8, 16],
      [2, 8],
      [0, 4],
      [64, 0],
    ]) {
      const { pieces } = Pc3d.layout({ ...PC, form, cores: [...Array(fast).fill(false), ...Array(slow).fill(true)] }),
        own = pieces.filter((p) => p.core != null);
      assert.deepEqual(
        own.map((p) => p.core),
        Array.from({ length: fast + slow }, (_, i) => i),
      );
      own.forEach((p, i) => {
        for (const q of own.slice(i + 1))
          assert(
            !across(
              boxesOf(p)[0].map((v) => v * 10),
              boxesOf(q)[0].map((v) => v * 10),
            ),
            `${form}, ${fast}+${slow}`,
          );
      });
      const area = (p) => {
        const size = [0, 1, 2].map((k) => boxesOf(p)[0][k + 3] - boxesOf(p)[0][k]).sort((a, b) => b - a);
        return size[0] * size[1];
      };
      if (fast && slow) assert(area(own.at(-1)) < area(own[0]) / 3);
    }
});

test("a laptop is drawn with what it has", () => {
  const { pieces } = Pc3d.layout({ ...PC, form: "laptop", gpus: [], ram: [0], disks: ["USB", "SSD NVMe"] });
  assert.deepEqual(
    pieces.filter((p) => p.key === "disks").map((p) => p.i),
    [1],
    "a USB stick is not one of its drives",
  );
  const keys = new Set(pieces.map((p) => p.key).filter(Boolean));
  assert.deepEqual([...keys].sort(), ["battery", "board", "cpu", "disks", "fans", "psu", "ram"]);
});
