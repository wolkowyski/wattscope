"use strict";
/**
 * The PC in three dimensions, with WebGL 2 and nothing else. `layout` decides what goes where, in
 * millimetres and without drawing anything, so a test can check that no part goes through another
 * one. `start` draws it.
 *
 * x: from the back of the case to its front. y: up. z: towards whoever looks at the open side.
 */
const Pc3d = (() => {
  /* ---------- maths ---------- */
  const add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k), sub = (a, b) => a.map((v, i) => v - b[i]);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
  // Matrices by columns, as WebGL wants them.
  const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
  const basis = (x, y, z, o = [0, 0, 0]) => new Float32Array([...x, 0, ...y, 0, ...z, 0, ...o, 1]);
  const STILL = basis([1, 0, 0], [0, 1, 0], [0, 0, 1]);
  const spun = (t) => { const [s, c] = [Math.sin(t), Math.cos(t)]; return basis([c, s, 0], [-s, c, 0], [0, 0, 1]); };
  const through = (m, p) => [0, 1, 2].map((i) => m[i] * p[0] + m[4 + i] * p[1] + m[8 + i] * p[2] + m[12 + i]);
  const linear = (hex) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);
  /** The colour of a light by its place on the wheel, the same as in the shader. */
  const rainbow = (h) => [0, 2 / 3, 1 / 3].map((shift) => { const t = (((h + shift) % 1) + 1) % 1, v = Math.min(Math.max(Math.abs(t * 6 - 3) - 1, 0), 1); return (1 + (v - 1) * 0.92) ** 1.6; });
  const eased = (k) => k < 0.5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2;
  const times = (n, make) => Array.from({ length: n }, (_, i) => make(i));

  /* ---------- solids ---------- */
  /** Triangles of a part, and the boxes they take up: `[x, y, z, x2, y2, z2]`. */
  class Solid {
    constructor(...from) { this.v = []; this.boxes = []; this.o = from.length ? from : [0, 0, 0]; this.look("#3a3f43"); }
    /** `gloss`: 0 matt, 1 polished metal. `led`: hue of a light, or null. */
    look(color, gloss = 0.35, led = null) { this.c = linear(color); this.g = gloss; this.e = led == null ? 0 : 1 + led; return this; }
    p(p, n, e = this.e) { this.v.push(p[0] + this.o[0], p[1] + this.o[1], p[2] + this.o[2], n[0], n[1], n[2], this.c[0], this.c[1], this.c[2], this.g, e); }
    quad(a, b, c, d, n, m = n) { this.p(a, n); this.p(b, n); this.p(c, m); this.p(a, n); this.p(c, m); this.p(d, m); return this; }
    fills(from, to) { this.boxes.push([...add(from, this.o), ...add(to, this.o)]); }
    /** What plugs into another part goes into it on purpose. */
    plug(...box) { this.box(...box); this.boxes.pop(); return this; }
    /** A box with its edges cut by `r`. */
    box(x, y, z, w, h, d, r = 1) {
      r = Math.min(r, w / 2, h / 2, d / 2);
      const o = [x, y, z], s = [w, h, d], cut = r > 0.05;
      this.fills(o, add(o, s));
      const at = (k, axis) => k.map((side, i) => o[i] + (side ? s[i] : 0) + (i === axis ? 0 : side ? -r : r));
      for (let a = 0; a < 3; a++) for (const side of [0, 1]) {
        const [b, c] = [(a + 1) % 3, (a + 2) % 3], corner = (i, j) => { const q = [0, 0, 0]; q[a] = side; q[b] = i; q[c] = j; return at(q, a); }, n = [0, 0, 0];
        n[a] = side ? 1 : -1;
        this.quad(corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1), n);
        if (cut) for (const other of [0, 1]) {
          const edge = (j, axis) => { const u = [0, 0, 0]; u[a] = side; u[b] = other; u[c] = j; return at(u, axis); }, m = [0, 0, 0];
          m[a] = side ? 0.707 : -0.707; m[b] = other ? 0.707 : -0.707;
          this.quad(edge(0, a), edge(1, a), edge(1, b), edge(0, b), m);
        }
      }
      if (cut) for (let i = 0; i < 8; i++) { const k = [i & 1, i >> 1 & 1, i >> 2 & 1], n = unit(k.map((v) => v ? 1 : -1)); for (const a of [0, 1, 2]) this.p(at(k, a), n); }
      return this;
    }
    /** A disc with thickness along an axis; `inner` makes it a ring. `hue` spreads the light around it. */
    round(c, axis, r, len, inner = 0, sides = 40, hue = 0) {
      const [i, j] = [(axis + 1) % 3, (axis + 2) % 3], at = (t, q, h) => { const p = [...c]; p[axis] += h; p[i] += Math.cos(t) * q; p[j] += Math.sin(t) * q; return p; };
      const out = (t, k) => { const n = [0, 0, 0]; n[i] = Math.cos(t) * k; n[j] = Math.sin(t) * k; return n; }, up = [0, 0, 0], down = [0, 0, 0], led = this.e;
      up[axis] = 1; down[axis] = -1;
      const from = c.map((v, k) => k === axis ? v : v - r), to = c.map((v, k) => k === axis ? v + len : v + r);
      this.fills(from, to);
      for (let k = 0; k < sides; k++) {
        const [a, b] = [k, k + 1].map((v) => v / sides * Math.PI * 2);
        if (led && hue) this.e = led + (Math.sin(a) * 0.5 + 0.5) * hue;
        const wall = (q, s) => { const [na, nb] = [out(a, s), out(b, s)]; this.p(at(a, q, 0), na); this.p(at(b, q, 0), nb); this.p(at(b, q, len), nb); this.p(at(a, q, 0), na); this.p(at(b, q, len), nb); this.p(at(a, q, len), na); };
        wall(r, 1);
        if (inner) wall(inner, -1);
        this.quad(at(a, inner, len), at(b, inner, len), at(b, r, len), at(a, r, len), up);
        this.quad(at(a, inner, 0), at(b, inner, 0), at(b, r, 0), at(a, r, 0), down);
      }
      this.e = led;
      return this;
    }
    /** Lays it on its side, from where it was, `[y, z]`, to where it goes: what looked down looks to the front. */
    stand([y, z], [toY, toZ]) {
      const { v } = this, turned = (a, b) => [toY + b - z, toZ + y - a];
      for (let k = 0; k < v.length; k += 11) { [v[k + 1], v[k + 2]] = turned(v[k + 1], v[k + 2]); [v[k + 4], v[k + 5]] = [v[k + 5], -v[k + 4]]; }
      this.boxes = this.boxes.map(([x, a, b, X, A, B]) => { const [low, near] = turned(A, b), [high, far] = turned(a, B); return [x, low, near, X, high, far]; });
      return this;
    }
    /** A cable or a hose along a Bézier curve. */
    hose(a, b, c, d, r, sides = 10, steps = 22) {
      const at = (t) => a.map((_, i) => (1 - t) ** 3 * a[i] + 3 * t * (1 - t) ** 2 * b[i] + 3 * t * t * (1 - t) * c[i] + t ** 3 * d[i]);
      let last = null, before = null, side = [0, 0, 1];
      for (let s = 0; s <= steps; s++) {
        const p = at(s / steps), dir = unit(sub(at(Math.min(s / steps + 0.01, 1)), at(Math.max(s / steps - 0.01, 0))));
        const flat = cross(dir, side), u = unit(Math.hypot(...flat) < 0.05 ? cross(dir, [1, 0, 0]) : flat), v = cross(dir, u);
        side = unit(cross(u, dir));
        const ring = times(sides + 1, (k) => { const t = k / sides * Math.PI * 2, n = add(u.map((q) => q * Math.cos(t)), v, Math.sin(t)); return [add(p, n, r), n]; });
        if (last) {
          for (let k = 0; k < sides; k++) { const [A, B, C, D] = [last[k], last[k + 1], ring[k + 1], ring[k]]; for (const q of [A, B, C, A, C, D]) this.p(...q); }
          this.fills(p.map((q, i) => Math.min(q, before[i]) - r * 0.8), p.map((q, i) => Math.max(q, before[i]) + r * 0.8));
        }
        [last, before] = [ring, p];
      }
      return this;
    }
  }

  /* ---------- cases ---------- */
  const FAN = 24, RADIATOR = 27, STEP = 124; // thickness of a fan and of a radiator, and from one fan to the next
  const row = (n, from, step, other) => times(n, (k) => [from + k * step, other]);
  /** `top`: from the case to the motherboard. `walls`: what holds fans; `at` has the centre of each place along the other two axes. */
  const CASES = {
    mid: { size: [450, 480, 215], back: 0, top: 40, walls: {
      rear: { axis: 0, wall: 4, into: 1, at: [[360, 115]], out: [-130, 30, 0] },
      top: { axis: 1, wall: 474, into: -1, at: row(3, 90, STEP, 115), out: [0, 120, 0] },
      bottom: { axis: 1, wall: 107, into: 1, at: row(2, 90, STEP, 115), out: [0, -190, 150] },
      front: { axis: 0, wall: 444, into: -1, at: row(3, 360, -STEP, 115), out: [130, 0, 0] },
    } },
    full: { size: [530, 570, 235], back: 0, top: 60, walls: {
      rear: { axis: 0, wall: 4, into: 1, at: [[440, 125]], out: [-130, 30, 0] },
      top: { axis: 1, wall: 564, into: -1, at: row(3, 125, STEP, 125), out: [0, 120, 0] },
      bottom: { axis: 1, wall: 107, into: 1, at: row(3, 90, STEP, 125), out: [0, -190, 150] },
      front: { axis: 0, wall: 524, into: -1, at: row(4, 450, -STEP, 125), out: [130, 0, 0] },
    } },
    dual: { size: [470, 470, 215], back: -112, top: 100, walls: {
      rear: { axis: 0, wall: 4, into: 1, at: row(2, 395, -127, 115), out: [-130, 30, 0] },
      top: { axis: 1, wall: 464, into: -1, at: row(3, 124, STEP, 146), out: [0, 120, 0] },
      bottom: { axis: 1, wall: 6, into: 1, at: row(3, 124, STEP, 146), out: [0, -130, 0] },
      side: { axis: 2, wall: 3, into: 1, at: times(3, (k) => [400, 359 - k * STEP]), out: [120, 0, 70] },
    } },
    // Only the smallest motherboard, with the supply in front of it.
    mini: { size: [384, 344, 192], back: 0, top: 66, radiators: ["top", "rear"], walls: {
      rear: { axis: 0, wall: 4, into: 1, at: [[190, 117]], out: [-130, 30, 0] },
      top: { axis: 1, wall: 338, into: -1, at: row(2, 106, STEP, 117), out: [0, 120, 0] },
      bottom: { axis: 1, wall: 7, into: 1, at: row(2, 92, STEP, 117), out: [0, -130, 0] },
      front: { axis: 0, wall: 378, into: -1, at: row(2, 200, -STEP, 117), out: [130, 0, 0] },
    } },
  };
  const radiatorsOf = (box) => CASES[box].radiators ?? Object.keys(CASES[box].walls);
  const BOARDS = { atx: [244, 305], matx: [244, 244], itx: [170, 170] };
  /** Where an M.2 drive goes: from the left of the board, and down from its top. */
  const M2 = { atx: [[34, 134], [34, 188], [34, 246], [128, 272]], matx: [[34, 134], [34, 188]], itx: [[34, 134]] };
  const FACING = [
    { 1: [[0, 0, -1], [0, 1, 0], [1, 0, 0]], "-1": [[0, 0, 1], [0, 1, 0], [-1, 0, 0]] },
    { 1: [[1, 0, 0], [0, 0, -1], [0, 1, 0]], "-1": [[1, 0, 0], [0, 0, 1], [0, -1, 0]] },
    { 1: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] },
  ];
  const DARK = "#232629", WHITE = "#bcc0be", STEEL = "#8f9497", INK = "#e6e8e8";

  /** The name that this case gives to a place: beside the motherboard there is a front only in a tower. */
  const placeIn = (box, place) => CASES[box].walls[place] ? place : place === "front" ? "side" : place === "side" ? "front" : place;

  /**
   * `pc`: `{ form, box, board, water, radiator, white, ram: [slot], gpus: [name], cards: [{ fans, thick }], glow, upright, disks: [kind], psu, cores: [slow], fans: [{ place, count, lit, unknown, flow, colour }], strips, open }`.
   * `form`: `desktop`, `mini`, `aio` or `laptop`. Only the first one is built by the user. `cores`: whether each one is of the efficient kind.
   * `cards`: how many fans each video card has, from 1 to 3, and the slots it takes, from 2 to 4. `glow`: its lights, `off`, `fans` or only along its edge.
   * `upright`: it shows its fans behind the glass.
   * `open` leaves room for the fans that could still be added.
   * Returns the pieces, the free places, how many fans fit in each wall and whether the video card could be upright.
   */
  function layout(pc) {
    const made = { laptop, mini: smallPc, aio: allInOne }[pc.form]?.(pc) ?? tower(pc);
    return pc.desk ? withDesk(made, pc.desk) : made;
  }
  /** The monitors, the keyboard and the mouse beside the PC. `names`: the ones of the monitors, up to three. */
  function withDesk(made, names) {
    const { pieces, floor } = made, [[, , back], [W, , D]] = made.box, put = (key, solid, more = {}) => pieces.push({ key, solid, away: [0, 0, 0], base: STILL, ...more });
    const wide = 560, high = 322, gap = 26, from = W + 90, count = Math.max(Math.min(names.length, 3), 1);
    for (let i = 0; i < names.slice(0, 3).length; i++) {
      const x = from + i * (wide + gap), y = floor + 128, z = back + 20;
      const m = new Solid().look("#1b1e20", 0.5).box(x, y, z, wide, high, 16, 3).look("#0f1a26", 0.95).box(x + 6, y + 14, z + 16, wide - 12, high - 20, 1, 0.3);
      m.look("#26292c", 0.55).box(x + wide / 2 - 22, floor + 8, z - 12, 44, 190, 11, 2).box(x + wide / 2 - 110, floor, z - 60, 220, 8, 170, 3);
      put("monitor", m, { i, pin: [x + wide * 0.5, y + high - 30, z + 17] });
      put("monitor", null, { i, live: true, label: { text: " ", at: [x + 40, y + high * 0.42, z + 17.6], w: wide - 80, h: 96, middle: true } });
      put("monitor", null, { i, label: { text: names[i], at: [x + 40, y + 34, z + 17.6], w: wide - 80, h: 22, middle: true } });
    }
    const middle = from + (count * (wide + gap) - gap) / 2, kx = middle - 250, kz = Math.max(back + 230, D + 40);
    put(null, new Solid().look("#17191b", 0.15).box(kx - 40, floor, kz - 24, 640, 2.4, 230, 1), { shell: true });
    const keys = new Solid().look("#2a2e31", 0.5).box(kx, floor + 2.4, kz, 390, 15, 128, 4);
    for (let r = 0; r < 5; r++) for (let k = 0; k < 15; k++) { if (r === 4 && k > 3 && k < 10) continue; keys.look(r === 4 ? "#3a3f43" : "#33383c", 0.3).box(kx + 10 + k * 24.8, floor + 17.4, kz + 9 + r * 22.4, 21.6, 7, 19.4, 2); }
    keys.box(kx + 10 + 4 * 24.8, floor + 17.4, kz + 9 + 4 * 22.4, 6 * 24.8 - 3.2, 7, 19.4, 2);
    put(null, keys, { shell: true });
    put(null, new Solid().look("#2a2e31", 0.5).box(kx + 450, floor + 2.4, kz + 14, 62, 32, 108, 14).look("#101214", 0.4).box(kx + 478, floor + 34.6, kz + 26, 6, 3, 18, 1), { shell: true });
    const right = Math.max(from + count * (wide + gap) - gap, kx + 600), front = kz + 206;
    return { ...made, box: [made.box[0], [right, Math.max(made.box[1][1], floor + 128 + high), Math.max(D, front)]], middle: [(made.box[0][0] + right) / 2, made.middle[1], made.middle[2]], home: [0.16, made.home[1]] };
  }
  /** Where each core goes on a chip of `w` by `h`, as `[x, y, w, h]`: four of the efficient ones take the place of a fast one. */
  function tiles(cores, w, h) {
    const mixed = cores.includes(true) && cores.includes(false), fast = mixed ? cores.filter((slow) => !slow).length : cores.length, cells = fast + Math.ceil((cores.length - fast) / 4);
    const columns = Math.ceil(Math.sqrt(cells * w / h)) || 1, lines = Math.ceil(cells / columns) || 1, cw = w / columns, ch = h / lines;
    let big = 0, small = 0;
    return cores.map((slow) => {
      const quarter = mixed && slow, cell = quarter ? fast + (small >> 2) : big++, corner = quarter ? small++ % 4 : 0, size = quarter ? 0.5 : 1;
      return [(cell % columns + (corner & 1) / 2) * cw, (Math.floor(cell / columns) + (corner >> 1) / 2) * ch, cw * size * 0.86, ch * size * 0.86];
    });
  }

  function tower(pc) {
    const body = CASES[pc.box], [W, H, D] = body.size, { back, walls } = body, dual = pc.box === "dual", mini = pc.box === "mini";
    if (mini) pc = { ...pc, board: "itx" };
    const [bw, bh] = BOARDS[pc.board], top = H - body.top, small = pc.board === "itx";
    const cx = 119, cy = top - 88; // the processor
    const pieces = [], free = [];
    const put = (key, solid, away = [0, 0, 0], more = {}) => { const piece = { key, solid, away, base: STILL, ...more }; pieces.push(piece); return piece; };

    put(null, caseOf(pc, top), undefined, { shell: true });
    // The cover of the second chamber turns into glass for whoever looks from behind.
    if (dual) put(null, new Solid().look(pc.white ? WHITE : DARK, 0.4).box(0, 0, back - 2, W, H, 2, 0.5), undefined, { shell: true, cover: true });
    const glass = new Solid().look("#a9b1b4", 1).box(2, 2, D, W - 2, H - 4, 3, 1);
    if (dual) glass.box(W, 2, 2, 3, H - 4, D - 2, 1);
    put(null, glass, undefined, { glass: true });
    if (pc.strips) put(null, stripsOf(body.size, dual || mini ? 10 : 111), undefined, { shell: true });
    put("board", boardOf(bw, bh, top, small), undefined, { pin: [14 + bw * 0.74, top - bh * (small ? 0.04 : 0.9), 12] });

    // The processor itself: only seen when its cooler comes off.
    const lifted = [0, 14, 95];
    put("cpu", new Solid().look("#b9bdbe", 0.9).box(cx - 22, cy - 22, 13, 44, 44, 4, 1.6), lifted, { die: true });
    tiles(pc.cores, 38, 38).forEach(([x, y, w, h], i) => put("cpu", new Solid().look("#8c9092", 0.6).box(cx - 19 + x, cy + 19 - y - h, 17, w, h, 0.8, 0.2), lifted, { core: i }));

    pc.ram.slice(0, small ? 2 : 4).forEach((slot, i) => {
      const n = small ? i : slot, s = new Solid(14 + (small ? 140 : 158) + n * 9.4 - 0.6, top - 152, 14).look("#2c3134", 0.72).box(0, 0, 0, 7.2, 133, 33, 1.4);
      s.look("#474d50", 0.8); for (let k = 0; k < 4; k++) s.box(-0.5, 12 + k * 30, 6, 8.2, 18, 20, 1);
      s.look("#b8964a", 0.8).plug(1.5, 4, -3, 4, 125, 4, 0.2);
      for (let k = 0; k < 10; k++) s.look(INK, 0.3, 0.05 * k + i * 0.08).box(0.4, 1 + k * 13.1, 33, 6.4, 13, 5.5, 0.9);
      put("ram", s, [10 + n * 14, 60, 80], { i });
    });

    const cards = pc.gpus.slice(0, small ? 1 : 2), cooled = pc.water ? radiatorIn(pc.box, pc.radiator) : null;
    // Upright it needs the whole height under the processor for itself, and two of them have to leave room for each other.
    const stands = cards.length === 1 && !mini && cooled !== "bottom", upright = pc.upright && stands, thickness = { 2: 38, 4: cards.length < 2 ? 68 : cooled === "bottom" ? 48 : 58 };
    cards.forEach((name, i) => {
      const { fans, thick } = pc.cards?.[i] ?? {}, T = thickness[thick] ?? 48;
      card(put, name, i, top - 166 - i * 66, [0, -26 - i * 90, 175], T, fans ?? 3, pc.glow, upright && { y: dual ? 78 : 136, z: D - 14 - T });
    });

    // Cables: the wide one of the motherboard goes through the tray, and the one of the processor over its corner.
    const wires = new Solid(), strand = (k) => wires.look(k % 3 ? "#202427" : STEEL, 0.3);
    for (let k = 0; k < 10; k++) for (const r of [0, 1]) strand(k).hose([14 + bw - 4, top - 102 - k * 4.8, 21 + r * 4], [14 + bw + 16, top - 102 - k * 4.8, 42 + r * 5], [276, top - 106 - k * 4.6, 34], [274 + r * 3, top - 107 - k * 4.6, 5], 1.9, 7, 14);
    for (let k = 0; k < 4; k++) for (const r of [0, 1]) strand(k).hose([25 + k * 4.4, top - 9, 18 + r * 4], [25 + k * 4.4, top - 6, 40 + r * 4], [25 + k * 4.4, top + 16, 34], [25 + k * 4.4, top + 14, 5], 1.8, 7, 12);
    put("board", wires, undefined, { fades: true });

    const supply = new Solid().look("#1f2326", 0.45), p = dual ? [5, 40, -100, 160, 150, 86] : mini ? [218, 190, 24, 126, 64, 104] : [8, 12, 24, 165, 84, 150], face = dual || mini;
    supply.box(...p, 2.5).look("#4e5558", 0.7);
    for (const r of mini ? [10, 20, 30] : [12, 24, 36, 48, 60]) face ? supply.round([p[0] + p[3] / 2, p[1] + p[4] / 2, dual ? p[2] - 0.8 : p[2] + p[5]], 2, r + 1, 0.8, r - 1) : supply.round([p[0] + 82, p[1] + 84, p[2] + 75], 1, r + 1, 0.8, r - 1);
    supply.look("#0c0e10", 0.4); for (let k = 0; k < 8; k++) supply.box(p[0] + p[3], p[1] + (mini ? 6 : 14) + (k % 4) * (mini ? 14 : 17), p[2] + 12 + (k >> 2) * 34, 1.5, 11, 24, 0.4);
    if (!mini) supply.box(p[0] - 1, p[1] + 20, p[2] + 20, 1, 26, 34, 0.3).box(p[0] - 2, p[1] + 52, p[2] + 28, 2, 10, 16, 0.6);
    if (dual) { // its cables, from its sockets to the holes of the tray
      supply.look("#6b7276", 0.8); for (let k = 0; k < 7; k++) supply.box(p[0] + 14, p[1] + 20 + k * 9, p[2] + p[5], 40, 2, 0.6, 0.2);
      const leads = new Solid();
      for (let k = 0; k < 8; k++) leads.look(k % 4 ? "#202427" : STEEL, 0.3).hose([p[0] + p[3] + 1, p[1] + 20 + (k % 4) * 17, p[2] + 24 + (k >> 2) * 34], [p[0] + p[3] + 55, p[1] + 20 + (k % 4) * 17, p[2] + 24 + (k >> 2) * 34], [272, top - 230, -34 - (k >> 2) * 12], [272 + (k >> 2) * 5, top - 148 + (k % 4) * 11, -5], 2.6, 7, 16);
      put("psu", leads, undefined, { fades: true });
    }
    const pulled = dual ? [-345, 44, 40] : mini ? [120, 40, 120] : [-50, -8, 210];
    put("psu", supply, pulled, { pin: dual ? [p[0] + 130, p[1] + 128, -14] : mini ? [p[0] + 112, p[1] + 52, p[2] + 104.4] : [p[0] + 128, p[1] + 62, 174] });
    if (pc.psu) put("psu", null, pulled, { label: { text: pc.psu, at: [p[0] + (mini ? 8 : 43), p[1] + (mini ? 6 : 12), p[2] + p[5] + (face ? 1 : 0.4)], w: mini ? 48 : 78, h: mini ? 15 : 24 } });

    drives(put, pc, top, [W, H, D]);

    /* Fans, and the places that are still free. */
    const at = (wall, k, depth) => { const q = [...wall.at[k]]; q.splice(wall.axis, 0, wall.wall + wall.into * (1 + depth)); return q; };
    const wanted = {}; // how many go in each place
    const placeOf = (g) => g.place === "cooler" ? (pc.water ? cooled : "cooler") : placeIn(pc.box, g.place);
    for (const g of pc.fans) wanted[placeOf(g)] = (wanted[placeOf(g)] ?? 0) + g.count;
    // A fan on each side of the radiator, where there is room. At the back it goes behind its fan.
    const twice = (place) => place === cooled && place !== "rear" && (dual || place !== "bottom") && !mini;
    const room = Object.fromEntries(Object.entries(walls).map(([place, w]) => [place, w.at.length * (twice(place) ? 2 : 1)]));
    if (!pc.water) room.cooler = 2;
    const deep = pc.water && twice(cooled) && (pc.open || wanted[cooled] > walls[cooled].at.length);
    const inside = deep || cooled === "rear" ? FAN + 1 : 0; // where the radiator starts
    /** The place number `k` of a wall: first the ones that show, on the inner side of the radiator. */
    const spot = (place, k) => {
      if (place === "cooler") {
        const x = cx + (k ? -40 : 40);
        return { base: basis([0, 0, -1], [0, 1, 0], [1, 0, 0], [x, cy, 114]), away: [k ? -110 : 40, 40, 215], from: [x - FAN / 2, cy - 60, 54], to: [x + FAN / 2, cy + 60, 174] };
      }
      const wall = walls[place], n = wall.at.length, outer = k >= n;
      const depth = (outer ? 0 : place === cooled && place !== "rear" ? inside + RADIATOR + 1 : 0) + FAN / 2, middle = at(wall, k % n, depth);
      const reach = [0, 1, 2].map((axis) => axis === wall.axis ? FAN / 2 : 60);
      const away = wall.out.map((v, axis) => v + (axis === wall.axis && place === cooled ? wall.into * (outer || place === "rear" ? -75 : 75) : 0));
      return { base: basis(...FACING[wall.axis][wall.into], middle), away, from: sub(middle, reach), to: add(middle, reach) };
    };
    const taken = {}, vents = [];
    let missing = 0;
    pc.fans.forEach((g, i) => {
      const place = placeOf(g);
      for (let n = 0; n < g.count; n++) {
        const k = taken[place] ?? 0;
        if (k >= (room[place] ?? 0)) { missing++; continue; }
        taken[place] = k + 1;
        // Two fans on both sides of a radiator move the same air, so only one of them counts.
        if (place === "cooler") { if (!k) vents.push({ at: [cx + 40, cy, 114], way: [-1, 0, 0], kind: "push", i }); }
        else if (k < walls[place].at.length) {
          const { axis, into } = walls[place], out = (g.flow || AIR[place]) === "out", way = [0, 0, 0];
          way[axis] = out ? -into : into;
          vents.push({ at: at(walls[place], k, FAN / 2), way, kind: out ? "out" : "in", deep: place === cooled ? inside + RADIATOR + 2 * FAN : FAN, i });
        }
        const { from, to, ...where } = spot(place, k), more = { ...where, i, place, unknown: g.unknown, colour: g.colour, bounds: [[...from, ...to]], hue: (pieces.length * 0.045) % 1 };
        put("fans", null, where.away, { ...more, mesh: "frame", lit: g.lit });
        put("fans", null, where.away, { ...more, mesh: "blades", bounds: [], spins: true });
        if (g.lit) put(null, null, where.away, { ...more, mesh: "halo", bounds: [] });
      }
    });
    for (const place in room) for (let k = taken[place] ?? 0; k < room[place]; k++) { const { from, to, ...where } = spot(place, k); free.push({ ...where, place, bounds: [[...from, ...to]] }); }

    if (pc.water) loop(put, walls[cooled], cooled, inside, [cx, cy, 18], at, mini);
    else {
      const t = new Solid().look("#9a9ea0", 0.85).box(cx - 24, cy - 24, 18, 48, 48, 12, 2);
      t.look("#b3b7b9", 0.75); for (let k = 0; k < 38; k++) t.box(cx - 26, cy - 61, 40 + k * 2.9, 52, 122, 0.9, 0);
      t.look("#b98a62", 0.95); for (const y of [-42, -18, 18, 42]) for (const x of [-9, 9]) t.round([cx + x, cy + y, 26], 2, 3.1, 126, 0, 14);
      t.look("#26292c", 0.55).box(cx - 28, cy - 62, 150, 56, 124, 6, 2.5).look(INK, 0.3, 0.1).box(cx - 14, cy - 2, 156, 28, 3, 0.8, 0.2);
      put("cpu", t, [-20, 40, 215], { pin: [cx - 6, cy + 34, 156.5] });
    }

    const lamps = pieces.filter((p) => p.mesh === "halo").map((p) => ({ at: through(p.base, [0, 0, 24]), hue: p.hue, away: p.away, colour: p.colour, of: p }));
    if (pc.water) lamps.push({ at: [cx, cy, 92], hue: 0.1, away: PUMP_AWAY });
    if (pc.strips) lamps.unshift({ at: [W * 0.5, H - 30, D - 24], hue: 0.3, away: [0, 0, 0] }); // the first one always counts
    return { pieces, free, room, missing, lamps, vents, stands, grilles: { front: dual ? [W / 2, 0, 140] : [W, H / 2, D / 2], rear: [0, top - 230, 74] }, box: [[0, -14, back], [W, H, D]], floor: -14, home: dual ? [0.5, 0.24] : [-0.38, 0.2], middle: [W / 2, H / 2 - 8, dual ? 40 : D / 2], sides: dual ? [["board", "disks", "psu", "gpu"], ["cpu", "ram", "fans"]] : [["board", "cpu", "gpu", "psu"], ["ram", "fans", "disks"]] };
  }

  /** Which way the air goes through each wall, until the user says something else. */
  const AIR = { front: "in", side: "in", bottom: "in", top: "out", rear: "out" };
  const SEEDS = 15, PACE = 9, LONGEST = 150; // lines from each fan, millimetres of a step and the most steps
  /**
   * The way of the air, as lines of points `[x, y, z, near the processor, near the card]`: how long
   * they have gone beside what gets hot. It is a drawing and not a simulation: each fan blows or
   * sucks in its own direction, the closer the stronger, and the big parts are gone around.
   */
  function airflow({ pieces, vents, grilles, box }) {
    const solids = pieces.filter((p) => p.solid && p.key && p.key !== "fans" && !p.fades && !p.die && p.core == null);
    const around = (p, margin) => { const all = p.solid.boxes, low = [0, 1, 2].map((k) => Math.min(...all.map((b) => b[k])) - margin), high = [3, 4, 5].map((k) => Math.max(...all.map((b) => b[k])) + margin); if (p.key === "board") high[2] = 24; return [...low, ...high]; };
    const walls = solids.filter((p) => p.key !== "cpu" || p.pin).map((p) => around(p, 5)), hot = ["cpu", "gpu"].map((sign) => solids.filter((p) => p.key.startsWith(sign)).map((p) => around(p, 0)));
    const ins = vents.filter((v) => v.kind === "in"), outs = vents.filter((v) => v.kind === "out"), lines = [];
    // What the fans do not balance goes through the grilles.
    const spare = ins.length - outs.length, leak = { way: spare > 0 ? [-1, 0, 0] : box[1][0] === grilles.front[0] ? [-1, 0, 0] : [0, 1, 0], at: spare > 0 ? grilles.rear : grilles.front, i: -1 };
    if (spare > 0 || !outs.length) outs.push({ ...leak, kind: "out", weight: Math.max(spare, 1) });
    if (spare < 0 || !ins.length) ins.push({ ...leak, kind: "in", weight: Math.max(-spare, 1), deep: 0 });
    const blow = (p) => {
      const v = [0, 0, 0], push = (way, k) => { for (const a of [0, 1, 2]) v[a] += way[a] * k; };
      for (const vent of [...ins, ...vents.filter((one) => one.kind === "push")]) {
        const r = sub(p, vent.at), ahead = dot(r, vent.way), off = dot(r, r) - ahead * ahead, wide = 46 + Math.max(ahead, 0) * 0.3;
        if (ahead > -30) push(vent.way, Math.exp(-off / (2 * wide * wide)) * 1.5 / (1 + ahead / 130));
        // The blades also make it turn, less and less.
        if (ahead > 0 && off < 90 * 90) push(cross(vent.way, r), Math.exp(-ahead / 160) * 0.55 / 60);
      }
      for (const vent of outs) { const r = sub(vent.at, p), far = Math.hypot(...r); push(r, (vent.weight ?? 1) * 46 / (far * (far + 60)) / outs.length ** 0.5); }
      return unit(v);
    };
    const beside = (p, boxes) => boxes.reduce((most, b) => { const d = Math.hypot(...[0, 1, 2].map((k) => Math.max(b[k] - p[k], 0, p[k] - b[k + 3]))); return Math.max(most, 1 - d / 70); }, 0);
    /** Without the corners that come from going around the parts. The ends stay. */
    const smooth = (line) => { for (let round = 0; round < 4; round++) line = line.map((q, k) => k && k < line.length - 1 ? q.map((v, a) => a > 2 ? v : (line[k - 1][a] + 2 * v + line[k + 1][a]) / 4) : q); return line; };
    /** Out of the parts, by their nearest face, and inside the case. */
    const free = (p) => {
      for (const b of walls) {
        if (![0, 1, 2].every((k) => p[k] > b[k] && p[k] < b[k + 3])) continue;
        let face = 0, least = Infinity;
        for (let k = 0; k < 6; k++) { const d = Math.abs(p[k % 3] - b[k]); if (d < least && (k !== 2 || b[2] > 30)) [face, least] = [k, d]; }
        p[face % 3] = b[face];
      }
      return p.map((v, k) => Math.min(Math.max(v, (k === 2 ? 0 : box[0][k]) + 8), box[1][k] - 8));
    };
    ins.forEach((vent, n) => times(vent.weight ? SEEDS * 2 : SEEDS, (s) => {
      const [i, j] = [0, 1, 2].filter((k) => !vent.way[k]), t = s * 2.4 + n, r = (vent.weight ? 95 : 50) * Math.sqrt((s + 0.7) / (vent.weight ? SEEDS * 2 : SEEDS));
      let p = [...vent.at];
      p[i] += Math.cos(t) * r;
      p[j] += Math.sin(t) * r;
      const near = [0, 0], line = [], keep = () => { hot.forEach((boxes, k) => { near[k] += beside(p, boxes) * PACE / 200; }); line.push([...p, ...near]); };
      p = add(p, vent.way, -70);
      for (let gone = 0; gone < 70 + (vent.deep ?? 0); gone += PACE) { p = add(p, vent.way, PACE); keep(); } // straight through the fan
      let way = vent.way;
      for (let k = 0; k < LONGEST; k++) {
        const last = p;
        way = unit(add(way, blow(p), 0.45)); // the air does not turn at once
        p = free(add(p, way, PACE));
        if (Math.hypot(...sub(p, last)) < 1) break; // a corner without a way out
        way = unit(sub(p, last));
        keep();
        const exit = outs.find((one) => { const r = sub(p, one.at), ahead = -dot(r, one.way); return ahead < 30 && Math.hypot(...r) < (one.weight ? 90 : 62); });
        if (!exit) continue;
        const end = add(exit.at, sub(p, exit.at).map((v, a) => exit.way[a] ? 0 : v * 0.9)); // each one keeps its own way through the blades
        for (let gone = 0; gone < 130; gone += PACE) { way = unit(add(way, exit.way, 0.6)); p = gone < 36 ? add(p, unit(add(sub(end, p), exit.way, 30)), PACE) : add(p, way, PACE); keep(); }
        break;
      }
      lines.push({ i: vent.i, points: smooth(line) });
    }));
    return lines;
  }

  /** Light along the edges of the glass. `low`: how high the one below is. */
  function stripsOf([W, H, D], low) {
    const s = new Solid(), each = 20, n = Math.floor((W - 30) / each);
    for (const y of [low, H - 13]) {
      s.look("#1b1e20", 0.3).box(12, y, D - 9, n * each + 2, 4, 2.5, 0.4);
      for (let k = 0; k < n; k++) s.look(INK, 0.3, k * 0.035).box(13 + k * each, y + 0.4, D - 6.5, each, 3.2, 2.5, 0);
    }
    return s;
  }
  const PORT = 20; // from one USB port to the next
  /** Two USB ports on top of the case, or one for each stick that is plugged in. */
  const portsOf = (pc) => Math.min(Math.max(pc.disks.filter((kind) => kind === "USB").length, 2), 5);
  /** The radiator where it was asked for, or on top if it does not fit there. */
  const radiatorIn = (box, place) => { const there = placeIn(box, place); return radiatorsOf(box).includes(there) ? there : "top"; };

  /** Bent steel around, a mesh where the air comes in, and the tray that holds the motherboard. */
  function caseOf(pc, top) {
    const body = CASES[pc.box], [W, H, D] = body.size, back = body.back, dual = pc.box === "dual", shroud = !dual && pc.box !== "mini";
    const c = new Solid().look(pc.white ? WHITE : DARK, 0.4), bar = (...b) => c.box(...b, 1.5);
    c.box(0, 0, back, W, 4, D - back, 1);
    bar(0, H - 6, back, W, 6, 14); bar(0, H - 6, D - 12, W, 6, 12); bar(0, H - 5, back + 14, 10, 5, D - back - 26); bar(W - 10, H - 5, back + 14, 10, 5, D - back - 26);
    if (dual) c.box(10, H - 5, back + 14, W - 20, 5, -back - 4, 0.5);
    bar(0, 4, D - 10, 4, H - 10, 10); bar(0, 4, back, 4, H - 10, 10); bar(W - 6, 4, back, 6, H - 10, 12);
    if (!dual) bar(W - 6, 4, D - 10, 6, H - 10, 10);
    c.box(4, 4, 1, W - (dual ? 8 : 12), H - 10, 2, 0.5);
    for (let k = 0; k < 30; k++) c.box(16 + k * (W - 32) / 30, H - 4, 14, 4, 2, D - 28, 0.4);
    // The back: a grille on each fan and a cover on each free slot.
    for (const [y, z] of body.walls.rear.at) { for (const r of [14, 28, 42, 56]) c.round([0.5, y, z], 0, r + 1, 1.5, r - 1); c.box(0.5, y - 57, z - 1.5, 1.5, 114, 3, 0.3).box(0.5, y - 1.5, z - 57, 1.5, 3, 114, 0.3); }
    const cards = Math.min(pc.gpus.length, 2) * 3;
    for (let k = cards; k < 7 && top - 172 - k * 20.3 > 14; k++) c.box(0, top - 188 - k * 20.3, 14, 2, 16, 118, 0.5);
    c.box(0, 4, 176, 2, H - 10, D - 186, 0.5);
    for (const x of [26, W - 66]) for (const z of [back + 22, D - 44]) c.box(x, -14, z, 40, 14, 22, 3);
    // Rubber where the cables go through, and what the front offers.
    c.look("#0f1112", 0.2).box(268, top - 158, 3, 16, 58, 0.5, 0.2); if (W > 400) c.box(294, top - 158, 3, 24, 58, 0.5, 0.2);
    const ports = portsOf(pc);
    c.look("#0c0e10", 0.5).box(W - 60 - (ports - 1) * PORT, H - 0.4, 29, 46 + (ports - 1) * PORT, 1.2, 24, 0.4);
    for (let k = 0; k < ports; k++) {
      const x = W - 54 - k * PORT;
      c.look("#a4a8aa", 0.85).box(x - 1.2, H + 0.7, 32.8, 9.4, 0.7, 16.4, 0.3).look("#08090a", 0.3).box(x, H + 1.2, 34, 7, 0.5, 14, 0).look("#2b5f9e", 0.5).box(x + 0.6, H + 1.3, 35, 2, 0.7, 12, 0.1);
    }
    c.look(INK, 0.3, 0.55).round([W - 28, H + 0.7, 41], 1, 6.5, 1.8, 4.6, 28);
    c.look(pc.white ? WHITE : DARK, 0.4);
    if (!dual) {
      for (let k = 0; k < 27; k++) c.box(W, 18, 8 + k * (D - 16) / 27, 9, H - 36, 3.2, 0.8);
      bar(W, 6, 2, 10, 12, D - 4); bar(W, H - 18, 2, 10, 12, D - 4);
    }
    if (dual) { // what holds the supply, at the back
      c.box(4, 34, back + 8, 176, 4, 92, 0.8);
      c.box(0.5, 4, back + 10, 1.5, 34, -back - 12, 0.3).box(0.5, 194, back + 10, 1.5, H - 204, -back - 12, 0.3);
    }
    if (shroud) { // the cover of the supply, with a window that lets it show
      const end = W - 96;
      c.box(4, 104, 4, end, 3, D - 12, 1);
      for (const [x, y, w, h] of [[4, 4, end, 6], [4, 94, end, 10], [4, 10, 10, 84], [180, 10, 12, 84], [end - 6, 10, 10, 84]]) c.box(x, y, D - 8, w, h, 2.5, 0.8);
      for (let k = 0; k < 9; k++) c.box(196 + k * (end - 204) / 9, 10, D - 7, 3, 84, 1.5, 0.3);
    }
    // The printed edge of the glass.
    c.look("#0d0f10", 0.7).box(2, 2, D + 3.2, W - 2, 7, 0.4, 0.1).box(2, H - 9, D + 3.2, W - 2, 7, 0.4, 0.1);
    c.look(STEEL, 0.85); for (const x of [10, W - 10]) for (const y of [14, H - 14]) if (!dual) c.round([x, y, D + 3.6], 2, 5, 3, 0, 20);
    return c;
  }

  function boardOf(bw, bh, top, small) {
    const m = new Solid(14, top, 8), b = (x, down, z, w, h, d, r) => m.box(x, -down - h, z, w, h, d, r); // `down` from its top edge
    m.look("#15191b", 0.5); b(0, 0, 0, bw, bh, 2, 0.4);
    // Copper lines that show under the varnish.
    m.look("#22292b", 0.7); for (let k = 0; k < 9; k++) { b(138, 56 + k * 7, 1.9, small ? 9 : 19, 0.9, 0.3, 0); b(76 + k * 6, 124, 1.9, 0.9, small ? 40 : 58, 0.3, 0); }
    m.look("#2d3235", 0.6); b(-6, 20, 2, 30, 142, 36, 3); m.look(INK, 0.4, 0.55); b(-4, 36, 38, 24, 2, 0.8, 0.3);
    for (const [down, h, color] of [[30, 13, "#2b5f9e"], [46, 13, "#2b5f9e"], [62, 13, "#9b2f2f"], [80, 16, "#b9bdbe"], [100, 9, "#0c0e10"], [112, 9, "#0c0e10"], [126, 26, "#50575a"]]) { m.look(color, 0.5); b(-8, down, 12, 2, h, 16, 0.4); }
    m.look("#42494c", 0.75); for (let k = 0; k < 8; k++) { b(30, 32 + k * 11.5, 2, 22, 8.5, 25, 1.2); if (!small || k < 7) b(56 + k * 10.6, 8, 2, 8, 19, 25, 1.2); } b(30, 32, 2, 22, 89, 9, 1); b(56, 8, 2, small ? 70 : 82, 19, 9, 1);
    m.look("#0d0f11", 0.35); b(9, 4, 2, 20, 11, 12, 1);
    m.look("#9ea3a5", 0.85); b(72, 52, 2, 66, 72, 3, 1); if (!small) { m.look(STEEL, 0.9); b(140, 58, 2, 1.6, 60, 4, 0.5); }
    const slots = small ? 2 : 4, ramX = small ? 140 : 158;
    for (let k = 0; k < slots; k++) { m.look("#0c0e10", 0.35).plug(ramX + k * 9.4, -156, 2, 6, 142, 7, 0.8).look("#7f8588", 0.5).plug(ramX + k * 9.4, -14, 2, 6, 5, 11, 1); }
    m.look("#0d0f11", 0.35); b(bw - 14, 97, 2, 11, 54, 13, 1);
    m.look("#8a7a55", 0.8); for (let k = 0; k < 9; k++) m.round([58 + k * 9, -129, 2], 2, 3, 8, 0, 14);
    const steel = (x, down, w) => { m.look("#b3b7b9", 0.85).plug(x, -down - 8, 2, w, 8, 9, 1); m.look("#0d0f11", 0.3).plug(x + 1.5, -down - 5, 10.2, w - 3, 2, 1, 0); };
    steel(24, 163, 92);
    m.look("#54595c", 0.7); m.plug(27, -153, 2, 6, 16, 4, 0.6);
    if (!small) {
      steel(24, 229, 92); m.look("#54595c", 0.7); m.plug(27, -207, 2, 6, 16, 4, 0.6);
      m.look("#383e41", 0.7); b(172, 186, 2, 60, 52, 4.4, 2); m.look(INK, 0.4, 0.8); b(178, 192, 6.4, 48, 1.6, 0.8, 0.3);
      m.look("#4a5053", 0.75); for (let k = 0; k < 5; k++) b(178 + k * 10, 206, 6.4, 6, 26, 0.8, 0.3);
      m.look("#c4c8c9", 0.8).round([146, -200, 2], 2, 9, 2.6, 0, 30);
      m.look("#0d0f11", 0.35); b(bw - 9, 158, 2, 11, 24, 5, 0.8);
      m.look("#8a7a55", 0.8); for (let k = 0; k < 4; k++) m.round([12 + (k % 2) * 9, -bh + 16 + (k >> 1) * 9, 2], 2, 3, 5, 0, 14);
      m.look("#0d0f11", 0.35); for (let k = 0; k < 7; k++) b(52 + k * 25, bh - 8, 2, 15, 5, 5, 0.4);
    }
    if (bh > 260) { steel(24, 282, 92); m.look("#54595c", 0.7); m.plug(27, -265, 2, 6, 16, 4, 0.6).plug(121, -291, 2, 6, 16, 4, 0.6); }
    m.look("#c4c8c9", 0.85); for (const x of [6, bw - 6]) for (const y of [-6, -bh + 6]) m.round([x, y, 2], 2, 3.2, 1, 0, 14);
    m.look("#0b0d0f", 0.45); b(146, small ? 158 : 166, 2, 8, 8, 1.4, 0.3); b(160, small ? 159 : 168, 2, 6, 6, 1.4, 0.3);
    return m;
  }

  /** A video card, whose name is the real one. `T`: its thickness. `n`: its fans. `up`: `{ y, z }`, where it stands when it shows them behind the glass. */
  function card(put, name, i, y, away, T, n, glow, up) {
    const long = { 1: 172, 2: 236 }[n] ?? 300, g = new Solid(26, y, 12), key = `gpu${i}`, fans = times(n, (k) => long * (0.5 + (k - (n - 1) / 2) * (n === 2 ? 0.44 : 0.33)));
    g.look("#26292c", 0.45).box(0, 6 - T, 4, long, T - 10, 122, 5);
    // The fins that show around the fans.
    g.look("#5f6669", 0.8); for (let k = 0; k * 5.15 < long - 12; k++) g.box(8 + k * 5.15, 3 - T, 12, 1.2, 4, 106, 0);
    g.look("#1b1e20", 0.45); for (const x of fans) g.round([x, -T, 64], 1, 48.5, 7, 45, 48);
    for (const x of [2, long - 6]) g.box(x, -T, 6, 4, 7, 118, 1); for (const z of [6, 121]) g.box(6, -T, z, long - 12, 7, 3, 1);
    g.look("#383d40", 0.75).box(-2, -4, 4, long + 2, 3, 124, 1);
    g.look("#0d0f11", 0.5); for (let k = 0; k < 7; k++) g.box(long - 78 + k * 10, -1.4, 20, 5, 0.9, 88, 0.2);
    g.look("#40474a", 0.6).box(8, 12 - T, 125, long * 0.52, T - 20, 3.5, 2).box(long * 0.6, 14 - T, 125, long * 0.36, T - 26, 3.5, 2);
    if (glow !== "off") for (let k = 0; k < 24; k++) g.look(INK, 0.3, 0.3 + k * 0.015).box(12 + k * (long - 24) / 24, -8, 125.6, (long - 24) / 24, 4.2, 2.8, 0);
    if (glow === "fans") for (const [k, x] of fans.entries()) g.look(INK, 0.3, 0.3 + k * 0.12).round([x, -T - 0.6, 64], 1, 48.2, 1.2, 45.4, 64, 0.35);
    g.look("#b8964a", 0.8).plug(24, -3.5, -4, 90, 1.6, 6, 0.2);
    // The plate that shows at the back of the PC, with its connectors.
    g.look("#a4a8aa", 0.85).box(-15, -T - 2, -8, 2, T + 3, 134, 0.5);
    g.look("#0c0e10", 0.4); for (let k = 0; k < 4; k++) g.box(-16, -22, 14 + k * 26, 1, 9, 18, 0.3);
    const plug = n === 1 ? long - 40 : long * 0.62;
    g.look("#0d0f11", 0.4).box(plug, -4, 112, 34, 8, 14, 1);
    if (up) g.stand([y, 12], [up.y, up.z]);
    if (up) put(key, new Solid().look("#4a5053", 0.7).box(13, up.y, up.z + 4, long * 0.7, 3.4, T - 8, 1), away, { i }); // the support it rests on
    put(key, g, away, { i, pin: up ? [26 + long * 0.93, up.y + 116, up.z + T + 0.6] : [26 + long * 0.93, y - T * 0.46, 140.6] });
    put(key, null, away, { i, label: up ? { text: name, at: [26 + 12, up.y + 7.5, up.z + T + 0.8], w: 84, h: 9 } : { text: name, at: [26 + 16, y + 8 - T * 0.85, 140.8], w: long * 0.5 - 14, h: Math.min(T * 0.46, 26) } });
    fans.forEach((x, k) => {
      // Smaller than the ones of the case, and looking down, or at the glass.
      const base = up ? basis([0.79, 0, 0], [0, 0.79, 0], [0, 0, 0.45], [26 + x, up.y + 64, up.z + T - 3]) : basis([0.79, 0, 0], [0, 0, 0.79], [0, -0.45, 0], [26 + x, y + 3 - T, 76]);
      put(key, null, away, { i, mesh: "blades", spins: true, bounds: [], base });
      if (glow === "fans") put(null, null, away, { mesh: "halo", bounds: [], base, lit: true, hue: 0.3 + k * 0.12 });
    });
    if (i) return; // between two cards there is no room for the cable
    const feed = new Solid(), x = 26 + plug + 3, short = n === 1; // a short one has its connector at the end, and its cable goes around the cooler
    for (let k = 0; k < 8; k++) {
      feed.look(k % 3 ? "#202427" : STEEL, 0.3);
      if (up) feed.hose([x + k * 4, up.y + 122, up.z + 6], [x + k * 4, up.y + 150, up.z - 10], [298 + k * 2, y + 50, 80], [298 + k * 2, y + 42, 5], 1.9, 7, 18);
      else feed.hose([x + k * 4, y + 4, 131], [x + k * 4 + (short ? 50 : 0), y + (short ? 14 : 44), 140], [298 + k * 2, y + 50, 80], [298 + k * 2, y + 42, 5], 1.9, 7, 18);
      // The ribbon that brings the slot of the board to it.
      if (up) feed.look("#14181a", 0.4).hose([44 + k * 10, y - 1, 26], [44 + k * 10, y - 1, 70], [44 + k * 10, up.y + 10, up.z - 50], [44 + k * 10, up.y + 10, up.z + 2], 5, 6, 14);
    }
    put(key, feed, away, { fades: true });
  }

  function drives(put, pc, top, [W, H]) {
    const slots = [...M2[pc.board]], dual = pc.box === "dual", mini = pc.box === "mini";
    let shelf = 0, sticks = 0;
    pc.disks.forEach((kind, i) => {
      const s = new Solid();
      if (kind === "SSD NVMe") {
        const [x, down] = slots.shift() ?? [];
        if (x == null) return;
        s.o = [14 + x, top - down - 22, 11];
        s.look("#1d3a33", 0.4).box(0, 0, 0, 80, 22, 1.2, 0.2).look("#0d0f11", 0.45);
        for (const [at, w] of [[8, 13], [25, 19], [50, 19]]) s.box(at, 3, 1.2, w, 16, 1.6, 0.4);
        s.look("#b8964a", 0.8).box(-3, 1.5, 0, 3, 19, 1.2, 0.1).look("#c9cccb", 0.25).box(26, 5, 2.8, 42, 11, 0.3, 0.1);
        put("disks", s, [0, -8 - i * 6, 62], { i, pin: [14 + x + 72, top - down - 8, 14] });
      } else if (kind === "USB") {
        if (sticks === portsOf(pc)) return;
        s.o = [W - 54 - sticks++ * PORT, H + 1.6, 34];
        s.look("#a4a8aa", 0.85).box(2.8, 0, 1, 4, 9, 12, 0.4).look("#33393c", 0.5).box(-0.8, 8, -0.5, 9, 32, 15, 2).look("#c9cccb", 0.6).box(-0.8, 14, 1, 9.4, 1.4, 12, 0.2);
        put("disks", s, [0, 60, 0], { i });
      } else {
        const disk = kind === "HDD", [w, h, d] = disk ? [147, 26, 101] : [100, 7, 70];
        if (mini) { // there is room for a single one, against the tray
          if (disk || shelf++) return;
          s.o = [276, 24, 4];
          s.look("#2f3639", 0.65).box(0, 0, 0, 70, 100, 7, 1.5).look("#c9cccb", 0.25).box(12, 20, 7, 46, 60, 0.4, 0.1);
          return put("disks", s, [40, -20, 150], { i, pin: [330, 106, 11.6] });
        }
        if (shelf + h > (dual ? 230 : 86)) return;
        s.o = dual ? [70, 204 + shelf, -8 - d] : [196, 9 + shelf, 40]; // over the supply, or beside it
        shelf += h + (dual ? 12 : 5);
        s.look(disk ? "#8f9497" : "#2f3639", 0.65).box(0, 0, 0, w, h, d, 1.5);
        s.look("#c9cccb", 0.25).box(w * 0.16, h, d * 0.18, w * 0.6, 0.4, d * 0.6, 0.1);
        if (disk) s.look("#b3b7b9", 0.85).round([w * 0.4, h, d * 0.5], 1, 38, 0.7, 34).look("#1d3a33", 0.4).box(4, -0.6, 6, w - 30, 0.6, d - 12, 0.1);
        put("disks", s, dual ? [-345, 130, -40] : [70, -90, 190], { i, pin: add(s.o, [w * 0.6, h * 0.5, d]) });
      }
    });
  }

  const PUMP_AWAY = [-10, 30, 200];
  /** The closed loop: a radiator on its wall, the pump on the processor and two hoses between them. In a `tight` case they go by the back, away from the supply. */
  function loop(put, wall, place, inside, [cx, cy, z], at, tight) {
    const n = Math.min(wall.at.length, place === "rear" ? 1 : 3), tank = place === "rear" ? 7 : 18, along = wall.axis === 1 ? 0 : 1, over = 3 - wall.axis - along;
    const from = at(wall, 0, inside), last = at(wall, n - 1, inside), o = [0, 0, 0], s = [0, 0, 0], long = n * STEP - 4;
    o[along] = Math.min(from[along], last[along]) - 60; s[along] = long;
    o[over] = from[over] - 60; s[over] = 120;
    o[wall.axis] = wall.into > 0 ? from[wall.axis] : from[wall.axis] - RADIATOR; s[wall.axis] = RADIATOR;
    const r = new Solid(), block = (start, length, margin, thin, cut) => { const [p, q] = [[...o], [...s]]; p[along] += start; q[along] = length; p[over] += margin; q[over] -= 2 * margin; p[wall.axis] += thin; q[wall.axis] -= 2 * thin; r.box(...p, ...q, cut); };
    r.look("#1c2022", 0.5); block(0, long, 0, 5, 1);
    for (const m of [0, 112]) { const [p, q] = [[...o], [...s]]; p[over] += m; q[over] = 8; r.box(...p, ...q, 1); }
    r.look("#646b6e", 0.75); for (let k = 0; k < long / 4 - 1; k++) block(3 + k * 4, 0.9, 8, 1, 0);
    r.look("#2f3639", 0.6); block(-tank, tank, 0, 0, 4); block(long, tank, 0, 0, 4);
    const pin = o.map((v, i) => v + s[i] / 2);
    pin[wall.axis] = wall.into > 0 ? o[wall.axis] + RADIATOR : o[wall.axis];
    pin[along] = o[along] + (place === "rear" ? long * 0.8 : tight ? -tank * 0.66 : long + tank * 0.66);
    if (place === "bottom") pin[over] = Math.min(pin[over] + 40, 155); // in front of the video card
    put("cpu", r, wall.out);

    const pump = new Solid().look("#282d30", 0.5).box(cx - 34, cy - 34, z, 68, 68, 12, 6).round([cx, cy, z + 12], 2, 33, 36, 0, 56).look("#0b0d0f", 0.95).round([cx, cy, z + 48], 2, 28, 1.5, 0, 56).look(INK, 0.3, 0).round([cx, cy, z + 46.5], 2, 33.5, 3, 29, 64, 0.6);
    pump.look(INK, 0.3, 0.1).box(cx - 13, cy - 1.4, z + 49.5, 26, 2.8, 0.7, 0.2);
    put("cpu", pump, PUMP_AWAY, { pin: [cx - 16, cy + 18, z + 50] });

    const hoses = new Solid().look("#101214", 0.5), left = place === "rear" || tight;
    for (const k of [0, 1]) {
      const end = [...pin], start = [cx + (left ? -31 : 31), cy + (left ? 8 : -10) + k * 18, z + 42];
      end[over] += k ? 14 : -14;
      const bend = tight && place === "top" ? [-40, 0, 90] : { top: [70, 0, 110], front: [70, 0, 90], side: [80, 0, 120], bottom: [130, 0, 170], rear: [-26, 0, 50] }[place];
      const reach = tight && place === "top" ? [6, -60, 0] : { top: [14, -130, 0], front: [-120, 16, 0], side: [0, 8, 100], bottom: [0, 170, 60], rear: [40, 0, 0] }[place];
      hoses.hose(start, add(start, bend), add(end, reach), end, 6, 16, 34);
    }
    put("cpu", hoses, undefined, { fades: true });
  }

  /**
   * What the small ones have on their motherboard, lying down. `at` says where: the corner of each
   * thing, `[x, z]`, the middle of a fan, and from where to where the pipes go.
   */
  function insides(put, pc, at) {
    const rise = (mm) => [0, mm, 0], [bx, bz, bw, bd] = at.board;
    const m = new Solid().look("#15191b", 0.5).box(bx, 4, bz, bw, 1.6, bd, 0.3);
    m.look("#0d0f11", 0.4); for (const [x, z, w, d] of at.chips) m.box(x, 5.6, z, w, 1.6, d, 0.3);
    m.look("#22292b", 0.7); for (let k = 0; k < 7; k++) m.box(at.cpu[0] - 22, 5.5, at.cpu[1] + 58 + k * 3, bw * 0.45, 0.3, 0.9, 0);
    m.look("#8a7a55", 0.8); for (let k = 0; k < at.caps[2]; k++) m.round([at.caps[0] + k * 12, 5.6, at.caps[1]], 1, 2.4, 3, 0, 12);
    put("board", m, undefined, { pin: at.boardPin });
    const chip = (key, [x, z], w, d, more) => put(key, new Solid().look("#24282a", 0.5).box(x, 6, z, w, 2, d, 0.4).look("#b9bdbe", 0.9).box(x + 6, 8, z + 6, w - 12, 1.4, d - 12, 0.4), rise(70), more), [cx, cz] = at.cpu;
    chip("cpu", at.cpu, 42, 34, { pin: [cx + 12, 9.6, cz + 18], die: true });
    tiles(pc.cores, 28, 20).forEach(([x, z, w, d], i) => put("cpu", new Solid().look("#8c9092", 0.6).box(cx + 7 + x, 9.4, cz + 7 + z, w, 0.8, d, 0.1), rise(70), { core: i }));
    pc.gpus.slice(0, 1).forEach((_, i) => chip(`gpu${i}`, at.gpu, 42, 42, { i, pin: [at.gpu[0] + 22, 9.6, at.gpu[1] + 20] }));
    const pipes = new Solid().look("#b98a62", 0.95), [[x, z], [X, Z]] = at.pipes, bend = Math.min((X - x) / 6, 28);
    for (const k of [0, 9]) pipes.hose([x, 13.5, z + k], [x + bend, 13.5, z + 16 + k], [X - bend, 13.5, Z + 16 + k], [X, 13.5, Z + k], 2.6, 10, 26);
    put(null, pipes, rise(105));
    at.fans.forEach(([fx, fz], i) => {
      const s = new Solid().look("#1f2326", 0.5).round([fx, 5.6, fz], 1, 37, 10, 33.5, 48), g = pc.fans[i] ?? pc.fans[0], own = pc.fans[i] ? i : 0;
      put("fans", s, rise(125), { i: own, unknown: !g, pin: [fx + (i ? 20 : -20), 15.6, fz - 22] });
      put("fans", null, rise(125), { i: own, unknown: !g, mesh: "blades", spins: true, bounds: [], base: basis([0.6, 0, 0], [0, 0, -0.6], [0, 0.42, 0], [fx, 10, fz]) });
    });
    pc.ram.slice(0, 2).forEach((_, i) => {
      const s = new Solid(at.ram[i][0], 6, at.ram[i][1]).look("#1d3a33", 0.4).box(0, 0, 0, 68, 1.2, 30, 0.2).look("#0d0f11", 0.45);
      for (let k = 0; k < 4; k++) s.box(5 + k * 15.6, 1.2, 7, 11, 1.4, 15, 0.3);
      put("ram", s.look("#b8964a", 0.8).box(2, 0, 30, 64, 1.2, 2, 0.1), rise(48), { i });
    });
    pc.disks.map((kind, i) => [kind, i]).filter(([kind]) => kind !== "USB").slice(0, 2).forEach(([, i], k) => put("disks", new Solid(at.disks[k][0], 6, at.disks[k][1]).look("#1d3a33", 0.4).box(0, 0, 0, 80, 1.2, 22, 0.2).look("#0d0f11", 0.45).box(8, 1.2, 3, 13, 1.6, 16, 0.4).box(25, 1.2, 3, 19, 1.6, 16, 0.4).box(50, 1.2, 3, 19, 1.6, 16, 0.4), rise(48), { i }));
  }
  /** The external supply of the ones that have it, with its cable. */
  const brickOf = (x, z, end) => new Solid().look("#1f2326", 0.45).box(x, 0, z, 55, 28, 125, 5).look("#101214", 0.4).hose([x + 28, 14, z], [x + 28, 14, z - 60], [end[0] + 39, end[1], end[2] - 10], end, 2.4, 10, 30);

  /** Lying open on the table, seen through its keyboard. */
  function laptop(pc) {
    const pieces = [], put = (key, solid, away = [0, 0, 0], more = {}) => pieces.push({ key, solid, away, base: STILL, ...more }), rise = (mm) => [0, mm, 0];
    const shell = new Solid().look("#4c5255", 0.6).box(0, 0, 0, 360, 3, 250, 1.4);
    for (const b of [[0, 3, 0, 3, 14, 250], [357, 3, 0, 3, 14, 250], [3, 3, 0, 354, 14, 3], [3, 3, 247, 354, 14, 3]]) shell.box(...b, 0.8);
    for (const x of [60, 260]) shell.look("#1b1e20", 0.5).box(x, 14, -6, 40, 7, 8, 2);
    put(null, shell, undefined, { shell: true });
    const tilt = 0.32, lid = new Solid().look("#4c5255", 0.6).box(0, 0, -5, 360, 224, 5, 1.6).look("#0e1113", 0.95).box(6, 10, 0, 348, 206, 0.6, 0.2);
    put(null, lid, undefined, { shell: true, base: basis([1, 0, 0], [0, Math.cos(tilt), -Math.sin(tilt)], [0, Math.sin(tilt), Math.cos(tilt)], [0, 19, 0]) });
    const deck = new Solid().look("#a9b1b4", 1).box(0, 17, 0, 360, 2, 250, 0.8);
    for (let r = 0; r < 5; r++) for (let k = 0; k < 14; k++) deck.box(30 + k * 21.6, 19, 30 + r * 20, 18.6, 1.2, 17, 0.4);
    deck.box(120, 19, 156, 120, 0.6, 74, 0.4);
    put(null, deck, rise(150), { glass: true });
    insides(put, pc, {
      board: [16, 14, 328, 112], chips: [[100, 24, 10, 10], [172, 60, 12, 12], [250, 62, 8, 8]], caps: [110, 78, 12], boardPin: [250, 6, 112], cpu: [118, 34], gpu: [204, 32],
      pipes: [[96, 30], [264, 30]], fans: [[54, 56], [306, 56]], ram: [[108, 86], [184, 86]], disks: [[262, 102], [20, 102]],
    });
    const battery = new Solid().look("#1b1e20", 0.4); for (let k = 0; k < 4; k++) battery.box(40 + k * 70.5, 4, 142, 68.5, 8, 94, 2.5);
    put("battery", battery, rise(30));
    put("psu", brickOf(412, 70, [363.4, 9, 24]), [40, 0, 0], { pin: [440, 28, 150] });
    return { pieces, free: [], room: {}, missing: 0, lamps: [], box: [[0, 0, -70], [470, 235, 250]], floor: 0, home: [0.35, 0.72], middle: [225, 60, 120], sides: [["fans", "cpu", "ram", "board"], ["gpu", "disks", "psu"]] };
  }

  /** A box that fits in a hand, with its cover off and its supply beside it. */
  function smallPc(pc) {
    const pieces = [], put = (key, solid, away = [0, 0, 0], more = {}) => pieces.push({ key, solid, away, base: STILL, ...more }), W = 214, D = 206, H = 52, skin = pc.white ? WHITE : DARK;
    const shell = new Solid().look(skin, 0.45).box(0, 0, 0, W, 3, D, 2);
    for (const b of [[0, 3, 0, 4, H, D], [W - 4, 3, 0, 4, H, D], [4, 3, 0, W - 8, H, 4], [4, 3, D - 4, W - 8, H, 4]]) shell.box(...b, 1.4);
    // What it offers at the front, and the feet.
    shell.look("#0c0e10", 0.5); for (const [x, w] of [[34, 16], [60, 16], [88, 10]]) shell.box(x, 22, D, w, 7, 0.8, 0.3);
    shell.look(INK, 0.3, 0.55).round([W - 32, 26, D], 2, 7, 1, 4.6, 28);
    shell.look("#101214", 0.2); for (const x of [14, W - 34]) for (const z of [14, D - 34]) shell.box(x, -4, z, 20, 4, 20, 2);
    put(null, shell, undefined, { shell: true });
    const cover = new Solid().look("#a9b1b4", 1).box(0, H + 3, 0, W, 3, D, 1.4);
    for (let k = 0; k < 14; k++) cover.box(28 + k * 11.6, H + 6, 24, 5, 0.6, 76, 0.2);
    put(null, cover, [0, 170, 0], { glass: true });
    insides(put, pc, {
      board: [10, 10, 194, 184], chips: [[176, 88, 12, 12], [188, 34, 9, 9], [104, 20, 8, 8]], caps: [174, 110, 3], boardPin: [192, 6, 140], cpu: [124, 32], gpu: [124, 74],
      pipes: [[98, 22], [186, 22]], fans: [[56, 58]], ram: [[20, 120], [98, 120]], disks: [[20, 162], [108, 162]],
    });
    put("psu", brickOf(282, 40, [W + 3.4, 16, 30]), [40, 0, 0], { pin: [310, 28, 120] });
    return { pieces, free: [], room: {}, missing: 0, lamps: [], box: [[0, -4, 0], [338, 58, D]], floor: -4, home: [0.32, 0.86], middle: [168, 20, 100], sides: [["fans", "cpu", "disks", "ram"], ["gpu", "board", "psu"]] };
  }

  /** Seen from its back, without the cover: that is where the PC is, behind its screen. */
  function allInOne(pc) {
    const pieces = [], put = (key, solid, away = [0, 0, 0], more = {}) => pieces.push({ key, solid, away, base: STILL, ...more }), W = 540, D = 326, skin = pc.white ? WHITE : DARK;
    const shell = new Solid().look(skin, 0.45).box(0, 0, 0, W, 3, D, 2).look("#0b0d0f", 0.95).box(6, -5, 6, W - 12, 5, D - 12, 0.6);
    shell.look(skin, 0.45); for (const b of [[0, 3, 0, 5, 24, D], [W - 5, 3, 0, 5, 24, D], [5, 3, 0, W - 10, 24, 5], [5, 3, D - 5, W - 10, 24, 5]]) shell.box(...b, 1.4);
    shell.look("#14171a", 0.3); for (const x of [26, W - 116]) shell.box(x, 4, D - 46, 90, 14, 30, 4); // the speakers
    put(null, shell, undefined, { shell: true });
    put(null, new Solid().look("#a9b1b4", 1).box(0, 27, 0, W, 3, D, 1.4), [0, 190, 0], { glass: true });
    insides(put, pc, {
      board: [140, 24, 260, 186], chips: [[366, 120, 14, 14], [156, 44, 12, 12], [158, 110, 9, 9], [372, 60, 10, 10]], caps: [206, 98, 10], boardPin: [380, 6, 190], cpu: [214, 50], gpu: [296, 46],
      pipes: [[120, 42], [420, 42]], fans: [[78, 64], [462, 64]], ram: [[176, 128], [252, 128]], disks: [[166, 178], [258, 178]],
    });
    const supply = new Solid().look("#1f2326", 0.45).box(412, 4, 124, 106, 18, 128, 2.5).look("#4e5558", 0.7); for (let k = 0; k < 9; k++) supply.box(420 + k * 10.6, 22, 134, 5, 0.8, 70, 0.2);
    put("psu", supply, [0, 60, 0], { pin: [470, 22.8, 226] });
    const TOP = D + 84; // from the table to its upper edge
    for (const p of pieces) lift(p, TOP);
    const foot = new Solid().look(skin, 0.5).box(170, 0, -70, 200, 5, 170, 2).box(238, 5, -34, 64, 96, 14, 3);
    pieces.push({ key: null, solid: foot, away: [0, 0, 0], base: STILL, shell: true });
    return { pieces, free: [], room: {}, missing: 0, lamps: [], box: [[0, 0, -70], [W, TOP, 100]], floor: 0, home: [0.42, 0.14], middle: [W / 2, TOP / 2 + 20, 14], sides: [["fans", "cpu", "ram", "board"], ["gpu", "disks", "psu"]] };
  }
  /** Puts upright something that was lying down: what looked up looks at whoever sees it, and its far side is up, at `top`. */
  function lift(p, top) {
    const turned = ([x, y, z]) => [x, -z, y], moved = (at) => add(turned(at), [0, top, 0]);
    if (p.solid) {
      const { v } = p.solid;
      for (let k = 0; k < v.length; k += 11) for (const [from, way] of [[k, moved], [k + 3, turned]]) [v[from], v[from + 1], v[from + 2]] = way([v[from], v[from + 1], v[from + 2]]);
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
    const s = new Solid().look("#2a2e30", 0.3), N = 72, edge = (t) => { const c = Math.abs(Math.cos(t)), q = Math.abs(Math.sin(t)); return 59.5 / (c ** 9 + q ** 9) ** (1 / 9); };
    for (let k = 0; k < N; k++) {
      const [a, b] = [k, k + 1].map((v) => v / N * Math.PI * 2), at = (t, r, z) => [Math.cos(t) * r, Math.sin(t) * r, z], [ea, eb] = [edge(a), edge(b)], n = (t, q = 1) => [Math.cos(t) * q, Math.sin(t) * q, 0];
      s.quad(at(a, 57, 12), at(b, 57, 12), at(b, eb, 12), at(a, ea, 12), [0, 0, 1]).quad(at(a, 57, -12), at(b, 57, -12), at(b, eb, -12), at(a, ea, -12), [0, 0, -1]);
      s.quad(at(a, 57, -12), at(b, 57, -12), at(b, 57, 12), at(a, 57, 12), n((a + b) / 2, -1)).quad(at(a, ea, -12), at(b, eb, -12), at(b, eb, 12), at(a, ea, 12), n((a + b) / 2));
    }
    s.round([0, 0, -12], 2, 21, 6);
    for (const t of [0.6, 2.2, 3.75, 5.3]) { const [c, q] = [Math.cos(t), Math.sin(t)], [x, y] = [-q * 2.2, c * 2.2]; for (const z of [-12, -8]) s.quad([c * 20 - x, q * 20 - y, z], [c * 20 + x, q * 20 + y, z], [c * 57 + x, q * 57 + y, z], [c * 57 - x, q * 57 - y, z], [0, 0, z < -10 ? -1 : 1]); }
    s.look("#101214", 0.1); for (const x of [-52, 52]) for (const y of [-52, 52]) s.round([x, y, 11.6], 2, 2.6, 0.5, 0, 12);
    return s;
  }
  const fanRing = () => new Solid().look("#cfd3d4", 0.2, 0).round([0, 0, 11.1], 2, 57, 1, 53.6, 72, 0.35);
  function fanBlades() {
    const s = new Solid().look("#3b4144", 0.45).round([0, 0, -6], 2, 20, 16).look("#50575a", 0.7).round([0, 0, 10], 2, 13, 0.6), R = 9, V = 6;
    s.look("#454b4e", 0.5);
    for (let b = 0; b < 9; b++) {
      const at = (u, v) => { const r = 18 + u * 34.5, t = b / 9 * Math.PI * 2 + u * 0.55 + (v - 0.5) * (0.62 + 0.1 * u); return [Math.cos(t) * r, Math.sin(t) * r, (0.5 - v) * (17 - 5 * u) + Math.sin(v * Math.PI) * 2.5]; };
      const normal = (u, v) => unit(cross(sub(at(u + 0.01, v), at(u - 0.01, v)), sub(at(u, v + 0.01), at(u, v - 0.01))));
      for (let i = 0; i < R; i++) for (let j = 0; j < V; j++) for (const [u, v] of [[i, j], [i + 1, j], [i + 1, j + 1], [i, j], [i + 1, j + 1], [i, j + 1]]) s.p(at(u / R, v / V), normal(u / R, v / V));
    }
    return s;
  }
  /** A flat square whose colour carries its own coordinates, for what the shader draws on it. */
  function sheet(corners, uv) {
    const s = new Solid();
    for (const i of [0, 1, 2, 0, 2, 3]) { s.c = [...uv[i], 0]; s.p(corners[i], [0, 0, 1], 1); }
    return s;
  }
  const HALO = 76;
  const halo = () => sheet([[-HALO, -HALO, 14.5], [HALO, -HALO, 14.5], [HALO, HALO, 14.5], [-HALO, HALO, 14.5]], [[-1, -1], [1, -1], [1, 1], [-1, 1]]);

  /* ---------- WebGL ---------- */
  const VERTEX = `#version 300 es
layout(location=0) in vec3 p; layout(location=1) in vec3 n; layout(location=2) in vec4 c; layout(location=3) in float e;
uniform mat4 view, model, sun; out vec3 at, normal, own; out vec4 tone, shade; out float led;
void main() { vec4 w = model * vec4(p, 1); at = w.xyz; own = p; normal = mat3(model) * n; tone = c; led = e; shade = sun * w; gl_Position = view * w; }`;
  const FRAGMENT = `#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 at, normal, own; in vec4 tone, shade; in float led; out vec4 color;
const int GLASS = 1, HALO = 2, LABEL = 3, FLOOR = 4, GLOW = 5;
uniform vec3 eye, dye; uniform float time, alpha, hue0, dim, level, power; uniform int mode, lights, lampCount;
uniform vec4 heat, pick; uniform sampler2DShadow map; uniform sampler2D text; uniform vec4 lamps[8]; uniform vec3 dyes[8]; uniform vec2 ground;
vec3 rainbow(float h) { return clamp(abs(fract(h + vec3(0, 2. / 3., 1. / 3.)) * 6. - 3.) - 1., 0., 1.); }
float hash(vec3 p) { p = fract(p * .3183 + vec3(.71, .113, .419)) * 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float land(vec3 x) {
  vec3 i = floor(x), f = fract(x), u = f * f * (3. - 2. * f); vec2 o = vec2(0, 1);
  return mix(mix(mix(hash(i), hash(i + o.yxx), u.x), mix(hash(i + o.xyx), hash(i + o.yyx), u.x), u.y), mix(mix(hash(i + o.xxy), hash(i + o.yxy), u.x), mix(hash(i + o.xyy), hash(i + 1.), u.x), u.y), u.z);
}
// What the lamp number i leaves on a surface.
vec3 lampAt(int i, vec3 n, float soft) { vec3 d = lamps[i].xyz - at; float q = dot(d, d); return dyes[i] * (max(dot(n, normalize(d)), 0.) * .85 + .15) * 3400. / (q + soft); }
/* A part in the colour of its figure: lit from inside, the more the higher, and with the contour lines
   of a map, which are closer together where the figure is higher. The level is that height, and -1 is the
   case, which is only hinted at. */
vec3 painted(vec3 c, vec3 n, vec3 v) {
  float lum = dot(c, vec3(.35)), k = clamp(level, 0., 1.), edge = pow(1. - abs(dot(n, v)), 2.);
  float h = land(own / 58. + 3.) * mix(3., 11., k) - time * .25 * k, rise = fwidth(h), line = (1. - smoothstep(rise * .3, rise * 1.3, abs(fract(h - .5) - .5))) * smoothstep(.5, .2, rise);
  vec3 part = heat.rgb * (.05 + lum * (.75 + .35 * k) + k * k * .4 + edge * (.22 + k * 1.1)) + mix(heat.rgb, vec3(1), .25) * line * (.06 + .5 * k);
  vec3 shell = vec3(.42, .5, .55) * (.008 + lum * .13 + edge * .16);
  return mix(part, shell, clamp(-level, 0., 1.));
}
vec3 lamp(float h) { return power * (lights == 2 ? pow(mix(vec3(1), rainbow(h - time * .07), .92), vec3(1.6)) : lights == 1 ? dye : vec3(0)); }
float shadow(vec3 n, vec3 l) { vec3 s = shade.xyz / shade.w * .5 + .5; s.z -= .0016 + .003 * (1. - max(dot(n, l), 0.)); float v = 0.; for (int i = 0; i < 9; i++) v += texture(map, s + vec3(vec2(i % 3 - 1, i / 3 - 1) / 1400., 0)); return v / 9.; }
void main() {
  vec3 l = normalize(vec3(.45, .8, .75));
  if (mode == HALO) { float r = length(tone.xy), g = (exp(-pow((r - .74) * 8., 2.)) + .3 * exp(-pow((r - .74) * 3.4, 2.))) * smoothstep(1., .86, r); color = vec4(lamp(hue0 + (tone.y / max(r, .01) * .5 + .5) * .35) * g * .42, 0); return; }
  if (mode == LABEL) { float t = texture(text, tone.xy).a * .92 * (1. - dim); color = vec4(vec3(.9) * t, t); return; }
  if (mode == GLOW) { float r = length(tone.xy); color = vec4(dye * exp(-r * r * 4.5) * smoothstep(1., .6, r) * alpha, 0); return; }
  if (mode == FLOOR) {
    // The shadow of the PC, and its lights on the table.
    vec3 spill = vec3(0); for (int i = 0; i < lampCount; i++) spill += lights > 0 ? lampAt(i, vec3(0, 1, 0), 14000.) : vec3(0);
    float fade = smoothstep(1., .35, length((at.xz - ground) / vec2(620., 480.)));
    color = vec4((1. - exp(-spill * .55 * (1. - dim) * alpha)) * fade * fade, (1. - shadow(vec3(0, 1, 0), l)) * .5 * fade); return;
  }
  vec3 v = normalize(eye - at), n = normalize(normal); if (dot(n, v) < 0.) n = -n;
  vec3 base = tone.rgb; float gloss = tone.a;
  vec3 l2 = normalize(vec3(-.7, .25, .5)), h = normalize(l + v);
  float metal = smoothstep(.5, .95, gloss), power = mix(12., 160., gloss), rim = pow(1. - max(dot(n, v), 0.), 4.);
  if (mode == GLASS) { float spark = pow(max(dot(n, h), 0.), 220.), a = alpha * (1. + rim * 14. + spark * 26.); color = vec4(vec3(.72, .75, .76) * min(a, 1.), min(a, 1.)); return; }
  float lit = shadow(n, l);
  vec3 sky = mix(vec3(.12, .12, .125), vec3(.54, .55, .57), n.y * .5 + .5), glint = mix(vec3(.05), base * 1.6 + .08, metal);
  vec3 c = base * (1. - metal * .55) * (sky + vec3(2.7, 2.6, 2.45) * max(dot(n, l), 0.) * lit + vec3(.64, .67, .72) * max(dot(n, l2), 0.));
  c += glint * (pow(max(dot(n, h), 0.), power) * lit * mix(.6, 3.2, gloss) + pow(max(dot(n, normalize(l2 + v)), 0.), power * .5) * .5) + rim * vec3(.12, .125, .13) * (.4 + gloss);
  vec3 spill = vec3(0); if (lights > 0) for (int i = 0; i < lampCount; i++) spill += lampAt(i, n, 2400.);
  if (lights < 3) c += spill * (base + .03);
  if (led > .5) c = lights == 1 || lights == 2 ? mix(base * .5, lamp(led - 1. + hue0) * 1.7 + .12, power) : base * .5;
  if (heat.a > 0.) c = mix(c, painted(c, n, v), heat.a);
  if (lights == 3) c += spill * (base + .06) * .8; // what the hot parts leave on the ones beside them
  c += pick.rgb * (pow(1. - max(dot(n, v), 0.), 1.6) * 1.1 + .1) * pick.a;
  c = 1. - exp(-c * 1.35 * (1. - dim));
  color = vec4(pow(c, vec3(1. / 2.2)) * alpha, alpha);
}`;
  // The air: ribbons that always face the camera. Each one is a faint haze with a thin bright thread
  // that goes along it, and specks of dust on it. What each fan has blown so far is in `gone`, so
  // another speed never makes them jump.
  const AIR_VERTEX = `#version 300 es
layout(location=0) in vec3 p; layout(location=1) in vec3 way; layout(location=2) in vec4 k; layout(location=3) in vec2 near;
uniform mat4 view; uniform float gone[17], aspect; uniform vec2 heats; out float along, side, warm, ends, own;
void main() {
  vec4 a = view * vec4(p, 1), b = view * vec4(p + way, 1);
  vec2 t = (b.xy / b.w - a.xy / a.w) * vec2(aspect, 1); t /= max(length(t), 1e-6);
  along = k.x / 190. - gone[int(k.z)] + k.w; side = k.y; warm = clamp(dot(near, heats), 0., 1.); ends = smoothstep(0., 90., k.x); own = k.w;
  gl_Position = vec4(a.xy + vec2(-t.y / aspect, t.x) * k.y * 9. * 3.4, a.zw);
}`;
  const AIR_FRAGMENT = `#version 300 es
precision highp float; in float along, side, warm, ends, own; uniform vec3 tones[3]; uniform float alpha; out vec4 color;
// A thread with a soft tail: f is how much of its length has gone by.
float thread(float f, float thin) { return smoothstep(0., .9, f) * smoothstep(1., .955, f) * exp(-side * side * thin * mix(3., 1., f)); }
void main() {
  float slow = along * .62 + own * 7.3, dust = fract(along * 1.4 + own * 3.1);
  vec2 speck = vec2((dust - .5) * 136., (side - sin(own * 40.) * .5) * 9.);
  float a = thread(fract(along), 160.) * .85 + thread(fract(slow), 60.) * .3 + exp(-dot(speck, speck) / 3.) * .9 + .07 * exp(-side * side * 4.) * (1. - side * side);
  vec3 c = mix(mix(tones[0], tones[1], smoothstep(0., .5, warm)), tones[2], smoothstep(.5, 1., warm));
  a *= alpha * ends;
  color = vec4(pow(c * 1.5 + .03, vec3(1. / 2.2)) * a, a * .6); // it adds some of its light to what is behind
}`;
  const SHADOWS = "#version 300 es\nprecision highp float; void main() {}";
  const SHADOW = 2048, FOCUS = 3.4, NEAR = 200, FAR = 7000;

  /** Null if this browser cannot do it, or would do it with the processor. */
  function start(canvas) {
    const gl = canvas.getContext("webgl2", { antialias: true, alpha: true, powerPreference: "low-power", failIfMajorPerformanceCaveat: true });
    if (!gl) return null;
    let main, flat, airy, air = null, meshes, shadows, live, scene = null, moved = true, shadowed = 1, view = STILL, eye = [0, 0, 0], aim = eye;

    function program(vs, fs) {
      const p = gl.createProgram();
      for (const [type, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const s = gl.createShader(type); gl.shaderSource(s, source); gl.compileShader(s); gl.attachShader(p, s); }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || "WebGL");
      const known = new Map(), at = (name) => { if (!known.has(name)) known.set(name, gl.getUniformLocation(p, name)); return known.get(name); };
      return { use: () => gl.useProgram(p), at };
    }
    function upload(solid) {
      const vao = gl.createVertexArray(), buffer = gl.createBuffer();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(solid.v), gl.STATIC_DRAW);
      [[3, 0], [3, 12], [4, 24], [1, 40]].forEach(([n, from], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 44, from); });
      return { vao, buffer, count: solid.v.length / 11 };
    }
    function prepare() {
      main = program(VERTEX, FRAGMENT);
      flat = program(VERTEX, SHADOWS);
      airy = program(AIR_VERTEX, AIR_FRAGMENT);
      air = null;
      meshes = { frame: upload(fanFrame()), ring: upload(fanRing()), blades: upload(fanBlades()), halo: upload(halo()), glow: upload(sheet([[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0]], [[-1, -1], [1, -1], [1, 1], [-1, 1]])), floor: null };
      live = [];
      const map = gl.createTexture(), target = gl.createFramebuffer();
      gl.bindTexture(gl.TEXTURE_2D, map);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW, SHADOW);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, map, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      shadows = { map, target };
    }
    try { prepare(); } catch (error) { console.error(error); return null; }

    /** The lines of the air as triangles, two for each step. They are only worked out when somebody wants to see them. */
    function prepareAir() {
      const v = [];
      airflow(scene).forEach(({ i, points }, n) => {
        const corner = (k, side) => { const [x, y, z, ...near] = points[k], a = points[Math.max(k - 1, 0)], b = points[Math.min(k + 1, points.length - 1)]; v.push(x, y, z, ...unit(sub(b.slice(0, 3), a.slice(0, 3))), k * PACE, side, i < 0 ? 16 : i % 16, (n * 0.37) % 1, ...near); };
        for (let k = 1; k < points.length; k++) for (const [at, side] of [[k - 1, -1], [k - 1, 1], [k, 1], [k - 1, -1], [k, 1], [k, -1]]) corner(at, side);
      });
      const vao = gl.createVertexArray(), buffer = gl.createBuffer();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
      [[3, 0], [3, 12], [4, 24], [2, 40]].forEach(([size, from], k) => { gl.enableVertexAttribArray(k); gl.vertexAttribPointer(k, size, gl.FLOAT, false, 48, from); });
      return { vao, buffer, count: v.length / 12 };
    }
    /** Writes another text on a piece that has one, like the screen of a monitor. */
    function write(p, words) {
      if (!p.drawn || p.label.text === words) return;
      p.label.text = words;
      gl.deleteTexture(p.drawn.texture);
      p.drawn.texture = written(p.label);
    }
    /** A text as a texture, as big as its place on the part allows. */
    function written({ text: words, w, h, middle = false }) {
      const paper = document.createElement("canvas"), pen = paper.getContext("2d");
      [paper.width, paper.height] = [Math.round(w * 4), Math.round(h * 4)];
      const font = (px) => { pen.font = `600 ${px}px Bahnschrift, "DIN Alternate", system-ui, sans-serif`; };
      font(paper.height * 0.8);
      font(Math.min(paper.height * 0.8, paper.height * 0.8 * paper.width / pen.measureText(words).width));
      pen.textBaseline = "middle";
      pen.textAlign = middle ? "center" : "left";
      pen.fillText(words, middle ? paper.width / 2 : 0, paper.height * 0.54);
      const texture = gl.createTexture();
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, paper);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      for (const wrap of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, wrap, gl.CLAMP_TO_EDGE);
      return texture;
    }
    /** Takes what `layout` decided and leaves the drawing ready. */
    function build(next) {
      for (const m of live.splice(0)) { gl.deleteVertexArray(m.vao); gl.deleteBuffer(m.buffer); if (m.texture) gl.deleteTexture(m.texture); }
      if (air) { gl.deleteVertexArray(air.vao); gl.deleteBuffer(air.buffer); air = null; }
      scene = next;
      const own = (solid) => { const m = upload(solid); live.push(m); return m; };
      for (const p of scene.pieces) {
        p.heat ??= [0, 0, 0, 0, 0];
        if (p.solid) { p.drawn = own(p.solid); p.solid.v = null; } // the graphics card has them now
        else if (p.label) {
          const { at: [x, y, z], w, h } = p.label;
          p.drawn = own(sheet([[x, y, z], [x + w, y, z], [x + w, y + h, z], [x, y + h, z]], [[0, 1], [1, 1], [1, 0], [0, 0]]));
          p.drawn.texture = written(p.label);
        } else p.drawn = meshes[p.mesh];
      }
      const [[x, , z], [X, , Z]] = scene.box, y = scene.floor;
      meshes.floor = own(sheet([[x - 500, y, z - 400], [X + 500, y, z - 400], [X + 500, y, Z + 400], [x - 500, y, Z + 400]], [[0, 0], [0, 0], [0, 0], [0, 0]]));
      moved = true;
    }
    /** Where a piece is now: its own turn, and how far it went from its place. */
    function place(p, apart, turned = true) {
      let m = turned && p.turn ? mul(p.base, spun(p.turn)) : p.base;
      if (apart) { m = m.slice(); for (const i of [0, 1, 2]) m[12 + i] += p.away[i] * eased(apart); }
      return m;
    }
    /** The nearest the camera can be with everything inside its part of the window, and how far it has to look aside for the PC to be in its middle: `[distance, x, y]`. */
    function fit({ right, up, out }, wide, high, apart) {
      const boxes = apart ? scene.pieces.flatMap((p) => extent(p).map((b) => b.map((v, i) => v + p.away[i % 3]))) : [[...scene.box[0], ...scene.box[1]]];
      const corners = boxes.flatMap((b) => times(8, (i) => { const q = sub([b[i & 1 ? 3 : 0], b[i & 2 ? 4 : 1], b[i & 4 ? 5 : 2]], scene.middle); return [dot(q, right), dot(q, up), dot(q, out)]; }));
      let far = 3000, x = 0, y = 0;
      for (let round = 0; round < 4; round++) { // nearer things look bigger, so it takes a few tries
        const [l, r, b, t] = [0, 1].flatMap((k) => { const seen = corners.map((q) => q[k] * FOCUS / (far - q[2])); return [Math.min(...seen), Math.max(...seen)]; });
        far *= Math.max((r - l) / 2 / wide, (t - b) / 2 / high);
        [x, y] = [(l + r) / 2, (b + t) / 2];
      }
      return [far, x, y];
    }
    /** Where the light of each painted part is, from the highest figure: `{ at, reach, level, colour }`. */
    function glows(open) {
      const own = scene.pieces.filter((p) => p.key && p.heat[3] > 0 && p.heat[4] > 0.05 && !p.fades && !p.die && p.core == null && extent(p).length);
      return own.map((p) => { const [b] = extent(p), size = [0, 1, 2].map((k) => b[k + 3] - b[k]); return { at: size.map((v, k) => b[k] + v / 2 + p.away[k] * open), reach: Math.hypot(...size) / 2, level: p.heat[4] * Math.min(p.heat[3], 1), colour: p.heat.slice(0, 3) }; })
        .sort((a, b) => b.level * b.reach - a.level * a.reach).slice(0, 8);
    }
    /** What lets the rest show through. */
    const clear = (p) => p.glass || p.cover && eye[2] < 0;
    const extent = (p) => p.extent ??= (() => { const all = p.bounds ?? p.solid?.boxes ?? []; return all.length ? [[0, 1, 2, 3, 4, 5].map((i) => Math[i < 3 ? "min" : "max"](...all.map((b) => b[i])))] : []; })();
    /** The box of a part, where its pieces are now: of the ones that matter most, if it has some. */
    function boundsOf(key, open) {
      const pieces = scene.pieces.filter((p) => p.key === key && !p.fades), main = pieces.filter((p) => p.pin);
      const all = (main.length ? main : pieces).flatMap((p) => extent(p).map((b) => b.map((v, i) => v + p.away[i % 3] * open)));
      return all.length ? [0, 1, 2, 3, 4, 5].map((i) => Math[i < 3 ? "min" : "max"](...all.map((b) => b[i]))) : null;
    }
    const seenFrom = (yaw, pitch) => { const [sy, cy, sp, cp] = [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch)]; return { right: [cy, 0, -sy], up: [-sy * sp, cp, -cy * sp], out: [sy * cp, sp, cy * cp] }; };

    /**
     * `look`: `{ yaw, pitch, zoom, apart, area: [left, top, right, bottom], lights, dye, time, hot, tint, open, air, focus }`, with the area in fractions of the canvas.
     * `lights`: 0 none, 1 the colour `dye`, 2 all of them, 3 each part shines with the colour of its figure, `heat`: `[r, g, b, how much, height]`.
     * `power`: how much a piece is on, from 0 to 1, without which all of them are.
     * `air`: `{ alpha, gone, heats, tones }`. `table`: how much of the lights shows on it, 0 where it is as light as paper. `focus`: `{ key, near }`, the part that the camera is going to and how much of the way it has gone.
     * Without `quality`, 1, it draws with all the detail of the screen.
     */
    function draw(look, quality = 1) {
      if (!scene || gl.isContextLost()) return;
      const { clientWidth, clientHeight } = canvas, dpr = Math.min(devicePixelRatio, 1.5) * quality, W = Math.round(clientWidth * dpr), H = Math.round(clientHeight * dpr);
      if (!W || !H) return;
      if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
      const { apart } = look, [l, t, r, b] = look.area, aspect = W / H, open = eased(apart);
      // The room comes from the first point of view, so that turning it does not change its size.
      const at = seenFrom(...scene.home), wide = aspect * (r - l), high = b - t;
      const key = [wide, high].join();
      if (scene.fitted !== key) { scene.fitted = key; scene.fits = [fit(at, wide, high, false), fit(at, wide, high, true)]; }
      let [near, aside, above] = [0, 1, 2].map((i) => scene.fits[0][i] + (scene.fits[1][i] - scene.fits[0][i]) * open), middle = scene.middle;
      const { right, up, out } = seenFrom(look.yaw, look.pitch), { key: chosen, near: approach } = look.focus, all = approach > 0 ? boundsOf(chosen, open) : null;
      if (all) { // half of its part of the window for the chosen one, in the middle
        const size = [0, 1, 2].map((k) => all[k + 3] - all[k]), reach = Math.hypot(...size) / 2, k = eased(approach), close = Math.min(Math.max(reach * FOCUS / (0.7 * Math.min(wide, high)), 560), near);
        near *= (close / near) ** k;
        [aside, above] = [aside * (1 - k), above * (1 - k)];
        middle = add(middle, sub([0, 1, 2].map((i) => (all[i] + all[i + 3]) / 2), middle), k);
      }
      const far = near * 1.03 / look.zoom;
      eye = add(middle, out, far);
      aim = middle;
      const lens = new Float32Array([FOCUS / aspect, 0, 0, 0, 0, FOCUS, 0, 0, 1 - l - r + aside / aspect, t + b - 1 + above, (FAR + NEAR) / (NEAR - FAR), -1, 0, 0, 2 * FAR * NEAR / (NEAR - FAR), 0]);
      const towards = (x, y, z, from) => new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, from), -dot(y, from), -dot(z, from), 1]);
      view = mul(lens, towards(right, up, out, eye));
      const sz = unit([0.45, 0.8, 0.75]), sx = unit(cross([0, 1, 0], sz)), sy = cross(sz, sx), S = 620, deep = 2300;
      const sun = mul(new Float32Array([1 / S, 0, 0, 0, 0, 1 / S, 0, 0, 0, 0, -2 / deep, 0, 0, 0, -(deep + 200) / deep, 1]), towards(sx, sy, sz, add(scene.middle, sz, 1200)));

      gl.enable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, shadows.map);
      const send = (use, mesh, m) => { gl.uniformMatrix4fv(use.at("model"), false, m); gl.bindVertexArray(mesh.vao); gl.drawArrays(gl.TRIANGLES, 0, mesh.count); };
      const faded = (p) => p.fades && apart > 0.05, solid = (p) => !clear(p) && !p.label && p.mesh !== "halo" && !faded(p);
      if (moved || shadowed !== apart) { // the shadows only change when something moves
        [moved, shadowed] = [false, apart];
        flat.use();
        gl.bindFramebuffer(gl.FRAMEBUFFER, shadows.target);
        gl.viewport(0, 0, SHADOW, SHADOW);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        gl.uniformMatrix4fv(flat.at("view"), false, sun);
        for (const p of scene.pieces) if (solid(p) || p.cover) send(flat, p.drawn, place(p, apart, false));
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      }
      main.use();
      gl.viewport(0, 0, W, H);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const u = main.at, mode = (n, alpha = 1) => { gl.uniform1i(u("mode"), n); gl.uniform1f(u("alpha"), alpha); }, plain = () => { gl.uniform4f(u("heat"), 0, 0, 0, 0); gl.uniform4f(u("pick"), 0, 0, 0, 0); gl.uniform1f(u("level"), 0); };
      gl.uniformMatrix4fv(u("view"), false, view);
      gl.uniformMatrix4fv(u("sun"), false, sun);
      gl.uniform3fv(u("eye"), eye);
      gl.uniform1f(u("time"), look.time);
      gl.uniform1i(u("lights"), look.lights);
      gl.uniform3fv(u("dye"), linear(look.dye));
      gl.uniform1i(u("map"), 0);
      gl.uniform1i(u("text"), 1);
      gl.uniform1f(u("hue0"), 0);
      gl.uniform2f(u("ground"), scene.middle[0], scene.middle[2]);
      // Eight lamps light the rest well enough: with more fans, one for every few.
      const every = Math.ceil(scene.lamps.length / 8), scaled = look.lights === 3 ? glows(open) : [];
      const powerOf = (p) => look.power && p ? look.power(p) : 1, dimmed = (colour, k) => k === 1 ? colour : colour.map((v) => v * k);
      const lit = look.lights === 3 ? scaled.map(({ at, level, colour }) => [at, colour.map((v) => v * level * 1.6)])
        : scene.lamps.filter((_, i) => i % every === 0).map((lamp) => [add(lamp.at, lamp.away, open), dimmed(lamp.colour ? linear(lamp.colour) : look.lights === 1 ? linear(look.dye) : rainbow(lamp.hue - look.time * 0.07), powerOf(lamp.of))]);
      gl.uniform1i(u("lampCount"), lit.length);
      if (lit.length) {
        gl.uniform4fv(u("lamps[0]"), lit.flatMap(([at]) => [...at, 0]));
        gl.uniform3fv(u("dyes[0]"), lit.flatMap(([, colour]) => colour));
      }
      /** With the lights of a piece: none, its own colour or the ones of the whole PC. */
      const lightUp = ({ colour, lit: on = true }) => { gl.uniform1i(u("lights"), look.lights === 3 ? 3 : on && look.lights ? colour ? 1 : look.lights : 0); if (colour || look.lights === 1) gl.uniform3fv(u("dye"), linear(colour || look.dye)); };

      mode(0);
      const tint = linear(look.tint ?? "#ffffff");
      for (const p of scene.pieces) {
        if (!solid(p)) continue;
        gl.uniform4f(u("heat"), p.heat[0], p.heat[1], p.heat[2], p.heat[3]);
        gl.uniform1f(u("level"), p.heat[4]);
        gl.uniform4f(u("pick"), ...tint, Number(look.hot?.(p) ?? 0) * (look.open ? 0.4 : 1));
        gl.uniform1f(u("dim"), p.key === chosen ? 0 : approach * 0.72);
        gl.uniform1f(u("power"), powerOf(p));
        const m = place(p, apart);
        send(main, p.drawn, m);
        if (p.mesh === "frame") { gl.uniform1f(u("hue0"), p.hue); lightUp(p); send(main, meshes.ring, m); lightUp({}); gl.uniform1f(u("hue0"), 0); }
      }
      gl.uniform1f(u("dim"), 0);
      plain();
      gl.enable(gl.BLEND);
      gl.depthMask(false);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      if (eye[1] > scene.floor) { mode(4, look.table ?? 1); gl.uniform1f(u("dim"), approach * 0.72); send(main, meshes.floor, STILL); gl.uniform1f(u("dim"), 0); }
      mode(3);
      gl.activeTexture(gl.TEXTURE1);
      for (const p of scene.pieces) if (p.label) { gl.uniform1f(u("dim"), p.key === chosen ? 0 : approach * 0.72); gl.bindTexture(gl.TEXTURE_2D, p.drawn.texture); send(main, p.drawn, place(p, apart)); }
      gl.uniform1f(u("dim"), 0);
      if (look.open) { mode(0, 0.24); gl.uniform4f(u("heat"), ...tint, 1); for (const spot of scene.free) send(main, meshes.frame, spot.base); plain(); }
      if (scaled.length) { // a glow around the ones with the highest figures
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.disable(gl.DEPTH_TEST);
        for (const { at, reach, level, colour } of scaled) { mode(5, 0.34 * level * (1 - approach)); gl.uniform3fv(u("dye"), colour); send(main, meshes.glow, basis(right.map((v) => v * reach * 1.7), up.map((v) => v * reach * 1.7), out, at)); }
        gl.enable(gl.DEPTH_TEST);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      } else if (look.lights && approach < 0.5) { mode(2); gl.blendFunc(gl.ONE, gl.ONE); for (const p of scene.pieces) if (p.mesh === "halo") { gl.uniform1f(u("hue0"), p.hue); gl.uniform1f(u("power"), powerOf(p)); lightUp(p); send(main, p.drawn, place(p, apart)); } lightUp({}); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.uniform1f(u("hue0"), 0); }
      if (open < 0.98 && !look.open) { mode(1, 0.035 * (1 - open)); for (const p of scene.pieces) if (clear(p)) send(main, p.drawn, place(p, apart)); }
      if (look.air && open < 0.5) {
        air ??= prepareAir();
        airy.use();
        gl.uniformMatrix4fv(airy.at("view"), false, view);
        gl.uniform1fv(airy.at("gone[0]"), look.air.gone);
        gl.uniform1f(airy.at("aspect"), aspect);
        gl.uniform1f(airy.at("alpha"), look.air.alpha * (1 - 2 * open) * (1 - 0.7 * approach)); // near a part it would cover it
        gl.uniform2fv(airy.at("heats"), look.air.heats);
        gl.uniform3fv(airy.at("tones[0]"), look.air.tones);
        gl.bindVertexArray(air.vao);
        gl.drawArrays(gl.TRIANGLES, 0, air.count);
      }
      gl.depthMask(true);
    }
    /** Where a point shows, in fractions of the canvas. */
    function project(p) {
      const [x, y, w] = [0, 1, 3].map((i) => view[i] * p[0] + view[4 + i] * p[1] + view[8 + i] * p[2] + view[12 + i]);
      return [x / w * 0.5 + 0.5, 0.5 - y / w * 0.5];
    }
    /** The way from the camera to a spot of the canvas, also in fractions. */
    function ray(x, y) {
      // The point at two depths, by solving the matrix of the last drawing.
      const [nx, ny] = [x * 2 - 1, 1 - y * 2], rows = [0, 1].map((i) => [0, 1, 2, 3].map((k) => view[k * 4 + i] - [nx, ny][i] * view[k * 4 + 3]));
      const way = unit(cross(rows[0].slice(0, 3), rows[1].slice(0, 3))), ahead = dot(way, sub(aim, eye)) < 0 ? -1 : 1;
      return way.map((v) => v * ahead);
    }
    /** The first piece on the way from a point, or null: maybe one of the case, which has no name. */
    function hit(from, way, apart, pieces = scene.pieces) {
      let best = null, near = Infinity;
      for (const p of pieces) {
        if (clear(p) || p.label || (p.fades && apart > 0.05)) continue;
        const shift = apart ? p.away.map((v) => v * eased(apart)) : [0, 0, 0], o = sub(from, shift);
        const all = p.bounds ?? p.solid?.boxes ?? [];
        if (all.length > 1 && cut(extent(p)[0], o, way) == null) continue;
        for (const b of all) { const d = cut(b, o, way); if (d != null && d < near) [best, near] = [p, d]; }
      }
      return best;
    }
    canvas.addEventListener("webglcontextlost", (e) => e.preventDefault()); // the driver restarted
    canvas.addEventListener("webglcontextrestored", () => { prepare(); api.onback?.(); });
    const api = { build, write, draw, project, ray, hit, extent, eye: () => eye, onback: null };
    return api;
  }
  /** How far along the way a box begins, or null if it is not there. */
  function cut(b, from, way) {
    let near = 0.5, far = Infinity;
    for (let k = 0; k < 3; k++) {
      if (Math.abs(way[k]) < 1e-6) { if (from[k] <= b[k] || from[k] >= b[k + 3]) return null; continue; }
      const [p, q] = [(b[k] - from[k]) / way[k], (b[k + 3] - from[k]) / way[k]];
      near = Math.max(near, Math.min(p, q));
      far = Math.min(far, Math.max(p, q));
    }
    return near < far ? near : null;
  }

  return { layout, airflow, start, placeIn, radiatorIn, usualFlow: (place) => AIR[place], linear, eased, radiators: radiatorsOf, spots: (box, place) => CASES[box].walls[place].at.length };
})();
