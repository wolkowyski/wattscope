"use strict";
/**
 * The parts of the PC. `layout` decides what goes where, in millimetres and without drawing anything, so a test can
 * check that no part goes through another one.
 *
 * x: from the back of the case to its front. y: up. z: towards whoever looks at the open side.
 */
const Models = (() => {
  const { add, sub, cross, unit, basis, STILL, through, times, Solid } = Solids;
  const { face, chip, bit, choke, can, fingers, crumbs, toroid } = Details;

  /* ---------- cases ---------- */
  /** Which way the air goes through each wall, until the user says something else. */
  const AIR = { front: "in", side: "in", bottom: "in", top: "out", rear: "out" };
  const FAN = 24,
    RADIATOR = 27,
    STEP = 124; // thickness of a fan and of a radiator, and from one fan to the next
  const row = (n, from, step, other) => times(n, (k) => [from + k * step, other]);
  const AROUND = { mid: [462, 494, 218], full: [542, 584, 238], dual: [475, 484, 330] }; // what a usual one measures outside, as `[depth, height, width]`
  // Only the smallest motherboard, with the supply in front of it. Each small case is arranged in its own way, so all are drawn like this one.
  const MINI = {
    box: "mini",
    size: [384, 344, 192],
    back: 0,
    top: 278,
    stand: 0,
    radiators: ["top", "rear"],
    walls: {
      rear: { axis: 0, wall: 4, into: 1, at: [[190, 117]], out: [-130, 30, 0] },
      top: { axis: 1, wall: 338, into: -1, at: row(2, 106, STEP, 117), out: [0, 120, 0] },
      bottom: { axis: 1, wall: 7, into: 1, at: row(2, 92, STEP, 117), out: [0, -130, 0] },
      front: { axis: 0, wall: 378, into: -1, at: row(2, 200, -STEP, 117), out: [130, 0, 0] },
    },
  };
  /**
   * The case: its `size` inside and `outside`, how far `back` it goes behind the motherboard, the height of the
   * `top` of the motherboard and where an upright card would `stand`. `walls`: what holds fans; `at`
   * has the centre of each place along the other two axes. `real`: what the maker says that it measures,
   * `[depth, height, width]`. It is never drawn smaller than the parts that it has to hold.
   */
  function shape(box, real) {
    if (box === "mini") return MINI;
    const [deep, high, wide] = real ?? AROUND[box],
      within = (v, low, most) => Math.min(Math.max(Math.round(v), low), most),
      fits = (room) => Math.floor(room / STEP);
    if (box === "dual") {
      const W = within(deep - 5, 438, 640),
        H = within(high - 14, 434, 760),
        all = within(wide - 3, 279, 420),
        back = -within(all * 0.343, 102, 130),
        D = all + back;
      const top = H < 470 ? Math.min(370, H - 86) : 370 + Math.round((H - 470) / 2),
        z = D - 69,
        first = Math.round(W / 2) - 111,
        close = H < 470; // in a low one the two of the back touch, and the motherboard goes lower
      return {
        box,
        size: [W, H, D],
        outside: [W + 5, H + 14, all + 3],
        back,
        top,
        stand: Math.min(78, H - 389),
        radiators: ["rear", "top", "bottom", "side"],
        walls: {
          rear: {
            axis: 0,
            wall: 4,
            into: 1,
            at: row(2, H - (close ? 66 : 75), close ? -121 : -127, Math.min(z, 115)),
            out: [-130, 30, 0],
          },
          top: { axis: 1, wall: H - 6, into: -1, at: row(3, Math.max(first, 118), STEP, z), out: [0, 120, 0] },
          bottom: { axis: 1, wall: 6, into: 1, at: row(3, first, STEP, z), out: [0, -130, 0] },
          side: {
            axis: 2,
            wall: -15,
            into: 1,
            at: times(3, (k) => [W - 70, Math.min(Math.round(H / 2) + STEP, H - 103) - k * STEP]),
            out: [120, 0, 70],
          }, // the card passes in front of them
        },
      };
    }
    const W = within(deep - 12, 408, 700),
      H = within(high - 14, 452, 760),
      D = within(wide - 3, 200, 400),
      top = H - within(H - 440, 31, 60),
      z = within(D / 2 + 7.5, 113, 135);
    const above = Math.min(W < 448 ? 2 : fits(W - 76), 4),
      first = Math.min(90 + Math.max(Math.round((W - 450) * 0.44), 0), W - 110 - (above - 1) * STEP),
      ahead = Math.min(fits(H - 55), 5);
    const highest = Math.min(H - 109, Math.max(H - 120, 330, 64 + (ahead - 1) * STEP));
    return {
      box,
      size: [W, H, D],
      outside: [W + 12, H + 14, D + 3],
      back: 0,
      top,
      stand: 136,
      radiators: ["rear", "top", ...(top < 440 ? [] : ["bottom"]), "front"],
      walls: {
        rear: { axis: 0, wall: 4, into: 1, at: [[H - 119, z]], out: [-130, 30, 0] },
        top: { axis: 1, wall: H - 6, into: -1, at: row(above, first, STEP, z), out: [0, 120, 0] },
        bottom: { axis: 1, wall: 107, into: 1, at: row(Math.min(fits(W - 124), 3), 90, STEP, z), out: [0, -190, 150] },
        front: { axis: 0, wall: W - 6, into: -1, at: row(ahead, highest, -STEP, z), out: [130, 0, 0] },
      },
    };
  }
  const BOARDS = { atx: [244, 305], matx: [244, 244], itx: [170, 170] };
  /** Where an M.2 drive goes: from the left of the board, and down from its top. */
  const M2 = {
    atx: [
      [34, 134],
      [34, 188],
      [34, 246],
      [128, 272],
    ],
    matx: [
      [34, 134],
      [34, 188],
    ],
    itx: [[34, 134]],
  };
  const FACING = [
    {
      1: [
        [0, 0, -1],
        [0, 1, 0],
        [1, 0, 0],
      ],
      "-1": [
        [0, 0, 1],
        [0, 1, 0],
        [-1, 0, 0],
      ],
    },
    {
      1: [
        [1, 0, 0],
        [0, 0, -1],
        [0, 1, 0],
      ],
      "-1": [
        [1, 0, 0],
        [0, 0, 1],
        [0, -1, 0],
      ],
    },
    {
      1: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
    },
  ];
  const DARK = "#232629",
    WHITE = "#bcc0be",
    STEEL = "#8f9497",
    INK = "#e6e8e8";

  /** The name that a kind of case gives to a place: beside the motherboard there is a front only in a tower. */
  const placeIn = (box, place) =>
    box === "dual" ? (place === "front" ? "side" : place) : place === "side" ? "front" : place;

  /**
   * `pc`: `{ form, box, size, board, water, radiator, white, ram: [slot], gpus: [name], cards: [{ fans, thick }], glow, upright, disks: [kind], psu, cores: [slow], fans: [{ place, count, lit, unknown, flow, colour }], strips, open }`.
   * `form`: `desktop`, `mini`, `aio` or `laptop`. Only the first one is built by the user. `cores`: whether each one is of the efficient kind.
   * `size`: what the case measures outside, if it is known: see `shape`.
   * `cards`: how many fans each video card has, from 1 to 3, the slots it takes, from 2 to 4, and how `long` it is, if it is known. `glow`: its lights, `off`, `fans` or only along its edge.
   * `upright`: it shows its fans behind the glass.
   * `open` leaves room for the fans that could still be added.
   * Returns the pieces, the free places, how many fans fit in each wall and whether the video card could be upright.
   *
   * A piece belongs to the part of its `key`, or of its `part` if it is only its light. When the part
   * is seen alone and opened, the ones with `opens` go that far, the ones with `lid` go away and the
   * `inner` ones, which are not drawn otherwise, show up; `make` builds one of those the first time. `tags`: what has a name there, `[name, x, y, z]`.
   * `far`: it belongs to the part but it is somewhere else, like a radiator. `face`: where its best side looks.
   */
  function layout(pc) {
    const made = { laptop, mini: smallPc, aio: allInOne }[pc.form]?.(pc) ?? tower(pc);
    return pc.desk ? withDesk(made, pc.desk) : made;
  }
  /** The monitors, the keyboard and the mouse beside the PC. `names`: the ones of the monitors, up to three. */
  function withDesk(made, names) {
    const { pieces, floor } = made,
      [[, , back], [W, , D]] = made.box,
      put = (key, solid, more = {}) => pieces.push({ key, solid, away: [0, 0, 0], base: STILL, ...more });
    const wide = 560,
      high = 322,
      gap = 26,
      from = W + 90,
      count = Math.max(Math.min(names.length, 3), 1);
    for (let i = 0; i < names.slice(0, 3).length; i++) {
      const x = from + i * (wide + gap),
        y = floor + 128,
        z = back + 20;
      const m = new Solid()
        .look("#1b1e20", 0.5)
        .box(x, y, z, wide, high, 16, 3)
        .look("#0f1a26", 0.95)
        .box(x + 6, y + 14, z + 16, wide - 12, high - 20, 1, 0.3);
      m.look("#26292c", 0.55)
        .box(x + wide / 2 - 22, floor + 8, z - 12, 44, 190, 11, 2)
        .box(x + wide / 2 - 110, floor, z - 60, 220, 8, 170, 3);
      put("monitor", m, { i, pin: [x + wide * 0.5, y + high - 30, z + 17] });
      put("monitor", null, {
        i,
        live: true,
        label: { text: " ", at: [x + 40, y + high * 0.42, z + 17.6], w: wide - 80, h: 96, middle: true },
      });
      put("monitor", null, {
        i,
        label: { text: names[i], at: [x + 40, y + 34, z + 17.6], w: wide - 80, h: 22, middle: true },
      });
    }
    const middle = from + (count * (wide + gap) - gap) / 2,
      kx = middle - 250,
      kz = Math.max(back + 230, D + 40);
    put(null, new Solid().look("#17191b", 0.15).box(kx - 40, floor, kz - 24, 640, 2.4, 230, 1), { shell: true });
    const keys = new Solid().look("#2a2e31", 0.5).box(kx, floor + 2.4, kz, 390, 15, 128, 4);
    for (let r = 0; r < 5; r++)
      for (let k = 0; k < 15; k++) {
        if (r === 4 && k > 3 && k < 10) continue;
        keys
          .look(r === 4 ? "#3a3f43" : "#33383c", 0.3)
          .box(kx + 10 + k * 24.8, floor + 17.4, kz + 9 + r * 22.4, 21.6, 7, 19.4, 2);
      }
    keys.box(kx + 10 + 4 * 24.8, floor + 17.4, kz + 9 + 4 * 22.4, 6 * 24.8 - 3.2, 7, 19.4, 2);
    put(null, keys, { shell: true });
    put(
      null,
      new Solid()
        .look("#2a2e31", 0.5)
        .box(kx + 450, floor + 2.4, kz + 14, 62, 32, 108, 14)
        .look("#101214", 0.4)
        .box(kx + 478, floor + 34.6, kz + 26, 6, 3, 18, 1),
      { shell: true },
    );
    const right = Math.max(from + count * (wide + gap) - gap, kx + 600),
      front = kz + 206;
    return {
      ...made,
      core: made.box,
      box: [made.box[0], [right, Math.max(made.box[1][1], floor + 128 + high), Math.max(D, front)]],
      middle: [(made.box[0][0] + right) / 2, made.middle[1], made.middle[2]],
      home: [0.16, made.home[1]],
    };
  }
  /** Where each core goes on a chip of `w` by `h`, as `[x, y, w, h]`: four of the efficient ones take the place of a fast one. */
  function tiles(cores, w, h) {
    const mixed = cores.includes(true) && cores.includes(false),
      fast = mixed ? cores.filter((slow) => !slow).length : cores.length,
      cells = fast + Math.ceil((cores.length - fast) / 4);
    const columns = Math.ceil(Math.sqrt((cells * w) / h)) || 1,
      lines = Math.ceil(cells / columns) || 1,
      cw = w / columns,
      ch = h / lines;
    let big = 0,
      small = 0;
    return cores.map((slow) => {
      const quarter = mixed && slow,
        cell = quarter ? fast + (small >> 2) : big++,
        corner = quarter ? small++ % 4 : 0,
        size = quarter ? 0.5 : 1;
      return [
        ((cell % columns) + (corner & 1) / 2) * cw,
        (Math.floor(cell / columns) + (corner >> 1) / 2) * ch,
        cw * size * 0.86,
        ch * size * 0.86,
      ];
    });
  }

  function tower(pc) {
    const body = shape(pc.box, pc.size),
      {
        size: [W, H, D],
        back,
        top,
      } = body,
      dual = pc.box === "dual",
      mini = pc.box === "mini";
    if (mini) pc = { ...pc, board: "itx" };
    const [bw, bh] = BOARDS[pc.board],
      small = pc.board === "itx";
    const cx = 119,
      cy = top - 88; // the processor
    const cooled = pc.water ? radiatorIn(body, pc.radiator) : null,
      wanted = {}; // how many fans go in each place
    const placeOf = (g) => (g.place === "cooler" ? (pc.water ? cooled : "cooler") : placeIn(pc.box, g.place));
    for (const g of pc.fans) wanted[placeOf(g)] = (wanted[placeOf(g)] ?? 0) + g.count;
    // A fan on each side of the radiator, where there is room. At the back it goes behind its fan.
    const twice = (place) => place === cooled && place !== "rear" && (dual || place !== "bottom") && !mini;
    const deep = pc.water && twice(cooled) && (pc.open || wanted[cooled] > body.walls[cooled].at.length),
      inside = deep || cooled === "rear" ? FAN + 1 : 0; // where the radiator starts
    // The side of a fish tank sinks as much as what it holds, and the card passes in front.
    const walls = { ...body.walls };
    if (dual && cooled === "side") walls.side = { ...walls.side, wall: deep ? -67 : -43 };
    if (dual && cooled === "rear" && H < 470) walls.rear = { ...walls.rear, at: [[H - 75, walls.rear.at[0][1]]] };
    if (cooled === "top") walls.top = { ...walls.top, at: walls.top.at.slice(0, 3) }; // its hoses come out where the fourth would go
    const pieces = [],
      free = [];
    const put = (key, solid, away = [0, 0, 0], more = {}) => {
      const piece = { key, solid, away, base: STILL, ...more };
      pieces.push(piece);
      return piece;
    };

    put(null, caseOf(pc, body, walls), undefined, { shell: true });
    put(null, meshOf(pc, body), undefined, { shell: true, sheer: true });
    // The cover of the second chamber turns into glass for whoever looks from behind.
    if (dual)
      put(null, new Solid().look(pc.white ? WHITE : DARK, 0.4).box(0, 0, back - 2, W, H, 2, 0.5), undefined, {
        shell: true,
        cover: true,
      });
    const glass = new Solid().look("#a9b1b4", 1).box(2, 2, D, W - 2, H - 4, 3, 1);
    if (dual) glass.box(W, 2, 2, 3, H - 4, D - 2, 1);
    put(null, glass, undefined, { glass: true });
    const strips = pc.strips && put(null, stripsOf(body.size, dual || mini ? 10 : 111), undefined, { shell: true });
    /** What is too thin to be in the way of anything: it is only worked out when it is drawn. */
    const fine = (key, o, draw, away, more) =>
      put(key, null, away, {
        make: () => {
          const s = new Solid(...o);
          draw(s);
          return s;
        },
        bounds: [],
        ...more,
      });
    fine("board", [14, top, 8], (s) => boardParts(face(s, [0, 0, 2], [0, 1, 2]), bw, bh, small));
    put("board", boardOf(bw, bh, top, small), undefined, {
      face: [0, 0, 1],
      pin: [14 + bw * 0.74, top - bh * (small ? 0.04 : 0.9), 12],
      tags: [
        ["coils", 14 + 60, top - 72, 17],
        ["socket", 14 + 105, top - 88, 14],
        ["slots", 14 + (small ? 146 : 176), top - 40, 21],
        ["power", 14 + bw - 8, top - 124, 24],
        ["ports", 14 - 4, top - 70, 28],
        ["pcie", 14 + 90, top - 167, 20],
        ...(small
          ? []
          : [
              ["chipset", 14 + 202, top - 212, 17],
              ["cell", 14 + 146, top - 200, 13],
            ]),
      ],
    });

    // The processor itself: only seen when its cooler comes off.
    const lifted = [0, 14, 95],
      side = 19.4,
      notched = [0, 1, 2, 3].flatMap((turn) =>
        [
          [-side + 3.4, side],
          [-12.6, side],
          [-12.6, side - 3.2],
          [-6.4, side - 3.2],
          [-6.4, side],
          [6.4, side],
          [6.4, side - 3.2],
          [12.6, side - 3.2],
          [12.6, side],
          [side - 3.4, side],
        ].map(([p, q]) => {
          for (let k = 0; k < turn; k++) [p, q] = [q, -p];
          return [cx + p, cy + q];
        }),
      );
    const cap = new Solid().look("#b9bdbf", 0.72).skin("brushed");
    if (pc.chip === "am5") cap.prism(notched, 2, 13.4, 3.6, 0.7);
    else if (pc.chip === "intel")
      cap.box(cx - 17, cy - 21, 13.4, 34, 42, 1.6, 0.4).box(cx - 14.6, cy - 18.4, 15, 29.2, 36.8, 2, 0.8);
    else cap.box(cx - 19, cy - 19, 13.4, 38, 38, 3.6, 1.4);
    put("cpu", cap, lifted, { die: true, opens: [0, 0, 44], tags: [["lid", cx - 12, cy + 15, 17.4]] });
    if (pc.cpu)
      put("cpu", null, lifted, {
        die: true,
        opens: [0, 0, 44],
        label: { text: pc.cpu, at: [cx - 11.6, cy - 3, 17.1], w: 23.2, h: 6, middle: true, dark: true },
      });
    tiles(pc.cores, 38, 38).forEach(([x, y, w, h], i) =>
      put("cpu", new Solid().look("#8c9092", 0.6).box(cx - 19 + x, cy + 19 - y - h, 17, w, h, 0.8, 0.2), lifted, {
        core: i,
        lid: true,
      }),
    );
    // Under its lid: a little board, the silicon and, on it, its cores. Some have them in a chip of their own, apart from the one of the inputs and outputs.
    const [dx, dy, dw, dh] = pc.chip === "am5" ? [-5.6, 2.2, 11.2, 9.6] : [-11, -7, 22, 14]; // where the cores are
    const makeChip = () => {
      const s = new Solid(),
        on = face(s, [cx, cy, 12.9], [0, 1, 2]);
      s.look("#17433a", 0.5)
        .skin("board")
        .box(cx - 20, cy - 20, 11.4, 40, 40, 1.5, 0.3);
      for (let k = 0; k < 9; k++)
        for (const [u, v, w, h] of [
          [-14 + k * 3.4, 15.6, 1.2, 2.2],
          [-14 + k * 3.4, -17.8, 1.2, 2.2],
          [-17.8, -14 + k * 3.4, 2.2, 1.2],
          [15.6, -14 + k * 3.4, 2.2, 1.2],
        ])
          if (Math.abs(k - 4) > 0) bit(on, u, v, w, h, 0.7);
      on.look("#c9a552", 0.9);
      for (const u of [-19, 17.4]) on(u, -19, 1.6, 1.6, 0, 0.05, 0);
      on.look("#464f59", 0.95).skin("silicon");
      if (pc.chip === "am5")
        on(-8.6, -11.4, 17.2, 10, 0, 0.8, 0.12)(dx - 0.6, dy - 0.6, dw + 1.2, dh + 1.2, 0, 0.8, 0.12);
      else on(dx - 1.6, dy - 1.4, dw + 3.2, dh + 2.8, 0, 0.8, 0.15);
      return s;
    };
    put("cpu", null, lifted, {
      make: makeChip,
      inner: true,
      bounds: [],
      room: [[cx - 20, cy - 20, 11.4, cx + 20, cy + 20, 15]],
      tags: [
        ["board", cx + 19, cy - 15, 13],
        pc.chip === "am5" ? ["inputs", cx + 6, cy - 8, 13.8] : ["silicon", cx + 11, cy - 7.6, 13.8],
      ],
    });
    tiles(pc.cores, dw, dh).forEach(([x, y, w, h], i) =>
      put(
        "cpu",
        new Solid()
          .look("#6d757c", 0.75)
          .skin("silicon")
          .box(cx + dx + x + 0.25, cy + dy + dh - y - h, 13.7, w - 0.1, h - 0.1, 0.25, 0),
        lifted,
        {
          inner: true,
          bounds: [],
          tile: i,
          ...(i ? {} : { tags: [["core", cx + dx + x + w / 2, cy + dy + dh - y - h / 2, 14]] }),
        },
      ),
    );
    // Where it sits: a spring for each contact, inside a frame that presses it down.
    const makeSocket = () => {
      const s = new Solid(),
        on = face(s, [cx, cy, 6], [0, 1, 2]);
      on.look("#17191b", 0.4).skin("grain")(-27, -30, 54, 60, 0, 2.6, 1);
      on.look("#8f8a78", 0.7).skin("board")(-20.6, -20.6, 41.2, 41.2, 2.6, 0.3, 0);
      on.look("#c9a552", 0.9);
      for (let u = 0; u < 21; u++)
        for (let v = 0; v < 21; v++)
          if (Math.max(Math.abs(u - 10), Math.abs(v - 10)) > 2.5)
            on(-19.4 + u * 1.86, -19.4 + v * 1.86, 0.7, 0.9, 2.9, 0.5, 0);
      on.look("#9ea3a5", 0.85).skin("brushed")(-25, -28, 5, 56, 2.6, 2.4, 0.6)(20, -28, 5, 56, 2.6, 2.4, 0.6)(
        -20,
        22,
        40,
        6,
        2.6,
        2.4,
        0.6,
      )(-20, -28, 40, 6, 2.6, 2.4, 0.6);
      s.look("#c3c7c8", 0.9).hose(
        [cx + 29, cy - 27, 9],
        [cx + 29, cy - 8, 9],
        [cx + 29, cy + 10, 9],
        [cx + 29, cy + 30, 9],
        1,
        8,
        6,
      );
      for (const u of [-23, 23]) for (const v of [-25.6, 25.6]) on.look("#6a7275", 0.85).disc(u, v, 2, 5, 0.8, 0, 14);
      return s;
    };
    put("cpu", null, lifted, {
      make: makeSocket,
      inner: true,
      bounds: [],
      opens: [0, 0, -40],
      room: [[cx - 30, cy - 30, 6, cx + 31, cy + 31, 12]],
      tags: [["socket", cx - 22, cy - 22, 11]],
    });

    pc.ram.slice(0, small ? 2 : 4).forEach((slot, i) => {
      const n = small ? i : slot,
        o = [14 + (small ? 140 : 158) + n * 9.4 - 0.6, top - 152, 14],
        away = [10 + n * 14, 60, 80],
        own = () => new Solid(...o),
        add = (solid, more) => put("ram", solid, away, { i, ...more });
      add(own().look("#33393c", 0.72).box(0.6, 0, 0, 6, 133, 33, 1), { lid: true });
      for (const [x, side] of [
        [-0.4, -1],
        [5.8, 1],
      ]) {
        const plate = own().look("#4a5154", 0.8).skin("brushed").box(x, 0, 5, 1.6, 133, 30.5, 0.5);
        plate.look("#3a4144", 0.7).skin("brushed");
        for (let k = 0; k < 5; k++) plate.box(x - 0.2, 9 + k * 24, 8, 2, 19, 21, 0.7);
        add(plate, {
          face: [1, 0, 0],
          opens: side > 0 ? [44, 0, 0] : [-44, 0, 0],
          ...(side > 0 ? { tags: [["plate", o[0] + 7.4, o[1] + 112, o[2] + 26]] } : {}),
        });
        const comb = (s) => times(24, (k) => s.look("#5a6265", 0.8).box(x - 0.1, 5 + k * 5.2, 31, 1.8, 2.6, 3.4, 0.3));
        fine("ram", o, comb, away, { i, opens: [side * 44, 0, 0] });
      }
      const edge = own().look("#17302a", 0.45).plug(2.9, 4, -3, 1.3, 125, 4, 0.1);
      const gap = pc.ddr5 ? [64, 69] : [71, 76],
        gold = (x, way) => (s) => fingers(face(s, [x, 0, 0], [1, 2, 0], way), 5, 128, -2.8, 2.8, 1.7, [gap]);
      fine("ram", o, gold(2.9, -1), away, { i });
      fine("ram", o, gold(4.2, 1), away, { i });
      add(edge, {
        bounds: [],
        tags: [["pins", o[0] + 3.5, o[1] + 20, o[2] - 3]],
      });
      add(
        own()
          .look(INK, 0.17, i * 0.08)
          .bar(1.4, 1.5, 32, 4.4, 130, 6.2, 1, 0.5),
        { opens: [0, 0, 20], when: [0.25, 1] },
      );
      // Between its plates: the board, its chips on both sides and, in a DDR5 one, the regulator that also measures.
      const make = () => {
        const inside = own().look("#143a30", 0.5).skin("board").box(2.9, 0, 0, 1.3, 133, 31, 0.2);
        for (const [x, way] of [
          [2.9, -1],
          [4.2, 1],
        ]) {
          const on = face(inside, [x, 0, 0], [1, 2, 0], way);
          for (let k = 0; k < 8; k++) {
            const v = 5 + k * 14.4 + (k > 3 ? 9 : 0);
            chip(on, v, 11, 10.6, 13.6, 1);
            for (const u of [0.6, 3.6, 6.6]) bit(on, v + u, 7.4, 1.8, 1, 0.5);
          }
          crumbs(on, 26, 4, 4.4, 122, 2);
          if (way > 0 && pc.ddr5) {
            chip(on, 62.6, 11, 6, 6, 0.9);
            choke(on, 62.4, 19, 4, 1.4);
            choke(on, 67.4, 19, 4, 1.4);
            bit(on, 62.8, 25, 1.6, 3, 1);
            bit(on, 66, 25, 1.6, 3, 1);
          }
        }
        return inside;
      };
      add(null, {
        make,
        inner: true,
        bounds: [],
        tags: [
          ["dram", o[0] + 5.4, o[1] + 98, o[2] + 16],
          ...(pc.ddr5 ? [["pmic", o[0] + 5.6, o[1] + 66, o[2] + 13]] : []),
        ],
      });
    });

    const cards = pc.gpus.slice(0, small ? 1 : 2);
    // Upright it needs the whole height under the processor for itself, and two of them have to leave room for each other.
    const stands = cards.length === 1 && !mini && cooled !== "bottom",
      upright = pc.upright && stands,
      thickness = { 2: 38, 4: cards.length < 2 ? 68 : 58 };
    const most =
      cards.length < 2 ? 68 : top - 232 - (dual ? (cooled === "bottom" ? 85 : 32) : cooled === "bottom" ? 160 : 133); // two of them share what there is under the first one
    const longest = W - 34 - (dual ? (cooled === "bottom" && D < 200 ? 96 : 0) : cooled === "front" ? 78 : 26); // how long a card can be before it touches what is in front of it
    cards.forEach((name, i) => {
      const { fans = 3, thick, long = [172, 236, 300][fans - 1] } = pc.cards?.[i] ?? {},
        T = Math.min(thickness[thick] ?? 48, most);
      card(
        put,
        name,
        i,
        top - 166 - i * 66,
        [0, -26 - i * 90, 175],
        T,
        Math.max(Math.min(long, longest), [150, 210, 280][fans - 1]),
        fans,
        dual ? Math.min(298, W - 150) : 298,
        pc.glow,
        upright && { y: body.stand, z: D - 14 - T },
      );
    });

    // Cables: the wide one of the motherboard goes through the tray, and the one of the processor over its corner.
    const wires = new Solid(),
      strand = (k) => wires.look(k % 3 ? "#202427" : STEEL, 0.3);
    for (let k = 0; k < 10; k++)
      for (const r of [0, 1])
        strand(k).hose(
          [14 + bw - 4, top - 102 - k * 4.8, 21 + r * 4],
          [14 + bw + 16, top - 102 - k * 4.8, 42 + r * 5],
          [276, top - 106 - k * 4.6, 34],
          [274 + r * 3, top - 107 - k * 4.6, 5],
          1.9,
          7,
          14,
        );
    for (let k = 0; k < 4; k++)
      for (const r of [0, 1])
        strand(k).hose(
          [25 + k * 4.4, top - 9, 18 + r * 4],
          [25 + k * 4.4, top - 6, 40 + r * 4],
          [25 + k * 4.4, top + 16, 34],
          [25 + k * 4.4, top + 14, 5],
          1.8,
          7,
          12,
        );
    put("board", wires, undefined, { fades: true });

    // Its cover, with the fan behind a grille of wire.
    const supply = new Solid().look("#1f2326", 0.45).skin("grain"),
      p = dual ? [5, 40, -100, 160, 150, 86] : mini ? [218, 190, 24, 126, 64, 104] : [8, 12, 24, 165, 84, 150],
      front = dual || mini,
      axis = front ? 2 : 1, // where its fan looks
      out = dual ? -1 : 1,
      [ia, ib] = [(axis + 1) % 3, (axis + 2) % 3],
      radius = Math.min(p[3 + ia], p[3 + ib]) / 2 - 7,
      hub = [0, 1, 2].map((k) => p[k] + p[3 + k] / 2),
      rim = [...hub];
    rim[axis] = out > 0 ? p[axis] + p[3 + axis] : p[axis];
    for (const k of [0, 1, 2])
      for (const far of [0, 1]) {
        if (k === axis && far === (out > 0 ? 1 : 0)) continue;
        const [q, d] = [p.slice(0, 3), p.slice(3)];
        if (far) q[k] += d[k] - 1.4;
        d[k] = 1.4;
        supply.box(...q, ...d, 0.5);
      }
    supply.opening(rim, axis, radius, [p[3 + ia] / 2, p[3 + ib] / 2], 6, out);
    const wire = (r, thin = 0.8) => {
      const c = [...rim];
      c[axis] += out > 0 ? -1 : -0.2;
      supply.round(c, axis, r + thin, 1.2, r - thin, 56);
      supply.boxes.pop();
    };
    supply.look("#7d8588", 0.85);
    for (let r = radius - 3; r > 14; r -= mini ? 6 : 8) wire(r);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4,
        at = (r) => {
          const c = [...rim];
          c[ia] += Math.cos(a) * r;
          c[ib] += Math.sin(a) * r;
          c[axis] += out > 0 ? -1.4 : 1.4;
          return c;
        };
      supply.hose(at(6), at(radius * 0.4), at(radius * 0.7), at(radius + 1), 1, 6, 4);
      supply.boxes.length -= 4;
    }
    supply
      .look("#14181a", 0.6)
      .skin("grain")
      .round(
        rim.map((v, k) => (k === axis ? v - (out > 0 ? 1.4 : 0) : v)),
        axis,
        mini ? 9 : 13,
        1.6,
        0,
        40,
      );
    supply.boxes.pop();
    supply.look("#0c0e10", 0.4);
    for (let k = 0; k < 8; k++)
      supply.box(
        p[0] + p[3],
        p[1] + (mini ? 6 : 14) + (k % 4) * (mini ? 14 : 17),
        p[2] + 12 + (k >> 2) * 34,
        1.5,
        11,
        24,
        0.4,
      );
    if (!mini)
      supply.box(p[0] - 1, p[1] + 20, p[2] + 20, 1, 26, 34, 0.3).box(p[0] - 2, p[1] + 52, p[2] + 28, 2, 10, 16, 0.6);
    if (dual) {
      // its cables, from its sockets to the holes of the tray
      supply.look("#6b7276", 0.8);
      for (let k = 0; k < 7; k++) supply.box(p[0] + 14, p[1] + 20 + k * 9, p[2] + p[5], 40, 2, 0.6, 0.2);
      const leads = new Solid();
      for (let k = 0; k < 8; k++)
        leads
          .look(k % 4 ? "#202427" : STEEL, 0.3)
          .hose(
            [p[0] + p[3] + 1, p[1] + 20 + (k % 4) * 17, p[2] + 24 + (k >> 2) * 34],
            [p[0] + p[3] + 55, p[1] + 20 + (k % 4) * 17, p[2] + 24 + (k >> 2) * 34],
            [272, top - 230, -34 - (k >> 2) * 12],
            [272 + (k >> 2) * 5, top - 148 + (k % 4) * 11, -5],
            2.6,
            7,
            16,
          );
      put("psu", leads, undefined, { fades: true });
    }
    const scale = radius / 55,
      spin = [0, 1, 2].map((k) =>
        [0, 0, 0].map((_, i) => (i === [ia, ib, axis][k] ? scale * (k === 2 ? out * 0.7 : 1) : 0)),
      );
    const blades = {
      mesh: "blades",
      bounds: [],
      lid: true,
      base: basis(
        ...spin,
        rim.map((v, k) => (k === axis ? v - out * 13 : v)),
      ),
    };
    const pulled = dual ? [-345, 44, 40] : mini ? [120, 40, 120] : [-50, -8, 210];
    put("psu", supply, pulled, {
      lid: true,
      face: dual ? [0, 0, -1] : mini ? [0, 0, 1] : [0, 1, 0],
      pin: dual
        ? [p[0] + 130, p[1] + 128, -14]
        : mini
          ? [p[0] + 112, p[1] + 52, p[2] + 104.4]
          : [p[0] + 128, p[1] + 62, 174],
    });
    put("psu", null, pulled, blades);
    supplyInside(
      put,
      p,
      pulled,
      dual
        ? [
            [1, 0, 0],
            [0, 0, -1],
            [0, 1, 0],
          ]
        : mini
          ? [
              [1, 0, 0],
              [0, 0, 1],
              [0, -1, 0],
            ]
          : [
              [1, 0, 0],
              [0, 1, 0],
              [0, 0, 1],
            ],
    );
    if (pc.psu)
      put("psu", null, pulled, {
        lid: true,
        label: {
          text: pc.psu,
          at: [p[0] + (mini ? 8 : 43), p[1] + (mini ? 6 : 12), p[2] + p[5] + (face ? 1 : 0.4)],
          w: mini ? 48 : 78,
          h: mini ? 15 : 24,
        },
      });

    drives(put, pc, body);

    /* Fans, and the places that are still free. */
    const at = (wall, k, depth) => {
      const q = [...wall.at[k]];
      q.splice(wall.axis, 0, wall.wall + wall.into * (1 + depth));
      return q;
    };
    const room = Object.fromEntries(
      Object.entries(walls).map(([place, w]) => [place, w.at.length * (twice(place) ? 2 : 1)]),
    );
    if (!pc.water) room.cooler = 2;
    /** The place number `k` of a wall: first the ones that show, on the inner side of the radiator. */
    const spot = (place, k) => {
      if (place === "cooler") {
        const x = cx + (k ? -40 : 40);
        return {
          base: basis([0, 0, -1], [0, 1, 0], [1, 0, 0], [x, cy, 114]),
          away: [k ? -110 : 40, 40, 215],
          from: [x - FAN / 2, cy - 60, 54],
          to: [x + FAN / 2, cy + 60, 174],
        };
      }
      const wall = walls[place],
        n = wall.at.length,
        outer = k >= n;
      const depth = (outer ? 0 : place === cooled && place !== "rear" ? inside + RADIATOR + 1 : 0) + FAN / 2,
        middle = at(wall, k % n, depth);
      const reach = [0, 1, 2].map((axis) => (axis === wall.axis ? FAN / 2 : 60));
      const away = wall.out.map(
        (v, axis) =>
          v + (axis === wall.axis && place === cooled ? wall.into * (outer || place === "rear" ? -75 : 75) : 0),
      );
      return {
        base: basis(...FACING[wall.axis][wall.into], middle),
        away,
        from: sub(middle, reach),
        to: add(middle, reach),
      };
    };
    const taken = {},
      vents = [];
    let missing = 0;
    pc.fans.forEach((g, i) => {
      const place = placeOf(g);
      for (let n = 0; n < g.count; n++) {
        const k = taken[place] ?? 0;
        if (k >= (room[place] ?? 0)) {
          missing++;
          continue;
        }
        taken[place] = k + 1;
        // Two fans on both sides of a radiator move the same air, so only one of them counts.
        if (place === "cooler") {
          if (!k) vents.push({ at: [cx + 40, cy, 114], way: [-1, 0, 0], kind: "push", i });
        } else if (k < walls[place].at.length) {
          const { axis, into } = walls[place],
            out = (g.flow || AIR[place]) === "out",
            way = [0, 0, 0];
          way[axis] = out ? -into : into;
          vents.push({
            at: at(walls[place], k, FAN / 2),
            way,
            kind: out ? "out" : "in",
            deep: place === cooled ? inside + RADIATOR + 2 * FAN : FAN,
            i,
          });
        }
        const { from, to, ...where } = spot(place, k),
          more = {
            ...where,
            i,
            place,
            spot: pieces.length,
            unknown: g.unknown,
            colour: g.colour,
            bounds: [[...from, ...to]],
            hue: (pieces.length * 0.045) % 1,
          };
        put("fans", null, where.away, { ...more, mesh: "frame", lit: g.lit, face: [...where.base.slice(8, 11)] });
        motorOf(put, where, more);
        if (g.lit) put(null, null, where.away, { ...more, part: "fans", mesh: "halo", bounds: [] });
      }
    });
    for (const place in room)
      for (let k = taken[place] ?? 0; k < room[place]; k++) {
        const { from, to, ...where } = spot(place, k);
        free.push({ ...where, place, bounds: [[...from, ...to]] });
      }

    if (pc.water) loop(put, walls[cooled], cooled, inside, [cx, cy, 18], at, body.size, mini);
    else {
      const t = new Solid().look("#9a9ea0", 0.85).box(cx - 24, cy - 24, 18, 48, 48, 12, 2);
      t.look("#b3b7b9", 0.75);
      for (let k = 0; k < 38; k++) t.box(cx - 26 + (k % 2) * 3, cy - 61, 40 + k * 2.9, 52 - (k % 2) * 6, 122, 0.9, 0);
      t.look("#b98a62", 0.95);
      for (const y of [-42, -18, 18, 42]) for (const x of [-9, 9]) t.round([cx + x, cy + y, 26], 2, 3.1, 126, 0, 14);
      t.look("#1f2326", 0.5)
        .box(cx - 28, cy - 62, 150, 56, 124, 5, 2.5)
        .look("#2c3134", 0.7)
        .prism(
          [
            [cx - 22, cy - 56],
            [cx + 22, cy - 56],
            [cx + 22, cy + 40],
            [cx + 8, cy + 56],
            [cx - 22, cy + 56],
          ],
          2,
          155,
          1.6,
          0.8,
        );
      t.look("#0b0d0f", 0.95)
        .box(cx - 18, cy - 14, 156.6, 36, 22, 0.8, 0.3)
        .look(INK, 0.3, 0.1)
        .box(cx - 18, cy - 20, 156.6, 36, 1.8, 0.8, 0.2);
      const pulled = [-20, 40, 215];
      put("cpu", t, pulled, { opens: [0, 40, 130], lid: true, face: [0, 0, 1], pin: [cx - 6, cy + 34, 157] });
      put("cpu", null, pulled, {
        opens: [0, 40, 130],
        lid: true,
        live: true,
        label: { text: " ", at: [cx - 16, cy - 10, 157.6], w: 32, h: 14, middle: true },
      });
    }

    const lamps = pieces
      .filter((p) => p.mesh === "halo")
      .map((p) => ({ at: through(p.base, [0, 0, 24]), hue: p.hue, away: p.away, colour: p.colour, of: p }));
    if (pc.water)
      lamps.push({ at: [cx, cy, 92], hue: 0.1, away: PUMP_AWAY, of: pieces.find((p) => p.key === "cpu" && p.pin) });
    if (strips) lamps.unshift({ at: [W * 0.5, H - 30, D - 24], hue: 0.3, away: [0, 0, 0], of: strips });
    return {
      pieces,
      free,
      room,
      missing,
      radiators: body.radiators,
      spots: Object.fromEntries(Object.entries(walls).map(([place, w]) => [place, w.at.length])),
      lamps,
      vents,
      stands,
      grilles: { front: dual ? [W / 2, 0, 140] : [W, H / 2, D / 2], rear: [0, top - 230, 74] },
      box: [
        [0, -14, back],
        [W, H, D],
      ],
      floor: -14,
      home: dual ? [0.5, 0.24] : [-0.38, 0.2],
      middle: [W / 2, H / 2 - 8, dual ? 40 : D / 2],
      sides: dual
        ? [
            ["board", "disks", "psu", "gpu"],
            ["cpu", "ram", "fans"],
          ]
        : [
            ["board", "cpu", "gpu", "psu"],
            ["ram", "fans", "disks"],
          ],
    };
  }

  /** Light along the edges of the glass. `low`: how high the one below is. */
  function stripsOf([W, H, D], low) {
    const s = new Solid();
    for (const y of [low, H - 13])
      s.look("#1b1e20", 0.3)
        .box(12, y, D - 9, W - 28, 4, 2.5, 0.4)
        .look(INK, 0.3, 0)
        .bar(13, y + 0.4, D - 6.5, W - 30, 3.2, 2.5, 0, 0.8);
    return s;
  }
  const PORT = 20; // from one USB port to the next
  /** Two USB ports on top of the case, or one for each stick that is plugged in. */
  const portsOf = (pc) => Math.min(Math.max(pc.disks.filter((kind) => kind === "USB").length, 2), 5);
  /** The radiator where it was asked for, or on top if it does not fit there. */
  const radiatorIn = ({ box, radiators }, place) => {
    const there = placeIn(box, place);
    return radiators.includes(there) ? there : "top";
  };

  /** How far the cover of the supply goes: up to what the front holds. */
  const shroudOf = (W) => W - 96;
  /** Bent steel around, a mesh where the air comes in, and the tray that holds the motherboard. */
  function caseOf(pc, { size: [W, H, D], back, top }, walls) {
    const dual = pc.box === "dual",
      shroud = !dual && pc.box !== "mini";
    const c = new Solid().look(pc.white ? WHITE : DARK, 0.4),
      bar = (...b) => c.box(...b, 1.5);
    c.box(0, 0, back, W, 4, D - back, 1);
    bar(0, H - 6, back, W, 6, 14);
    bar(0, H - 6, D - 12, W, 6, 12);
    bar(0, H - 5, back + 14, 10, 5, D - back - 26);
    bar(W - 10, H - 5, back + 14, 10, 5, D - back - 26);
    if (dual) c.box(10, H - 5, back + 14, W - 20, 5, -back - 4, 0.5);
    bar(0, 4, D - 10, 4, H - 10, 10);
    bar(0, 4, back, 4, H - 10, 10);
    bar(W - 6, 4, back, 6, H - 10, 12);
    if (!dual) bar(W - 6, 4, D - 10, 6, H - 10, 10);
    c.box(4, 4, 1, W - (dual ? 140 : 12), H - 10, 2, 0.5);
    if (dual) {
      // the side, where the fans sink
      const deep = walls.side.wall - 3;
      c.box(W - 136, 4, deep, 128, H - 10, 2, 0.5)
        .box(W - 138, 4, deep, 2, H - 10, 4 - deep, 0.3)
        .box(W - 2.5, 4, back + 12, 2.5, H - 10, -back - 10, 0.5);
    }
    // The back: a grille on each fan and a cover on each free slot.
    for (const [y, z] of walls.rear.at) {
      for (const r of [14, 28, 42, 56]) c.round([0.5, y, z], 0, r + 1, 1.5, r - 1);
      c.box(0.5, y - 57, z - 1.5, 1.5, 114, 3, 0.3).box(0.5, y - 1.5, z - 57, 1.5, 3, 114, 0.3);
    }
    const cards = Math.min(pc.gpus.length, 2) * 3;
    for (let k = cards; k < 7 && top - 172 - k * 20.3 > 14; k++) c.box(0, top - 188 - k * 20.3, 14, 2, 16, 118, 0.5);
    if (D > 192) c.box(0, 4, 176, 2, H - 10, D - 186, 0.5);
    for (const x of [26, W - 66]) for (const z of [back + 22, D - 44]) c.box(x, -14, z, 40, 14, 22, 3);
    // Rubber where the cables go through, and what the front offers.
    c.look("#0f1112", 0.2).box(268, top - 158, 3, 16, 58, 0.5, 0.2);
    if (W > (dual ? 460 : 330)) c.box(294, top - 158, 3, 24, 58, 0.5, 0.2);
    const ports = portsOf(pc);
    c.look("#0c0e10", 0.5).box(W - 60 - (ports - 1) * PORT, H - 0.4, 29, 46 + (ports - 1) * PORT, 1.2, 24, 0.4);
    for (let k = 0; k < ports; k++) {
      const x = W - 54 - k * PORT;
      c.look("#a4a8aa", 0.85)
        .box(x - 1.2, H + 0.7, 32.8, 9.4, 0.7, 16.4, 0.3)
        .look("#08090a", 0.3)
        .box(x, H + 1.2, 34, 7, 0.5, 14, 0)
        .look("#2b5f9e", 0.5)
        .box(x + 0.6, H + 1.3, 35, 2, 0.7, 12, 0.1);
    }
    c.look(INK, 0.3, 0.55).round([W - 28, H + 0.7, 41], 1, 6.5, 1.8, 4.6, 28);
    c.look(pc.white ? WHITE : DARK, 0.4);
    if (!dual) {
      bar(W, 6, 2, 12, 12, D - 4);
      bar(W, H - 18, 2, 12, 12, D - 4);
      bar(W, 18, 2, 12, H - 36, 6);
      bar(W, 18, D - 8, 12, H - 36, 6);
    }
    if (dual) {
      // what holds the supply, at the back
      c.box(4, 34, back + 8, 176, 4, 92, 0.8);
      c.box(0.5, 4, back + 10, 1.5, 34, -back - 12, 0.3).box(0.5, 194, back + 10, 1.5, H - 204, -back - 12, 0.3);
    }
    if (shroud) {
      // the cover of the supply, with a window that lets it show
      const end = shroudOf(W);
      c.box(4, 104, 4, end, 3, D - 12, 1);
      for (const [x, y, w, h] of [
        [4, 4, end, 6],
        [4, 94, end, 10],
        [4, 10, 10, 84],
        [180, 10, 12, 84],
        [end - 6, 10, 10, 84],
      ])
        c.box(x, y, D - 8, w, h, 2.5, 0.8);
    }
    // The printed edge of the glass.
    c.look("#0d0f10", 0.7)
      .box(2, 2, D + 3.2, W - 2, 7, 0.4, 0.1)
      .box(2, H - 9, D + 3.2, W - 2, 7, 0.4, 0.1);
    c.look(STEEL, 0.85);
    for (const x of [10, W - 10]) for (const y of [14, H - 14]) if (!dual) c.round([x, y, D + 3.6], 2, 5, 3, 0, 20);
    return c;
  }

  /** What lets the air through: thin steel with holes. */
  function meshOf(pc, { size: [W, H, D] }) {
    const m = new Solid().look(pc.white ? WHITE : DARK, 0.4).holes(6.4),
      dual = pc.box === "dual";
    m.box(10, H - 3.4, 14, W - 20, 1.4, D - 26, 0);
    if (!dual) m.box(W + 7, 18, 8, 1.6, H - 36, D - 16, 0);
    if (!dual && pc.box !== "mini") m.holes(5.2).box(192, 10, D - 7, shroudOf(W) - 198, 84, 1.2, 0);
    return m;
  }

  /** The little parts all over a motherboard, where nothing else goes, and the chips that do the rest of the work. */
  function boardParts(on, bw, bh, small) {
    crumbs(on, small ? 60 : 190, 60, -bh + 10, bw - 80, bh - 146);
    if (!small)
      for (const [u, down, w, h] of [
        [128, 196, 9, 9],
        [152, 256, 12, 12],
        [210, 262, 8, 8],
        [46, 262, 11, 11],
        [150, 280, 7, 7],
      ])
        chip(on, u, -down - h, w, h, 1.2);
  }
  function boardOf(bw, bh, top, small) {
    const m = new Solid(14, top, 8),
      b = (x, down, z, w, h, d, r) => m.box(x, -down - h, z, w, h, d, r); // `down` from its top edge
    m.look("#15191b", 0.55).skin("board");
    b(0, 0, 0, bw, bh, 2, 0.4);
    const on = face(m, [0, 0, 2], [0, 1, 2]);
    // The cover of the ports, with a cut corner, and what they show at the back.
    m.look("#23282b", 0.55).prism(
      [
        [-6, -20],
        [24, -20],
        [24, -128],
        [6, -162],
        [-6, -162],
      ],
      2,
      2,
      36,
      2,
    );
    m.look("#363d40", 0.75).prism(
      [
        [-2, -26],
        [19, -26],
        [19, -92],
        [-2, -120],
      ],
      2,
      37.6,
      1.2,
      0.6,
    );
    m.look(INK, 0.3, 0.55);
    b(-1, 36, 38.6, 17, 1.6, 0.5, 0);
    for (const [down, h, color] of [
      [30, 13, "#2b5f9e"],
      [46, 13, "#2b5f9e"],
      [62, 13, "#9b2f2f"],
      [80, 16, "#b9bdbe"],
      [100, 9, "#0c0e10"],
      [112, 9, "#0c0e10"],
      [126, 26, "#50575a"],
    ]) {
      m.look(color, 0.5);
      b(-8, down, 12, 2, h, 16, 0.4);
    }
    // The heatsinks of what feeds the processor, with their fins and the pipe that joins them, and its coils beside.
    const wide = small ? 70 : 82;
    m.look("#363c3f", 0.75).prism(
      [
        [29, -29],
        [52, -29],
        [52, -121],
        [40, -121],
        [29, -110],
      ],
      2,
      2,
      15,
      1.4,
    );
    b(56, 7, 2, wide, 21, 15, 1.4);
    m.look("#4c5457", 0.8);
    for (let k = 0; k < 6; k++) b(30 + k * 3.7, 34, 16.4, 1.6, 76, 10, 0.5);
    for (let k = 0; k < 5; k++) b(60, 8.4 + k * 4, 16.4, wide - 8, 1.6, 10, 0.5);
    m.look("#b98a62", 0.95).hose([41, -34, 11], [41, -14, 11], [44, -17, 11], [62, -17, 11], 2.6, 10, 12);
    for (let k = 0; k < 8; k++) choke(on, 56, -41 - k * 11, 7.8, 5.2);
    for (let k = 0; k < (small ? 5 : 6); k++) choke(on, 72 + k * 11.4, -39.8, 7.8, 5.2);
    m.look("#0d0f11", 0.35);
    b(9, 4, 2, 20, 11, 12, 1);
    m.look("#9ea3a5", 0.85);
    b(72, 52, 2, 66, 72, 3, 1);
    if (!small) {
      m.look(STEEL, 0.9);
      b(140, 58, 2, 1.6, 60, 4, 0.5);
    }
    const slots = small ? 2 : 4,
      ramX = small ? 140 : 158;
    for (let k = 0; k < slots; k++) {
      m.look("#0c0e10", 0.35)
        .plug(ramX + k * 9.4, -156, 2, 6, 142, 7, 0.8)
        .look("#7f8588", 0.5)
        .plug(ramX + k * 9.4, -14, 2, 6, 5, 11, 1);
    }
    m.look("#0d0f11", 0.35);
    b(bw - 14, 97, 2, 11, 54, 13, 1);
    m.look("#262a2d", 0.3);
    for (let k = 0; k < 24; k++) b(bw - 12.6 + (k % 2) * 4.4, 99 + (k >> 1) * 4.2, 14.8, 3.2, 3.2, 0.5, 0.2);
    for (let k = 0; k < 9; k++)
      m.look("#1b1f21", 0.5)
        .round([58 + k * 9, -129, 2], 2, 3.2, 7, 0, 16)
        .look("#9ea3a5", 0.85)
        .round([58 + k * 9, -129, 9], 2, 2.8, 0.4, 0, 16);
    const steel = (x, down, w) => {
      m.look("#b3b7b9", 0.85).plug(x, -down - 8, 2, w, 8, 9, 1);
      m.look("#0d0f11", 0.3).plug(x + 1.5, -down - 5, 10.2, w - 3, 2, 1, 0);
    };
    steel(24, 163, 92);
    m.look("#54595c", 0.7);
    m.plug(27, -153, 2, 6, 16, 4, 0.6);
    if (!small) {
      steel(24, 229, 92);
      m.look("#54595c", 0.7);
      m.plug(27, -207, 2, 6, 16, 4, 0.6);
      // The chipset, under a plate with a cut corner.
      m.look("#2b3033", 0.6).prism(
        [
          [170, -184],
          [234, -184],
          [234, -226],
          [220, -240],
          [170, -240],
        ],
        2,
        2,
        4.6,
        1,
      );
      m.look("#4a5154", 0.8).prism(
        [
          [176, -190],
          [206, -190],
          [190, -234],
          [176, -234],
        ],
        2,
        6.4,
        1.2,
        0.5,
      );
      m.look("#383f42", 0.75);
      for (let k = 0; k < 5; k++)
        m.prism(
          [
            [211 + k * 4, -190],
            [213 + k * 4, -190],
            [197 + k * 4, -234],
            [195 + k * 4, -234],
          ],
          2,
          6.4,
          1.2,
          0.3,
        );
      m.look(INK, 0.24, 0.8);
      b(176, 236.4, 6.4, 42, 1.4, 0.5, 0);
      m.look("#c4c8c9", 0.8).round([146, -200, 2], 2, 9, 2.6, 0, 30);
      m.look("#0d0f11", 0.35);
      b(bw - 9, 158, 2, 11, 24, 5, 0.8);
      m.look("#8a7a55", 0.8);
      for (let k = 0; k < 4; k++) m.round([12 + (k % 2) * 9, -bh + 16 + (k >> 1) * 9, 2], 2, 3, 5, 0, 14);
      m.look("#0d0f11", 0.35);
      for (let k = 0; k < 7; k++) b(52 + k * 25, bh - 8, 2, 15, 5, 5, 0.4);
    }
    if (bh > 260) {
      steel(24, 282, 92);
      m.look("#54595c", 0.7);
      m.plug(27, -265, 2, 6, 16, 4, 0.6).plug(121, -291, 2, 6, 16, 4, 0.6);
    }
    m.look("#c4c8c9", 0.85);
    for (const x of [6, bw - 6]) for (const y of [-6, -bh + 6]) m.round([x, y, 2], 2, 3.2, 1, 0, 14);
    m.look("#0b0d0f", 0.45);
    b(146, small ? 158 : 166, 2, 8, 8, 1.4, 0.3);
    b(160, small ? 159 : 168, 2, 6, 6, 1.4, 0.3);
    return m;
  }

  /** A video card, whose name is the real one. `T`: its thickness. `long`: how long it is. `n`: its fans. `hole`: where its cable goes through the tray. `up`: `{ y, z }`, where it stands when it shows them behind the glass. */
  function card(put, name, i, y, away, T, long, n, hole, glow, up) {
    const key = `gpu${i}`,
      fans = times(n, (k) => long * (0.5 + (k - (n - 1) / 2) * (n === 2 ? 0.44 : 0.33))),
      own = () => new Solid(26, y, 12);
    // In the pieces that come apart when it is opened: the plate at the back, the board, its heatsink and the cover of the fans.
    const board = own(),
      fins = own(),
      plate = own(),
      cover = own(),
      middle = long * 0.44; // of the chip
    // The heatsink: a copper base on the chip, the pipes that take its heat to both ends and the fins that they go through.
    let g = fins;
    g.look("#0b0d0f", 0.3).box(4, 17 - T, 12, long - 8, T - 34, 104, 0);
    g.look("#b0774a", 0.95)
      .skin("brushed")
      .box(middle - 34, -15.6, 34, 68, 3.4, 62, 0.8);
    g.look("#c08a5c", 0.95);
    for (let k = 0; k < 6; k++) {
      const z = 38 + k * 10.8,
        out = 20 + k * 18;
      for (const [end, to] of [
        [2.4, middle - 20],
        [long - 5, middle + 20],
      ])
        g.hose(
          [to, -17.6, z],
          [(to * 2 + end) / 3, -17.6, z],
          [(to + end * 2) / 3, 1 - T / 2, out],
          [end, 1 - T / 2, out],
          2.7,
          10,
          14,
        );
    }
    g.look("#7d8588", 0.85).skin("brushed");
    for (let k = 0; k * 3 < long - 14; k++) {
      const x = 7 + k * 3,
        over = Math.abs(x - middle) < 36; // over the base they are shorter
      g.box(x, 12 - T, 8 + (k % 2) * 2, 0.9, T - (over ? 28.6 : 21), 114 - (k % 2) * 4, 0);
    }
    g = board;
    g.look("#0f1715", 0.5)
      .skin("board")
      .box(2, -7.6, 6, long - 4, 1.8, 118, 0.3);
    g = plate;
    // The plate at the back, open at its end so that the air goes through.
    const flow = n > 1 ? 62 : 0;
    g.look("#383d40", 0.75).box(-2, -4, 4, long + 2 - flow, 3, 124, 1);
    if (flow) {
      g.box(long - flow, -4, 4, flow, 3, 10, 1)
        .box(long - flow, -4, 118, flow, 3, 10, 1)
        .box(long - 8, -4, 14, 8, 3, 104, 1);
      g.look("#5a6265", 0.8);
      for (let k = 0; k < 9; k++) g.box(long - flow + 2 + k * 6, -5, 14, 1.2, 3, 104, 0);
    }
    g.look("#202427", 0.6).prism(
      [
        [20, 18],
        [112, long * 0.18],
        [112, long * 0.24],
        [20, 34],
      ],
      1,
      -1.4,
      0.8,
      0.3,
    );
    g.look("#a4a8aa", 0.85);
    for (const x of [12, long - flow - 10]) for (const z of [14, 118]) g.round([x, -1.2, z], 1, 2.6, 0.7, 0, 14);
    // The cover around the fans, with a lighter blade between each two.
    g = cover;
    const span = n > 1 ? fans[1] - fans[0] : 124,
      start = fans[0] - span / 2,
      end = fans.at(-1) + span / 2;
    g.look("#22262a", 0.4);
    for (const x of fans) g.opening([x, -T, 65], 1, 45.6, [61, span / 2], 8, -1);
    for (const [x, X] of [
      [0, start],
      [end, long],
    ])
      if (X - x > 0.5) g.box(x, -T, 4, X - x, 7, 122, 0.4);
    g.box(0, -T + 0.4, 124, long, 12, 4, 1.6)
      .box(0, -T + 0.4, 3.8, long, 12, 4, 1.6)
      .box(long - 3, -T + 0.4, 4, 3.6, T - 5, 122, 1.4);
    g.look("#4a5154", 0.78);
    for (let k = 0; k < fans.length - 1; k++) {
      const x = (fans[k] + fans[k + 1]) / 2;
      for (const s of [1, -1])
        g.prism(
          [
            [65 + s * 60, x - 13],
            [65 + s * 60, x + 21],
            [65 + s * 35, x + 2.5],
            [65 + s * 35, x - 2.5],
          ],
          1,
          -T - 0.5,
          0.8,
          0,
        );
    }
    g.look("#a4a8aa", 0.85);
    for (const x of [6, long - 6]) for (const z of [10, 120]) g.round([x, -T - 0.4, z], 1, 2.2, 1, 0, 14);
    // The side that shows with the card lying down: two plates cut at an angle, and the fins between them.
    const low = 9 - T,
      high = -9,
      cut = long * 0.56,
      slant = (high - low) * 0.8;
    g.look("#2b3033", 0.55).prism(
      [
        [4, low],
        [cut, low],
        [cut + slant, high],
        [4, high],
      ],
      2,
      124.5,
      3.6,
      1.2,
    );
    g.look("#4a5154", 0.78).prism(
      [
        [cut + slant * 0.25 + 20, low],
        [long - 2, low],
        [long - 2, high],
        [cut + slant + 20, high],
      ],
      2,
      124.5,
      3.6,
      1.2,
    );
    if (glow !== "off") g.look(INK, 0.3, 0.3).bar(12, -8.2, 125.6, long - 24, 3.4, 2.8, 0, 0.36);
    if (glow === "fans")
      for (const [k, x] of fans.entries())
        g.look(INK, 0.3, 0.3 + k * 0.12).round([x, -T - 0.6, 65], 1, 48.6, 1, 46.4, 64, 0.35);
    g = board;
    g.look("#0f1715", 0.5).skin("board").plug(24, -7.6, -4, 90, 1.8, 10.4, 0.2);
    // The plate that shows at the back of the PC, with its connectors.
    g.look("#a4a8aa", 0.85).box(-15, -T - 2, -8, 2, T + 3, 134, 0.5);
    // Its connectors, each one with the tongue that it has inside, and the holes where the air goes out.
    for (let k = 0; k < 4; k++) {
      g.look("#1a1d1f", 0.7).box(-16.2, -23, 13 + k * 26, 1.2, 10.4, 19.4, 0.8);
      g.look("#050607", 0.2).box(-16.5, -21.8, 14.4 + k * 26, 0.4, 8, 16.6, 0.6);
      g.look("#3c4245", 0.5).box(-16.7, -18.2, 16.4 + k * 26, 0.4, 2, 12.6, 0.1);
    }
    if (T > 40) {
      g.look("#0c0e10", 0.4);
      for (let k = 0; k < 9; k++) g.box(-16, 3 - T, 8 + k * 12, 1, T - 34, 8, 0.4);
    }
    const plug = n === 1 ? long - 40 : long * 0.62;
    g.look("#0d0f11", 0.4).skin("grain").box(plug, -4, 112, 34, 8, 14, 1);
    g.look("#2a2e31", 0.4);
    for (let k = 0; k < 16; k++) g.box(plug + 1.6 + (k >> 1) * 4, -2.9 + (k & 1) * 3.4, 125.8, 2.8, 2.6, 0.5, 0.2);
    // Under the board, what the heatsink cools: the chip, its memory around it and the coils that feed them.
    const stood = (solid) => (up ? solid.stand([y, 12], [up.y, up.z]) : solid),
      make = () => {
        const chips = own(),
          on = face(chips, [0, -7.6, 0], [0, 2, 1], -1);
        on.look("#16382d", 0.5).skin("board")(middle - 23, 42, 46, 46, 0, 1.4, 0.3);
        on
          .look("#a9afb1", 0.85)(middle - 21.5, 43.5, 43, 43, 1.4, 0.5, 0.2)
          .look("#16382d", 0.5)
          .skin("board")(middle - 18, 47, 36, 36, 1.5, 0.5, 0);
        for (let k = 0; k < 12; k++)
          for (const side of [48, 80.4])
            bit(face(chips, [0, -9.6, 0], [0, 2, 1], -1), middle - 16 + k * 2.75, side, 1, 1.7, 0.5);
        on.look("#4b5560", 0.95).skin("silicon")(middle - 13, 52, 26, 26, 2, 1.4, 0.12);
        const memory = (u, v, turned) => chip(on, u, v, turned ? 14 : 12, turned ? 12 : 14, 1.2, { turned: !turned });
        for (const z of [36.5, 53, 69.5]) for (const x of [middle - 42, middle + 29.5]) memory(x, z, false);
        for (const x of [middle - 21, middle - 0.5]) memory(x, 21, true);
        for (const x of [middle - 21, middle - 0.5]) memory(x, 96.5, true);
        for (let k = 0; k < 8; k++)
          for (const side of [-1, 1]) {
            const x = middle + (side < 0 ? -61 : 49),
              z = 15 + k * 12.6;
            choke(on, x, z, 8.6, 4.8);
            chip(on, x + (side < 0 ? -9 : 11.6), z + 1, 6, 6, 0.9);
            bit(on, x + (side < 0 ? -13 : 20), z + 2, 1.7, 3.4, 1);
          }
        for (let k = 0; k < 10; k++) can(on, middle + 78, 17 + k * 10.2, 3.2, 5, "#1b1e20");
        chip(on, middle - 84, 52, 9, 9, 1);
        chip(on, middle + 90, 60, 7, 7, 1);
        crumbs(
          on,
          90,
          14,
          12,
          long - 36,
          104,
          (u, v) =>
            (Math.abs(u - middle) > 88 && Math.abs(u - middle - 78) > 7) ||
            (Math.abs(u - middle) < 46 && (v < 18 || v > 112)),
        );
        fingers(on, 25, 113, -3.6, 6, 1.62, [[36, 38.4]]);
        return stood(chips);
      };
    [board, fins, plate, cover].forEach(stood);
    /** What looks down looks to the front if it stands: the same for a way and for a place. */
    const way = ([a, b, c]) => (up ? [a, c, -b] : [a, b, c]),
      spot = (name, a, b, c) => (up ? [name, 26 + a, up.y + c, up.z - b] : [name, 26 + a, y + b, 12 + c]),
      slides = way([0, -150, 0]);
    if (up) put(key, new Solid().look("#4a5053", 0.7).box(13, up.y, up.z + 4, long * 0.7, 3.4, T - 8, 1), away, { i }); // the support it rests on
    put(key, cover, away, {
      i,
      opens: slides,
      face: way([0, -1, 0]),
      pin: up ? [26 + long * 0.93, up.y + 116, up.z + T + 0.6] : [26 + long * 0.93, y - T * 0.46, 140.6],
      tags: [spot("fans", fans.at(-1), -T, 65)],
    });
    put(key, fins, away, {
      i,
      opens: way([0, -72, 0]),
      when: [0.18, 1],
      tags: [spot("fins", long * 0.5, 12 - T, 110), spot("pipes", 3, 1 - T / 2, 74)],
    });
    put(key, plate, away, { i, opens: way([0, 44, 0]), when: [0.3, 1], tags: [spot("plate", long * 0.05, -4, 118)] });
    put(key, board, away, { i, tags: [spot("link", 60, -8, -1)] });
    put(key, null, away, {
      i,
      make,
      inner: true,
      bounds: [],
      tags: [spot("chip", middle, -11, 65), spot("vram", middle - 36, -9, 60), spot("coils", middle - 57, -12.6, 32)],
    });
    put(key, null, away, {
      i,
      opens: slides,
      label: up
        ? { text: name, at: [26 + 12, up.y + 7.5, up.z + T + 0.8], w: 84, h: 9 }
        : { text: name, at: [26 + 16, y + 8 - T * 0.85, 140.8], w: long * 0.5 - 14, h: Math.min(T * 0.46, 26) },
    });
    fans.forEach((x, k) => {
      // Smaller than the ones of the case, and looking down, or at the glass.
      const base = up
        ? basis([0.79, 0, 0], [0, 0.79, 0], [0, 0, 0.45], [26 + x, up.y + 65, up.z + T - 5])
        : basis([0.79, 0, 0], [0, 0, 0.79], [0, -0.45, 0], [26 + x, y + 5 - T, 77]);
      put(key, null, away, { i, opens: slides, mesh: "rotor", spins: true, bounds: [], base });
      if (glow === "fans")
        put(null, null, away, {
          part: key,
          opens: slides,
          mesh: "halo",
          bounds: [],
          base,
          lit: true,
          hue: 0.3 + k * 0.12,
        });
    });
    if (i) return; // between two cards there is no room for the cable
    const feed = new Solid(),
      x = 26 + plug + 3,
      short = n === 1; // a short one has its connector at the end, and its cable goes around the cooler
    for (let k = 0; k < 8; k++) {
      feed.look(k % 3 ? "#202427" : STEEL, 0.3);
      if (up)
        feed.hose(
          [x + k * 4, up.y + 122, up.z + 6],
          [x + k * 4, up.y + 142, up.z - 10],
          [hole + k * 2, y + 50, 80],
          [hole + k * 2, y + 42, 5],
          1.9,
          7,
          18,
        );
      else
        feed.hose(
          [x + k * 4, y + 4, 131],
          [x + k * 4 + (short ? 50 : 0), y + (short ? 14 : 44), 140],
          [hole + k * 2, y + 50, 80],
          [hole + k * 2, y + 42, 5],
          1.9,
          7,
          18,
        );
      // The ribbon that brings the slot of the board to it.
      if (up)
        feed
          .look("#14181a", 0.4)
          .hose(
            [44 + k * 10, y - 1, 26],
            [44 + k * 10, y - 1, 70],
            [44 + k * 10, up.y + 10, up.z - 50],
            [44 + k * 10, up.y + 10, up.z + 2],
            5,
            6,
            14,
          );
    }
    put(key, feed, away, { fades: true });
  }

  function drives(put, pc, { size: [W, H], back, top }) {
    const slots = [...M2[pc.board]],
      dual = pc.box === "dual",
      mini = pc.box === "mini";
    let shelf = 0,
      sticks = 0;
    pc.disks.forEach((kind, i) => {
      const s = new Solid();
      if (kind === "SSD NVMe") {
        const [x, down] = slots.shift() ?? [];
        if (x == null) return;
        s.o = [14 + x, top - down - 22, 11];
        s.look("#122a24", 0.5).skin("board").box(0, 0, 0, 80, 22, 1.2, 0.2);
        const parts = (own) => {
          const on = face(own, [0, 0, 1.2], [0, 1, 2]);
          chip(on, 9, 4, 13, 14, 1.5);
          chip(on, 26.5, 3.4, 18, 15.4, 1.5);
          chip(on, 53, 3.4, 18, 15.4, 1.5);
          chip(on, 46, 6.4, 5.4, 9.6, 1.1, { turned: true });
          crumbs(on, 34, 1.5, 0.8, 72, 1.4);
          crumbs(on, 30, 1.5, 19.4, 72, 1.2);
          own.look("#c9a552", 0.78);
          for (let k = 0; k < 24; k++) if (k < 4 || k > 6) own.box(-2.9, 2 + k * 0.76, 1.2, 3.4, 0.48, 0.1, 0);
          return own;
        };
        // Its contacts, with the notch that tells which slot it is for, and its screw.
        s.box(-3, 1.5, 0, 3, 3.4, 1.2, 0.1).box(-3, 6.4, 0, 3, 14.1, 1.2, 0.1);
        s.look("#a4a8aa", 0.85)
          .round([77, 11, 1.2], 2, 2.6, 1.2, 0, 20)
          .look("#3c4245", 0.6)
          .box(75.6, 10.6, 2.4, 2.8, 0.8, 0.1, 0);
        const paper = new Solid(...s.o)
          .look("#23292c", 0.45)
          .skin("grain")
          .box(24, 3.4, 2.9, 48, 15.2, 0.3, 0.1)
          .look("#7f888c", 0.3)
          .box(27, 6, 3.2, 20, 0.8, 0.05, 0)
          .box(27, 7.8, 3.2, 14, 0.8, 0.05, 0);
        paper.look("#8f989c", 0.3);
        for (let k = 0; k < 15; k++) if (k % 4 !== 2) paper.box(56 + k * 0.95, 5.6, 3.2, k % 3 ? 0.4 : 0.7, 5, 0.05, 0);
        const away = [0, -8 - i * 6, 62],
          name = (what, a, b) => [what, s.o[0] + a, s.o[1] + b, s.o[2] + 3];
        put("disks", s, away, {
          i,
          face: [0, 0, 1],
          pin: [14 + x + 72, top - down - 8, 14],
          tags: [name("brain", 14, 11), name("flash", 34, 6), name("flash", 60, 6), name("contacts", -1.5, 11)],
        });
        put("disks", null, away, {
          i,
          make: () => parts(new Solid(...s.o)),
          bounds: [[s.o[0] + 9, s.o[1] + 3.4, s.o[2] + 1.2, s.o[0] + 71, s.o[1] + 18.8, s.o[2] + 2.8]],
        });
        put("disks", paper, away, { i, opens: [0, 0, 30] });
        put("disks", null, away, {
          i,
          opens: [0, 0, 30],
          label: { text: "SSD NVMe", at: [s.o[0] + 27, s.o[1] + 11.4, s.o[2] + 3.3], w: 32, h: 6 },
        });
      } else if (kind === "USB") {
        if (sticks === portsOf(pc)) return;
        s.o = [W - 54 - sticks++ * PORT, H + 1.6, 34];
        s.look("#a4a8aa", 0.85)
          .box(2.8, 0, 1, 4, 9, 12, 0.4)
          .look("#33393c", 0.5)
          .box(-0.8, 8, -0.5, 9, 32, 15, 2)
          .look("#c9cccb", 0.6)
          .box(-0.8, 14, 1, 9.4, 1.4, 12, 0.2);
        put("disks", s, [0, 60, 0], { i });
      } else {
        // Lying down, except where the cover of the supply is short or the back is narrow.
        const disk = kind === "HDD",
          across = !dual && shroudOf(W) < 350,
          flat = dual && back > -112,
          size = disk ? [147, 26, 101] : [100, 7, 70],
          [w, h, d] = across ? [size[2], size[1], size[0]] : flat ? [size[0], size[2], size[1]] : size;
        if (mini) {
          // there is room for a single one, against the tray
          if (disk || shelf++) return;
          s.o = [276, 24, 4];
          s.look("#2f3639", 0.65).box(0, 0, 0, 70, 100, 7, 1.5).look("#c9cccb", 0.25).box(12, 20, 7, 46, 60, 0.4, 0.1);
          driveInside(
            put,
            i,
            false,
            [40, -20, 150],
            [
              [0, 1, 0],
              [0, 0, 1],
              [1, 0, 0],
            ],
            s.o,
          );
          return put("disks", s, [40, -20, 150], { i, lid: true, face: [0, 0, 1], pin: [330, 106, 11.6] });
        }
        if (shelf + h > (dual ? H - 240 : 86)) return;
        s.o = dual ? [70, 204 + shelf, -8 - d] : [196, 9 + shelf, across ? 24 : 40]; // over the supply, or beside it
        shelf += h + (dual ? 12 : 5);
        s.look(disk ? "#8f9497" : "#2f3639", 0.65).box(0, 0, 0, w, h, d, 1.5);
        s.look("#c9cccb", 0.25);
        if (flat) s.box(w * 0.16, h * 0.18, -0.4, w * 0.6, h * 0.6, 0.4, 0.1);
        else s.box(w * 0.16, h, d * 0.18, w * 0.6, 0.4, d * 0.6, 0.1);
        if (disk)
          s.look("#b3b7b9", 0.85).round(
            flat ? [w * 0.4, h * 0.5, -0.7] : [w * 0.4, h, d * 0.5],
            flat ? 2 : 1,
            38,
            0.7,
            34,
          );
        if (disk && !flat) s.look("#17302a", 0.4).box(4, -0.6, 6, w - 30, 0.6, d - 12, 0.1);
        const away = dual ? [-345, 130, -40] : [70, -90, 190];
        // Its lid looks up, or to whoever sees the back of the case.
        driveInside(
          put,
          i,
          disk,
          away,
          across
            ? [
                [0, 0, 1],
                [0, 1, 0],
                [1, 0, 0],
              ]
            : flat
              ? [
                  [1, 0, 0],
                  [0, 0, -1],
                  [0, 1, 0],
                ]
              : [
                  [1, 0, 0],
                  [0, 1, 0],
                  [0, 0, 1],
                ],
          flat ? add(s.o, [0, 0, d]) : s.o,
        );
        put("disks", s, away, {
          i,
          lid: true,
          face: flat ? [0, 0, -1] : [0, 1, 0],
          pin: add(s.o, [w * 0.6, h * 0.5, d]),
        });
      }
    });
  }

  /* What each part has inside. They are typical ones, and the page says so: they show how it works. */
  /** The blades of a fan, which come out of it, and the motor that stays: four coils around its axle. */
  function motorOf(put, { base, away }, more) {
    const aside = add(
        [...base.slice(8, 11)].map((v) => v * 34),
        [...base.slice(0, 3)],
        104,
      ),
      at = (x, y, z) => through(base, [x, y, z]);
    put("fans", null, away, {
      ...more,
      mesh: "blades",
      bounds: [],
      room: more.bounds,
      spins: true,
      opens: aside,
      tags: [["blades", ...at(38, 18, 0)]],
    });
    put("fans", null, away, {
      ...more,
      mesh: "stator",
      bounds: [],
      inner: true,
      tags: [
        ["coils", ...at(9, 9, 4)],
        ["bearing", ...at(0, 0, 9)],
      ],
    });
  }
  /** A hard disk or a solid state one with its lid off. `axes`: where its length, its lid and its depth look. */
  function driveInside(put, i, disk, away, axes, corner) {
    const base = basis(...axes, corner),
      up = (mm) => axes[1].map((v) => v * mm),
      at = (name, x, y, z) => [name, ...through(base, [x, y, z])],
      more = {
        i,
        inner: true,
        bounds: [],
        room: [boxThrough(base, disk ? [0, 0, 0, 147, 26, 101] : [0, 0, 0, 100, 7, 70])],
        base,
      };
    const spinning = () => {
        const s = new Solid();
        s.look("#8f9497", 0.6)
          .box(0, 0, 0, 147, 6, 101, 2)
          .box(0, 6, 0, 4, 17, 101, 1)
          .box(143, 6, 0, 4, 17, 101, 1)
          .box(4, 6, 0, 139, 17, 3, 1)
          .box(4, 6, 98, 139, 17, 3, 1);
        for (const y of [9, 14]) s.look("#cdd2d4", 0.98).round([52, y, 50.5], 1, 47, 1.3, 13, 72);
        s.look("#6a7275", 0.85)
          .round([52, 6, 50.5], 1, 13, 13, 0, 40)
          .look("#a4a8aa", 0.8)
          .prism(
            [
              [82, 118],
              [88, 124],
              [58, 66],
              [54, 63],
            ],
            1,
            16.4,
            1.4,
            0.3,
          )
          .round([119, 6, 82], 1, 9, 13, 0, 28);
        s.look("#3c4245", 0.5)
          .prism(
            [
              [66, 122],
              [96, 122],
              [96, 141],
              [70, 141],
            ],
            1,
            6,
            12,
            1,
          )
          .look("#b98a62", 0.9)
          .box(58, 15.6, 53, 7, 1.6, 4, 0.2);
        return s;
      },
      flash = () => {
        const s = new Solid();
        s.look("#2f3639", 0.6)
          .box(0, 0, 0, 100, 1.2, 70, 0.6)
          .box(0, 1.2, 0, 1.4, 4.6, 70, 0.3)
          .box(98.6, 1.2, 0, 1.4, 4.6, 70, 0.3)
          .box(1.4, 1.2, 0, 97.2, 4.6, 1.4, 0.3)
          .box(1.4, 1.2, 68.6, 97.2, 4.6, 1.4, 0.3);
        s.look("#17302a", 0.4).box(4, 1.8, 6, 62, 1.2, 58, 0.2).look("#0b0d0f", 0.5);
        for (const x of [10, 28]) for (const z of [12, 38]) s.box(x, 3, z, 14, 1.4, 19, 0.3);
        s.box(46, 3, 24, 13, 1.4, 13, 0.3).look("#b8964a", 0.8).box(1.6, 2, 14, 3, 1, 42, 0.1);
        return s;
      };
    put("disks", null, away, {
      ...more,
      make: disk ? spinning : flash,
      tags: disk
        ? [at("platter", 30, 15.4, 30), at("head", 61, 17.2, 55), at("pivot", 119, 19, 82)]
        : [at("flash", 17, 4.6, 20), at("brain", 52, 4.6, 30), at("contacts", 3, 3.2, 34)],
    });
    put("disks", null, away, {
      ...more,
      make: () =>
        disk
          ? new Solid()
              .look("#8f9497", 0.7)
              .box(0, 24, 0, 147, 1.6, 101, 0.6)
              .look("#c9cccb", 0.25)
              .box(24, 25.6, 18, 88, 0.4, 61, 0.1)
          : new Solid().look("#3a4246", 0.65).box(0, 5.8, 0, 100, 1.2, 70, 0.6),
      opens: add(up(disk ? 26 : 16), axes[2], (axes[2][1] > 0 ? 1 : -1) * (disk ? 112 : 80)),
    });
  }
  /** A supply without its cover. `p`: its corner and its size; `axes`: where its width, its fan and its depth look. */
  function supplyInside(put, p, away, axes) {
    const W = 160,
      H = 84,
      D = 150,
      sizes = axes.map((axis) => axis.reduce((sum, v, k) => sum + Math.abs(v) * p[3 + k], 0)),
      scale = [W, H, D].map((mm, k) => sizes[k] / mm);
    const corner = [0, 1, 2].map((k) => p[k] + (axes.some((axis) => axis[k] < 0) ? p[3 + k] : 0)),
      scaled = axes.map((axis, k) => axis.map((v) => v * scale[k])),
      base = basis(...scaled, corner),
      at = (name, x, y, z) => [name, ...through(base, [x, y, z])],
      more = { inner: true, bounds: [], base };
    const make = () => {
      const s = new Solid()
          .look("#2b3033", 0.6)
          .skin("grain")
          .box(0, 0, 0, W, 1.6, D, 0.6)
          .box(0, 1.6, 0, 1.6, 24, D, 0.4)
          .box(W - 1.6, 1.6, 0, 1.6, 52, D, 0.4)
          .look("#1a4a38", 0.45)
          .skin("board")
          .box(6, 5, 6, W - 14, 1.8, D - 12, 0.3),
        on = face(s, [0, 6.8, 0], [0, 2, 1]);
      // From the outlet to the PC: the filter, the big capacitor, the transformer between two heatsinks, and what smooths the 12 V.
      on.look("#c9a13a", 0.45)(12, 12, 14, 24, 0, 19, 1.2).look("#e6c86a", 0.3)(13.4, 14, 11, 20, 19, 0.2, 0);
      on.look("#2c62a8", 0.4)(12, 39, 5, 11, 0, 11, 1.2)(20, 39, 5, 11, 0, 11, 1.2);
      toroid(s, [24, 13, 66], 1, 9.6, 3.4, 22);
      toroid(s, [24, 13, 92], 1, 8, 3, 18, "#a85a2c");
      on.look("#0c0e10", 0.5)(12, 108, 20, 16, 0, 14, 1).look("#8b9194", 0.3)(14, 111, 16, 0.8, 14, 0.05, 0)(
        14,
        114,
        11,
        0.8,
        14,
        0.05,
        0,
      );
      s.look("#1d2230", 0.55)
        .round([50, 7, 112], 1, 17, 46, 0, 48)
        .look("#c9cccb", 0.7)
        .round([50, 53, 112], 1, 15.6, 0.8, 0, 48)
        .look("#8f9497", 0.6)
        .box(37, 53.8, 111.6, 26, 0.12, 0.8, 0)
        .box(49.6, 53.8, 99, 0.8, 0.12, 26, 0)
        .look("#9aa3b8", 0.3);
      for (let k = 0; k < 5; k++) s.box(48.6, 14 + k * 7.6, 128.6, 2.8, 4.6, 0.5, 0);
      for (const x of [46, 104]) {
        s.look("#9ea3a5", 0.85).skin("brushed").box(x, 6.8, 16, 3, 50, 74, 0.4);
        for (let k = 0; k < 9; k++) s.box(x + 3, 12 + k * 4.8, 16, 9, 1.1, 74, 0.1);
      }
      for (let k = 0; k < 3; k++)
        for (const x of [43, 101]) {
          s.look("#0b0d0f", 0.45)
            .skin("grain")
            .box(x, 16, 24 + k * 22, 3, 18, 13, 0.5)
            .look("#c3c7c8", 0.8);
          for (const z of [1.6, 5.8, 10]) s.box(x + 1.2, 6.8, 24 + k * 22 + z, 0.7, 9.4, 1.2, 0);
          s.look("#a4a8aa", 0.85).round([x - 0.5, 29.6, 30.5 + k * 22], 0, 2.4, 0.6, 0, 14);
        }
      // The transformer: its winding, wrapped in tape, between two halves of iron.
      s.look("#33383b", 0.45)
        .skin("grain")
        .box(62, 7, 36, 34, 6, 32, 1)
        .box(62, 34, 36, 34, 7, 32, 1)
        .box(62, 13, 36, 6, 21, 32, 0.6)
        .box(90, 13, 36, 6, 21, 32, 0.6);
      s.look("#d9b64c", 0.35);
      for (let k = 0; k < 7; k++)
        s.box(67.4 - (k % 2) * 0.3, 13 + k * 3, 33 - (k % 2) * 0.4, 23.2, 2.9, 38 + (k % 2) * 0.8, 1.2);
      for (let k = 0; k < 4; k++)
        for (const x of [126, 141]) {
          s.look("#22304f", 0.55)
            .round([x, 7, 24 + k * 17], 1, 6.4, 22, 0, 26)
            .look("#c9cccb", 0.75)
            .round([x, 29, 24 + k * 17], 1, 5.6, 0.5, 0, 26)
            .look("#cfd6e6", 0.3)
            .box(x - 1.3, 9, 30.2 + k * 17, 2.6, 17, 0.4, 0);
        }
      toroid(s, [94, 14, 116], 1, 12, 4.4, 24);
      crumbs(on, 46, 60, 74, 60, 26);
      // The board of its sockets, and the wires that take the outlet to the filter.
      s.look("#1a4a38", 0.45).skin("board").box(150, 7, 14, 1.6, 44, 122, 0.3).look("#0c0e10", 0.4).skin("grain");
      for (let k = 0; k < 6; k++) s.box(151.6, 12 + (k % 2) * 18, 20 + (k >> 1) * 40, 7, 12, 30, 0.6);
      for (const [k, color] of ["#6b3f26", "#2c62a8", "#5f8a2e"].entries())
        s.look(color, 0.35).hose(
          [3, 16 + k * 3, 24],
          [6, 34, 30 + k * 5],
          [10, 38, 22 + k * 4],
          [17, 24, 20 + k * 3],
          1.5,
          7,
          14,
        );
      for (let k = 0; k < 6; k++)
        s.look(k % 2 ? "#c9a13a" : "#17191b", 0.35).hose(
          [138 + (k % 3) * 3, 10, 98 + k * 3],
          [140, 26, 108 + k * 3],
          [146, 30, 110 + k * 3],
          [150, 24, 112 + k * 3],
          1.4,
          6,
          12,
        );
      return s;
    };
    put("psu", null, away, {
      ...more,
      make,
      room: [boxThrough(base, [0, 0, 0, W, H, D])],
      tags: [
        at("filter", 19, 27, 25),
        at("tank", 50, 54, 112),
        at("transformer", 79, 41, 52),
        at("sink", 110, 56, 70),
        at("smooth", 134, 30, 41),
      ],
    });
    const above = basis(
        scaled[0].map((v) => v * 1.12),
        scaled[2].map((v) => v * 1.12),
        scaled[1],
        through(base, [W / 2, H - 14, D / 2]),
      ),
      lifts = add(
        axes[1].map((v) => v * 24),
        axes[2],
        (axes[2][1] > 0 ? 1 : -1) * 132 * scale[2],
      );
    put("psu", null, away, {
      ...more,
      room: [boxThrough(above, [-60, -60, -12, 60, 60, 12])],
      base: above,
      mesh: "frame",
      lit: false,
      hue: 0,
      opens: lifts,
      tags: [["fan", ...through(above, [40, 20, 8])]],
    });
    put("psu", null, away, { ...more, base: above, mesh: "blades", opens: lifts });
  }
  /** A box after a turn, as the box that holds it. */
  const boxThrough = (m, b) => {
    const corners = times(8, (i) => through(m, [b[i & 1 ? 3 : 0], b[i & 2 ? 4 : 1], b[i & 4 ? 5 : 2]]));
    return [0, 1, 2, 3, 4, 5].map((k) => Math[k < 3 ? "min" : "max"](...corners.map((c) => c[k % 3])));
  };

  const PUMP_AWAY = [-10, 30, 200];
  /** The closed loop: a radiator on its wall, the pump on the processor and two hoses between them. In a `tight` case they go by the back, away from the supply. */
  function loop(put, wall, place, inside, [cx, cy, z], at, [W, , D], tight) {
    const n = Math.min(wall.at.length, place === "rear" ? 1 : 3),
      along = wall.axis === 1 ? 0 : 1,
      over = 3 - wall.axis - along;
    const tank = place === "rear" ? 7 : along ? 18 : Math.min(18, W - 62 - wall.at[n - 1][0]),
      near = Math.max(215 - D, 0); // how much closer the glass is than usual
    const from = at(wall, 0, inside),
      last = at(wall, n - 1, inside),
      o = [0, 0, 0],
      s = [0, 0, 0],
      long = n * STEP - 4;
    o[along] = Math.min(from[along], last[along]) - 60;
    s[along] = long;
    o[over] = from[over] - 60;
    s[over] = 120;
    o[wall.axis] = wall.into > 0 ? from[wall.axis] : from[wall.axis] - RADIATOR;
    s[wall.axis] = RADIATOR;
    const r = new Solid(),
      block = (start, length, margin, thin, cut) => {
        const [p, q] = [[...o], [...s]];
        p[along] += start;
        q[along] = length;
        p[over] += margin;
        q[over] -= 2 * margin;
        p[wall.axis] += thin;
        q[wall.axis] -= 2 * thin;
        r.box(...p, ...q, cut);
      };
    r.look("#1c2022", 0.5);
    block(0, long, 0, 5, 1);
    for (const m of [0, 112]) {
      const [p, q] = [[...o], [...s]];
      p[over] += m;
      q[over] = 8;
      r.box(...p, ...q, 1);
    }
    r.look("#646b6e", 0.75);
    for (let k = 0; k < long / 4 - 1; k++) block(3 + k * 4, 0.9, 8, 1, 0);
    r.look("#2f3639", 0.6);
    block(-tank, tank, 0, 0, 4);
    block(long, tank, 0, 0, 4);
    const pin = o.map((v, i) => v + s[i] / 2);
    pin[wall.axis] = wall.into > 0 ? o[wall.axis] + RADIATOR : o[wall.axis];
    pin[along] = o[along] + (place === "rear" ? long * 0.8 : tight ? -tank * 0.66 : long + tank * 0.66);
    if (place === "bottom") pin[over] = Math.min(pin[over] + 40, D - 60); // in front of the video card
    put("cpu", r, wall.out, { far: true });

    const pump = new Solid()
      .look("#282d30", 0.5)
      .box(cx - 34, cy - 34, z, 68, 68, 9, 6)
      .look("#8f9497", 0.85);
    for (const x of [-28, 28]) for (const y of [-28, 28]) pump.round([cx + x, cy + y, z + 9], 2, 4, 3, 0, 18);
    pump
      .look("#1f2326", 0.5)
      .round([cx, cy, z + 9], 2, 31.5, 37, 0, 64)
      .look("#33393c", 0.75)
      .round([cx, cy, z + 14], 2, 33, 3, 0, 64)
      .round([cx, cy, z + 40], 2, 33.6, 7, 30, 64);
    pump
      .look("#07090a", 0.97)
      .round([cx, cy, z + 46], 2, 30, 2.4, 0, 64)
      .look(INK, 0.26, 0)
      .round([cx, cy, z + 46.6], 2, 32.4, 1.6, 29.6, 72, 0.6);
    pump.look(INK, 0.2, 0.1).box(cx - 11, cy - 13.4, z + 48.4, 22, 1.4, 0.4, 0);
    put("cpu", pump, PUMP_AWAY, { opens: [0, 40, 130], lid: true, face: [0, 0, 1], pin: [cx - 16, cy + 18, z + 48.6] });
    put("cpu", null, PUMP_AWAY, {
      opens: [0, 40, 130],
      lid: true,
      live: true,
      label: { text: " ", at: [cx - 22, cy - 8, z + 49], w: 44, h: 19, middle: true },
    });

    const hoses = new Solid().look("#101214", 0.5),
      left = place === "rear" || tight;
    for (const k of [0, 1]) {
      const end = [...pin],
        start = [cx + (left ? -31 : 31), cy + (left ? 8 : -10) + k * 18, z + 42];
      end[over] += k ? 14 : -14;
      const bend =
        tight && place === "top"
          ? [-40, 0, 90]
          : {
              top: [70, 0, 110],
              front: [70, 0, 90],
              side: [80, 0, 120],
              bottom: [130, 0, 170 - near * 1.5],
              rear: [-26, 0, 50],
            }[place];
      const reach =
        tight && place === "top"
          ? [6, -60, 0]
          : {
              top: [14, -130, 0],
              front: [-120, 16, 0],
              side: [0, 8, 100],
              bottom: [0, 170, 60 - near],
              rear: [40, 0, 0],
            }[place];
      hoses.hose(start, add(start, bend), add(end, reach), end, 6, 16, 34);
    }
    put("cpu", hoses, undefined, { fades: true });
  }

  /**
   * What the small ones have on their motherboard, lying down. `at` says where: the corner of each
   * thing, `[x, z]`, the middle of a fan, and from where to where the pipes go.
   */
  function insides(put, pc, at) {
    const rise = (mm) => [0, mm, 0],
      [bx, bz, bw, bd] = at.board;
    const m = new Solid().look("#15191b", 0.5).box(bx, 4, bz, bw, 1.6, bd, 0.3);
    m.look("#0d0f11", 0.4);
    for (const [x, z, w, d] of at.chips) m.box(x, 5.6, z, w, 1.6, d, 0.3);
    m.look("#22292b", 0.7);
    for (let k = 0; k < 7; k++) m.box(at.cpu[0] - 22, 5.5, at.cpu[1] + 58 + k * 3, bw * 0.45, 0.3, 0.9, 0);
    m.look("#8a7a55", 0.8);
    for (let k = 0; k < at.caps[2]; k++) m.round([at.caps[0] + k * 12, 5.6, at.caps[1]], 1, 2.4, 3, 0, 12);
    put("board", m, undefined, { pin: at.boardPin });
    const chip = (key, [x, z], w, d, more) =>
        put(
          key,
          new Solid()
            .look("#24282a", 0.5)
            .box(x, 6, z, w, 2, d, 0.4)
            .look("#b9bdbe", 0.9)
            .box(x + 6, 8, z + 6, w - 12, 1.4, d - 12, 0.4),
          rise(70),
          more,
        ),
      [cx, cz] = at.cpu;
    chip("cpu", at.cpu, 42, 34, { pin: [cx + 12, 9.6, cz + 18], die: true });
    tiles(pc.cores, 28, 20).forEach(([x, z, w, d], i) =>
      put("cpu", new Solid().look("#8c9092", 0.6).box(cx + 7 + x, 9.4, cz + 7 + z, w, 0.8, d, 0.1), rise(70), {
        core: i,
      }),
    );
    pc.gpus
      .slice(0, 1)
      .forEach((_, i) => chip(`gpu${i}`, at.gpu, 42, 42, { i, pin: [at.gpu[0] + 22, 9.6, at.gpu[1] + 20] }));
    const pipes = new Solid().look("#b98a62", 0.95),
      [[x, z], [X, Z]] = at.pipes,
      bend = Math.min((X - x) / 6, 28);
    for (const k of [0, 9])
      pipes.hose(
        [x, 13.5, z + k],
        [x + bend, 13.5, z + 16 + k],
        [X - bend, 13.5, Z + 16 + k],
        [X, 13.5, Z + k],
        2.6,
        10,
        26,
      );
    put(null, pipes, rise(105));
    at.fans.forEach(([fx, fz], i) => {
      const s = new Solid().look("#1f2326", 0.5).round([fx, 5.6, fz], 1, 37, 10, 33.5, 48),
        g = pc.fans[i] ?? pc.fans[0],
        own = pc.fans[i] ? i : 0;
      put("fans", s, rise(125), { i: own, spot: i, unknown: !g, pin: [fx + (i ? 20 : -20), 15.6, fz - 22] });
      put("fans", null, rise(125), {
        i: own,
        spot: i,
        unknown: !g,
        mesh: "blades",
        spins: true,
        bounds: [],
        base: basis([0.6, 0, 0], [0, 0, -0.6], [0, 0.42, 0], [fx, 10, fz]),
      });
    });
    pc.ram.slice(0, 2).forEach((_, i) => {
      const s = new Solid(at.ram[i][0], 6, at.ram[i][1])
        .look("#17302a", 0.4)
        .box(0, 0, 0, 68, 1.2, 30, 0.2)
        .look("#0d0f11", 0.45);
      for (let k = 0; k < 4; k++) s.box(5 + k * 15.6, 1.2, 7, 11, 1.4, 15, 0.3);
      put("ram", s.look("#b8964a", 0.8).box(2, 0, 30, 64, 1.2, 2, 0.1), rise(48), { i });
    });
    pc.disks
      .map((kind, i) => [kind, i])
      .filter(([kind]) => kind !== "USB")
      .slice(0, 2)
      .forEach(([, i], k) =>
        put(
          "disks",
          new Solid(at.disks[k][0], 6, at.disks[k][1])
            .look("#17302a", 0.4)
            .box(0, 0, 0, 80, 1.2, 22, 0.2)
            .look("#0d0f11", 0.45)
            .box(8, 1.2, 3, 13, 1.6, 16, 0.4)
            .box(25, 1.2, 3, 19, 1.6, 16, 0.4)
            .box(50, 1.2, 3, 19, 1.6, 16, 0.4),
          rise(48),
          { i },
        ),
      );
  }
  /** The external supply of the ones that have it, with its cable. */
  const brickOf = (x, z, end) =>
    new Solid()
      .look("#1f2326", 0.45)
      .box(x, 0, z, 55, 28, 125, 5)
      .look("#101214", 0.4)
      .hose([x + 28, 14, z], [x + 28, 14, z - 60], [end[0] + 39, end[1], end[2] - 10], end, 2.4, 10, 30);

  /** Lying open on the table, seen through its keyboard. */
  function laptop(pc) {
    const pieces = [],
      put = (key, solid, away = [0, 0, 0], more = {}) => pieces.push({ key, solid, away, base: STILL, ...more }),
      rise = (mm) => [0, mm, 0];
    const shell = new Solid().look("#4c5255", 0.6).box(0, 0, 0, 360, 3, 250, 1.4);
    for (const b of [
      [0, 3, 0, 3, 14, 250],
      [357, 3, 0, 3, 14, 250],
      [3, 3, 0, 354, 14, 3],
      [3, 3, 247, 354, 14, 3],
    ])
      shell.box(...b, 0.8);
    for (const x of [60, 260]) shell.look("#1b1e20", 0.5).box(x, 14, -6, 40, 7, 8, 2);
    put(null, shell, undefined, { shell: true });
    const tilt = 0.32,
      lid = new Solid()
        .look("#4c5255", 0.6)
        .box(0, 0, -5, 360, 224, 5, 1.6)
        .look("#0e1113", 0.95)
        .box(6, 10, 0, 348, 206, 0.6, 0.2);
    put(null, lid, undefined, {
      shell: true,
      base: basis([1, 0, 0], [0, Math.cos(tilt), -Math.sin(tilt)], [0, Math.sin(tilt), Math.cos(tilt)], [0, 19, 0]),
    });
    const deck = new Solid().look("#a9b1b4", 1).box(0, 17, 0, 360, 2, 250, 0.8);
    for (let r = 0; r < 5; r++)
      for (let k = 0; k < 14; k++) deck.box(30 + k * 21.6, 19, 30 + r * 20, 18.6, 1.2, 17, 0.4);
    deck.box(120, 19, 156, 120, 0.6, 74, 0.4);
    put(null, deck, rise(150), { glass: true });
    insides(put, pc, {
      board: [16, 14, 328, 112],
      chips: [
        [100, 24, 10, 10],
        [172, 60, 12, 12],
        [250, 62, 8, 8],
      ],
      caps: [110, 78, 12],
      boardPin: [250, 6, 112],
      cpu: [118, 34],
      gpu: [204, 32],
      pipes: [
        [96, 30],
        [264, 30],
      ],
      fans: [
        [54, 56],
        [306, 56],
      ],
      ram: [
        [108, 86],
        [184, 86],
      ],
      disks: [
        [262, 102],
        [20, 102],
      ],
    });
    const battery = new Solid().look("#1b1e20", 0.4);
    for (let k = 0; k < 4; k++) battery.box(40 + k * 70.5, 4, 142, 68.5, 8, 94, 2.5);
    put("battery", battery, rise(30));
    put("psu", brickOf(412, 70, [363.4, 9, 24]), [40, 0, 0], { pin: [440, 28, 150] });
    return {
      pieces,
      free: [],
      room: {},
      missing: 0,
      lamps: [],
      box: [
        [0, 0, -70],
        [470, 235, 250],
      ],
      floor: 0,
      home: [0.35, 0.72],
      middle: [225, 60, 120],
      sides: [
        ["fans", "cpu", "ram", "board"],
        ["gpu", "disks", "psu"],
      ],
    };
  }

  /** A box that fits in a hand, with its cover off and its supply beside it. */
  function smallPc(pc) {
    const pieces = [],
      put = (key, solid, away = [0, 0, 0], more = {}) => pieces.push({ key, solid, away, base: STILL, ...more }),
      W = 214,
      D = 206,
      H = 52,
      skin = pc.white ? WHITE : DARK;
    const shell = new Solid().look(skin, 0.45).box(0, 0, 0, W, 3, D, 2);
    for (const b of [
      [0, 3, 0, 4, H, D],
      [W - 4, 3, 0, 4, H, D],
      [4, 3, 0, W - 8, H, 4],
      [4, 3, D - 4, W - 8, H, 4],
    ])
      shell.box(...b, 1.4);
    // What it offers at the front, and the feet.
    shell.look("#0c0e10", 0.5);
    for (const [x, w] of [
      [34, 16],
      [60, 16],
      [88, 10],
    ])
      shell.box(x, 22, D, w, 7, 0.8, 0.3);
    shell.look(INK, 0.3, 0.55).round([W - 32, 26, D], 2, 7, 1, 4.6, 28);
    shell.look("#101214", 0.2);
    for (const x of [14, W - 34]) for (const z of [14, D - 34]) shell.box(x, -4, z, 20, 4, 20, 2);
    put(null, shell, undefined, { shell: true });
    const cover = new Solid().look("#a9b1b4", 1).box(0, H + 3, 0, W, 3, D, 1.4);
    for (let k = 0; k < 14; k++) cover.box(28 + k * 11.6, H + 6, 24, 5, 0.6, 76, 0.2);
    put(null, cover, [0, 170, 0], { glass: true });
    insides(put, pc, {
      board: [10, 10, 194, 184],
      chips: [
        [176, 88, 12, 12],
        [188, 34, 9, 9],
        [104, 20, 8, 8],
      ],
      caps: [174, 110, 3],
      boardPin: [192, 6, 140],
      cpu: [124, 32],
      gpu: [124, 74],
      pipes: [
        [98, 22],
        [186, 22],
      ],
      fans: [[56, 58]],
      ram: [
        [20, 120],
        [98, 120],
      ],
      disks: [
        [20, 162],
        [108, 162],
      ],
    });
    put("psu", brickOf(282, 40, [W + 3.4, 16, 30]), [40, 0, 0], { pin: [310, 28, 120] });
    return {
      pieces,
      free: [],
      room: {},
      missing: 0,
      lamps: [],
      box: [
        [0, -4, 0],
        [338, 58, D],
      ],
      floor: -4,
      home: [0.32, 0.86],
      middle: [168, 20, 100],
      sides: [
        ["fans", "cpu", "disks", "ram"],
        ["gpu", "board", "psu"],
      ],
    };
  }

  /** Seen from its back, without the cover: that is where the PC is, behind its screen. */
  function allInOne(pc) {
    const pieces = [],
      put = (key, solid, away = [0, 0, 0], more = {}) => pieces.push({ key, solid, away, base: STILL, ...more }),
      W = 540,
      D = 326,
      skin = pc.white ? WHITE : DARK;
    const shell = new Solid()
      .look(skin, 0.45)
      .box(0, 0, 0, W, 3, D, 2)
      .look("#0b0d0f", 0.95)
      .box(6, -5, 6, W - 12, 5, D - 12, 0.6);
    shell.look(skin, 0.45);
    for (const b of [
      [0, 3, 0, 5, 24, D],
      [W - 5, 3, 0, 5, 24, D],
      [5, 3, 0, W - 10, 24, 5],
      [5, 3, D - 5, W - 10, 24, 5],
    ])
      shell.box(...b, 1.4);
    shell.look("#14171a", 0.3);
    for (const x of [26, W - 116]) shell.box(x, 4, D - 46, 90, 14, 30, 4); // the speakers
    put(null, shell, undefined, { shell: true });
    put(null, new Solid().look("#a9b1b4", 1).box(0, 27, 0, W, 3, D, 1.4), [0, 190, 0], { glass: true });
    insides(put, pc, {
      board: [140, 24, 260, 186],
      chips: [
        [366, 120, 14, 14],
        [156, 44, 12, 12],
        [158, 110, 9, 9],
        [372, 60, 10, 10],
      ],
      caps: [206, 98, 10],
      boardPin: [380, 6, 190],
      cpu: [214, 50],
      gpu: [296, 46],
      pipes: [
        [120, 42],
        [420, 42],
      ],
      fans: [
        [78, 64],
        [462, 64],
      ],
      ram: [
        [176, 128],
        [252, 128],
      ],
      disks: [
        [166, 178],
        [258, 178],
      ],
    });
    const supply = new Solid().look("#1f2326", 0.45).box(412, 4, 124, 106, 18, 128, 2.5).look("#4e5558", 0.7);
    for (let k = 0; k < 9; k++) supply.box(420 + k * 10.6, 22, 134, 5, 0.8, 70, 0.2);
    put("psu", supply, [0, 60, 0], { pin: [470, 22.8, 226] });
    const TOP = D + 84; // from the table to its upper edge
    for (const p of pieces) lift(p, TOP);
    const foot = new Solid().look(skin, 0.5).box(170, 0, -70, 200, 5, 170, 2).box(238, 5, -34, 64, 96, 14, 3);
    pieces.push({ key: null, solid: foot, away: [0, 0, 0], base: STILL, shell: true });
    return {
      pieces,
      free: [],
      room: {},
      missing: 0,
      lamps: [],
      box: [
        [0, 0, -70],
        [W, TOP, 100],
      ],
      floor: 0,
      home: [0.42, 0.14],
      middle: [W / 2, TOP / 2 + 20, 14],
      sides: [
        ["fans", "cpu", "ram", "board"],
        ["gpu", "disks", "psu"],
      ],
    };
  }
  /** Puts upright something that was lying down: what looked up looks at whoever sees it, and its far side is up, at `top`. */
  function lift(p, top) {
    const turned = ([x, y, z]) => [x, -z, y],
      moved = (at) => add(turned(at), [0, top, 0]);
    if (p.solid) {
      const { v } = p.solid;
      for (let k = 0; k < v.length; k += 11)
        for (const [from, way] of [
          [k, moved],
          [k + 3, turned],
        ])
          [v[from], v[from + 1], v[from + 2]] = way([v[from], v[from + 1], v[from + 2]]);
      p.solid.boxes = p.solid.boxes.map(([x, y, z, X, Y, Z]) => [x, top - Z, y, X, top - z, Y]);
    } else {
      const column = (k) => [...p.base.slice(k * 4, k * 4 + 3)];
      p.base = basis(...[0, 1, 2].map((k) => turned(column(k))), moved(column(3)));
    }
    p.away = turned(p.away);
    if (p.pin) p.pin = moved(p.pin);
  }

  /* ---------- meshes that repeat ---------- */
  function fanFrame() {
    const s = new Solid().look("#212527", 0.4),
      N = 72,
      edge = (t) => {
        const c = Math.abs(Math.cos(t)),
          q = Math.abs(Math.sin(t));
        return 59.5 / (c ** 9 + q ** 9) ** (1 / 9);
      };
    const out = (t) =>
      unit([
        Math.sign(Math.cos(t)) * Math.abs(Math.cos(t)) ** 8,
        Math.sign(Math.sin(t)) * Math.abs(Math.sin(t)) ** 8,
        0,
      ]);
    for (let k = 0; k < N; k++) {
      const [a, b] = [k, k + 1].map((v) => (v / N) * Math.PI * 2),
        at = (t, r, z) => [Math.cos(t) * r, Math.sin(t) * r, z],
        [ea, eb] = [edge(a), edge(b)],
        n = (t, q = 1) => [Math.cos(t) * q, Math.sin(t) * q, 0];
      for (const z of [1, -1])
        s.quad(at(a, 57, 12 * z), at(b, 57, 12 * z), at(b, eb - 1.2, 12 * z), at(a, ea - 1.2, 12 * z), [0, 0, z]).quad(
          at(a, ea - 1.2, 12 * z),
          at(b, eb - 1.2, 12 * z),
          at(b, eb, 10.8 * z),
          at(a, ea, 10.8 * z),
          [0, 0, z],
          n((a + b) / 2),
        );
      s.quad(at(a, 57, -12), at(b, 57, -12), at(b, 57, 12), at(a, 57, 12), n((a + b) / 2, -1));
      // Its side, with a groove along the middle.
      for (const [z, Z, r] of [
        [-10.8, -2.4, 0],
        [-2.4, 2.4, 1],
        [2.4, 10.8, 0],
      ])
        s.quad(at(a, ea - r, z), at(a, ea - r, Z), at(b, eb - r, Z), at(b, eb - r, z), out(a), out(b));
    }
    s.round([0, 0, -12], 2, 21, 6);
    for (const t of [0.6, 2.2, 3.75, 5.3]) {
      const [c, q] = [Math.cos(t), Math.sin(t)],
        [x, y] = [-q * 2.2, c * 2.2];
      for (const z of [-12, -8])
        s.quad(
          [c * 20 - x, q * 20 - y, z],
          [c * 20 + x, q * 20 + y, z],
          [c * 57 + x, q * 57 + y, z],
          [c * 57 - x, q * 57 - y, z],
          [0, 0, z < -10 ? -1 : 1],
        );
    }
    for (const x of [-52, 52])
      for (const y of [-52, 52])
        for (const z of [11.6, -12.2])
          s.look("#101214", 0.15)
            .round([x, y, z], 2, 5, 0.6, 0, 20)
            .look("#8f9497", 0.85)
            .round([x, y, z + (z > 0 ? 0.6 : -0.3)], 2, 2.8, 0.3, 0, 12);
    return s;
  }
  const fanRing = () => new Solid().look("#cfd3d4", 0.3, 0).round([0, 0, 11.1], 2, 57, 1, 53.6, 72, 0.35);
  /** `ringed`: with a ring that joins the tips of its blades. */
  function fanBlades(count, wide, ringed) {
    const s = new Solid()
        .look("#23272a", 0.45)
        .round([0, 0, -6], 2, 20, 15, 0, 48)
        .look("#2f3538", 0.5)
        .round([0, 0, 9], 2, 18.6, 0.8, 0, 48)
        .look("#6a7275", 0.85)
        .round([0, 0, 9.8], 2, 12.5, 0.5, 11.4, 48),
      R = 10,
      V = 6,
      tip = ringed ? 35.4 : 36;
    if (ringed) s.look("#2b3033", 0.55).round([0, 0, -7], 2, 55, 12, 53.4, 72);
    s.look("#2f3538", 0.5);
    for (let b = 0; b < count; b++) {
      const at = (u, v) => {
        const r = 18 + u * tip,
          t = (b / count) * Math.PI * 2 + u * (0.3 + 0.42 * u) + (v - 0.5) * wide * (0.86 + 0.24 * Math.sin(u * 2.6));
        return [Math.cos(t) * r, Math.sin(t) * r, (0.5 - v) * (17 - 5 * u) + Math.sin(v * Math.PI) * 2.8];
      };
      const normal = (u, v) =>
        unit(cross(sub(at(u + 0.01, v), at(u - 0.01, v)), sub(at(u, v + 0.01), at(u, v - 0.01))));
      for (let i = 0; i < R; i++)
        for (let j = 0; j < V; j++)
          for (const [u, v] of [
            [i, j],
            [i + 1, j],
            [i + 1, j + 1],
            [i, j],
            [i + 1, j + 1],
            [i, j + 1],
          ])
            s.p(at(u / R, v / V), normal(u / R, v / V));
    }
    return s;
  }
  /** What makes a fan turn: four coils of copper on their irons, over a little board, and the axle. */
  function fanStator() {
    const s = new Solid()
      .look("#17302a", 0.4)
      .round([0, 0, -6], 2, 18, 1.4, 0, 40)
      .look("#6a7275", 0.8)
      .round([0, 0, -4.6], 2, 5, 12, 0, 28)
      .look("#c9cccb", 0.95)
      .round([0, 0, -4.6], 2, 1.8, 18, 0, 18);
    for (const t of [0, 1, 2, 3]) {
      const [c, q] = [Math.cos((t * Math.PI) / 2 + 0.78), Math.sin((t * Math.PI) / 2 + 0.78)],
        at = (r) => [c * r, q * r, 0.4];
      s.look("#8f9497", 0.7).hose(at(4), at(8), at(12), at(16.4), 2.2, 8, 4).look("#b98a62", 0.95);
      for (let k = 0; k < 5; k++)
        s.hose(at(7 + k * 1.6), at(7.4 + k * 1.6), at(7.8 + k * 1.6), at(8.3 + k * 1.6), 4.2, 12, 2);
      s.look("#5a6265", 0.7).box(c * 16 - 2.6, q * 16 - 2.6, -2.6, 5.2, 5.2, 6, 0.8);
    }
    return s;
  }

  return { AIR, layout, shape, placeIn, radiatorIn, fanFrame, fanRing, fanBlades, fanStator };
})();
