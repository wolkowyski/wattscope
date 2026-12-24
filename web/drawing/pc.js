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
  const add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k),
    sub = (a, b) => a.map((v, i) => v - b[i]);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (a) => {
    const l = Math.hypot(...a) || 1;
    return a.map((v) => v / l);
  };
  // Matrices by columns, as WebGL wants them.
  const mul = (a, b) => {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++)
      for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
    return o;
  };
  const basis = (x, y, z, o = [0, 0, 0]) => new Float32Array([...x, 0, ...y, 0, ...z, 0, ...o, 1]);
  const STILL = basis([1, 0, 0], [0, 1, 0], [0, 0, 1]);
  const spun = (t) => {
    const [s, c] = [Math.sin(t), Math.cos(t)];
    return basis([c, s, 0], [-s, c, 0], [0, 0, 1]);
  };
  const through = (m, p) => [0, 1, 2].map((i) => m[i] * p[0] + m[4 + i] * p[1] + m[8 + i] * p[2] + m[12 + i]);
  const linear = (hex) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);
  /** The colour of a light by its place on the wheel, the same as in the shader. */
  const rainbow = (h) => [0, 2 / 3, 1 / 3].map((shift) => (0.5 + 0.5 * Math.cos((h + shift) * 2 * Math.PI)) ** 1.6);
  const eased = (k) => (k < 0.5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2);
  const times = (n, make) => Array.from({ length: n }, (_, i) => make(i));

  /* ---------- solids ---------- */
  /** Triangles of a part, and the boxes they take up: `[x, y, z, x2, y2, z2]`. */
  class Solid {
    constructor(...from) {
      this.v = [];
      this.boxes = [];
      this.o = from.length ? from : [0, 0, 0];
      this.look("#3a3f43");
    }
    /** `gloss`: 0 matt, 1 polished metal. `led`: hue of a light, or null, and then `gloss` is how strong it shines. */
    look(color, gloss = 0.35, led = null) {
      this.c = linear(color);
      this.g = gloss;
      this.e = led == null ? 0 : 1 + led;
      return this;
    }
    /** From here to the next `look` it is full of little holes, `pitch` millimetres from one to the next. */
    holes(pitch) {
      this.e = -pitch;
      return this;
    }
    p(p, n, e = this.e) {
      this.v.push(
        p[0] + this.o[0],
        p[1] + this.o[1],
        p[2] + this.o[2],
        n[0],
        n[1],
        n[2],
        this.c[0],
        this.c[1],
        this.c[2],
        this.g,
        e,
      );
    }
    quad(a, b, c, d, n, m = n) {
      this.p(a, n);
      this.p(b, n);
      this.p(c, m);
      this.p(a, n);
      this.p(c, m);
      this.p(d, m);
      return this;
    }
    fills(from, to) {
      this.boxes.push([...add(from, this.o), ...add(to, this.o)]);
    }
    /** What plugs into another part goes into it on purpose. */
    plug(...box) {
      this.box(...box);
      this.boxes.pop();
      return this;
    }
    /** A box with its edges cut by `r`. */
    box(x, y, z, w, h, d, r = 1) {
      r = Math.min(r, w / 2, h / 2, d / 2);
      const o = [x, y, z],
        s = [w, h, d],
        cut = r > 0.05;
      this.fills(o, add(o, s));
      const at = (k, axis) => k.map((side, i) => o[i] + (side ? s[i] : 0) + (i === axis ? 0 : side ? -r : r));
      for (let a = 0; a < 3; a++)
        for (const side of [0, 1]) {
          const [b, c] = [(a + 1) % 3, (a + 2) % 3],
            corner = (i, j) => {
              const q = [0, 0, 0];
              q[a] = side;
              q[b] = i;
              q[c] = j;
              return at(q, a);
            },
            n = [0, 0, 0];
          n[a] = side ? 1 : -1;
          this.quad(corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1), n);
          if (cut)
            for (const other of [0, 1]) {
              const edge = (j, axis) => {
                  const u = [0, 0, 0];
                  u[a] = side;
                  u[b] = other;
                  u[c] = j;
                  return at(u, axis);
                },
                m = [0, 0, 0];
              m[b] = other ? 1 : -1;
              this.quad(edge(0, a), edge(1, a), edge(1, b), edge(0, b), n, m); // from one face to the other, as if it were round
            }
        }
      if (cut)
        for (let i = 0; i < 8; i++) {
          const k = [i & 1, (i >> 1) & 1, (i >> 2) & 1];
          for (const a of [0, 1, 2])
            this.p(
              at(k, a),
              k.map((v, j) => (j === a ? v * 2 - 1 : 0)),
            );
        }
      return this;
    }
    /** A bar of light whose colour changes by `spread` of the wheel along an axis. */
    bar(x, y, z, w, h, d, axis, spread) {
      const { v } = this,
        first = v.length;
      this.box(x, y, z, w, h, d, 0);
      for (let k = first; k < v.length; k += 11)
        v[k + 10] += ((v[k + axis] - this.o[axis] - [x, y, z][axis]) / [w, h, d][axis]) * spread;
      return this;
    }
    /** A disc with thickness along an axis; `inner` makes it a ring. `hue` spreads the light around it. */
    round(c, axis, r, len, inner = 0, sides = 40, hue = 0) {
      const [i, j] = [(axis + 1) % 3, (axis + 2) % 3],
        at = (t, q, h) => {
          const p = [...c];
          p[axis] += h;
          p[i] += Math.cos(t) * q;
          p[j] += Math.sin(t) * q;
          return p;
        };
      const out = (t, k) => {
          const n = [0, 0, 0];
          n[i] = Math.cos(t) * k;
          n[j] = Math.sin(t) * k;
          return n;
        },
        up = [0, 0, 0],
        down = [0, 0, 0],
        led = this.e;
      up[axis] = 1;
      down[axis] = -1;
      const from = c.map((v, k) => (k === axis ? v : v - r)),
        to = c.map((v, k) => (k === axis ? v + len : v + r));
      this.fills(from, to);
      for (let k = 0; k < sides; k++) {
        const [a, b] = [k, k + 1].map((v) => (v / sides) * Math.PI * 2);
        if (led && hue) this.e = led + (Math.sin(a) * 0.5 + 0.5) * hue;
        const wall = (q, s) => {
          const [na, nb] = [out(a, s), out(b, s)];
          this.p(at(a, q, 0), na);
          this.p(at(b, q, 0), nb);
          this.p(at(b, q, len), nb);
          this.p(at(a, q, 0), na);
          this.p(at(b, q, len), nb);
          this.p(at(a, q, len), na);
        };
        wall(r, 1);
        if (inner) wall(inner, -1);
        this.quad(at(a, inner, len), at(b, inner, len), at(b, r, len), at(a, r, len), up);
        this.quad(at(a, inner, 0), at(b, inner, 0), at(b, r, 0), at(a, r, 0), down);
      }
      this.e = led;
      return this;
    }
    /** A flat shape with thickness. `shape`: its corners along the other two axes, all of them in sight of its middle. */
    prism(shape, axis, from, len, r = 1) {
      const [i, j] = [(axis + 1) % 3, (axis + 2) % 3],
        n = shape.length,
        mid = [0, 1].map((k) => shape.reduce((sum, p) => sum + p[k], 0) / n),
        at = ([p, q], h) => {
          const o = [0, 0, 0];
          o[axis] = h;
          o[i] = p;
          o[j] = q;
          return o;
        };
      const turn =
        Math.sign(
          shape.reduce((sum, [x, y], k) => {
            const [X, Y] = shape[(k + 1) % n];
            return sum + x * Y - X * y;
          }, 0),
        ) || 1;
      const outs = shape.map(([x, y], k) => {
        const [X, Y] = shape[(k + 1) % n],
          l = Math.hypot(X - x, Y - y);
        return [((Y - y) / l) * turn, ((x - X) / l) * turn];
      });
      const inner = shape.map(([x, y], k) => {
        const [a, b] = [outs[(k + n - 1) % n], outs[k]],
          s = r / (1 + a[0] * b[0] + a[1] * b[1]);
        return [x - (a[0] + b[0]) * s, y - (a[1] + b[1]) * s];
      });
      for (let k = 0; k < n; k++) {
        const m = (k + 1) % n,
          side = at(outs[k], 0);
        this.quad(
          at(shape[k], from + r),
          at(shape[m], from + r),
          at(shape[m], from + len - r),
          at(shape[k], from + len - r),
          side,
        );
        for (const [face, edge, way] of [
          [from, from + r, -1],
          [from + len, from + len - r, 1],
        ]) {
          const up = at([0, 0], way);
          this.quad(at(shape[k], edge), at(shape[m], edge), at(inner[m], face), at(inner[k], face), side, up);
          this.p(at(mid, face), up);
          this.p(at(inner[k], face), up);
          this.p(at(inner[m], face), up);
        }
      }
      const low = [0, 1].map((k) => Math.min(...shape.map((p) => p[k]))),
        high = [0, 1].map((k) => Math.max(...shape.map((p) => p[k])));
      this.fills(at(low, from), at(high, from + len));
      return this;
    }
    /** A rectangle of plate with a round opening of radius `r`, whose wall goes `deep` behind it. `half`: half of its size along the other two axes; `way`: where it looks. */
    opening(c, axis, r, half, deep, way = 1) {
      const [i, j] = [(axis + 1) % 3, (axis + 2) % 3],
        at = (p, q, h) => {
          const o = [...c];
          o[i] += p;
          o[j] += q;
          o[axis] += h * way;
          return o;
        },
        up = [0, 0, 0],
        corner = Math.atan2(half[1], half[0]);
      up[axis] = way;
      const angles = [
        ...times(56, (k) => (k / 28) * Math.PI),
        corner,
        Math.PI - corner,
        Math.PI + corner,
        2 * Math.PI - corner,
      ].sort((a, b) => a - b);
      angles.forEach((a, k) => {
        const b = angles[k + 1] ?? angles[0] + 2 * Math.PI,
          edge = (t) => {
            const s = Math.min(
              half[0] / Math.max(Math.abs(Math.cos(t)), 1e-6),
              half[1] / Math.max(Math.abs(Math.sin(t)), 1e-6),
            );
            return at(Math.cos(t) * s, Math.sin(t) * s, 0);
          };
        const round = (t, q, h) => at(Math.cos(t) * q, Math.sin(t) * q, h),
          wall = (t) => {
            const o = [0, 0, 0];
            o[i] = -Math.cos(t);
            o[j] = -Math.sin(t);
            return o;
          },
          m = wall((a + b) / 2);
        this.quad(round(a, r + 1.4, 0), round(b, r + 1.4, 0), edge(b), edge(a), up);
        this.quad(round(a, r + 1.4, 0), round(b, r + 1.4, 0), round(b, r, -1.4), round(a, r, -1.4), up, m);
        this.quad(round(a, r, -1.4), round(b, r, -1.4), round(b, r, -deep), round(a, r, -deep), m);
      });
      const low = at(-half[0], -half[1], 0),
        high = at(half[0], half[1], -1);
      this.fills(
        low.map((v, k) => Math.min(v, high[k])),
        low.map((v, k) => Math.max(v, high[k])),
      );
      return this;
    }
    /** Lays it on its side, from where it was, `[y, z]`, to where it goes: what looked down looks to the front. */
    stand([y, z], [toY, toZ]) {
      const { v } = this,
        turned = (a, b) => [toY + b - z, toZ + y - a];
      for (let k = 0; k < v.length; k += 11) {
        [v[k + 1], v[k + 2]] = turned(v[k + 1], v[k + 2]);
        [v[k + 4], v[k + 5]] = [v[k + 5], -v[k + 4]];
      }
      this.boxes = this.boxes.map(([x, a, b, X, A, B]) => {
        const [low, near] = turned(A, b),
          [high, far] = turned(a, B);
        return [x, low, near, X, high, far];
      });
      return this;
    }
    /** A cable or a hose along a Bézier curve. */
    hose(a, b, c, d, r, sides = 10, steps = 22) {
      const at = (t) =>
        a.map((_, i) => (1 - t) ** 3 * a[i] + 3 * t * (1 - t) ** 2 * b[i] + 3 * t * t * (1 - t) * c[i] + t ** 3 * d[i]);
      let last = null,
        before = null,
        side = [0, 0, 1];
      for (let s = 0; s <= steps; s++) {
        const p = at(s / steps),
          dir = unit(sub(at(Math.min(s / steps + 0.01, 1)), at(Math.max(s / steps - 0.01, 0))));
        const flat = cross(dir, side),
          u = unit(Math.hypot(...flat) < 0.05 ? cross(dir, [1, 0, 0]) : flat),
          v = cross(dir, u);
        side = unit(cross(u, dir));
        const ring = times(sides + 1, (k) => {
          const t = (k / sides) * Math.PI * 2,
            n = add(
              u.map((q) => q * Math.cos(t)),
              v,
              Math.sin(t),
            );
          return [add(p, n, r), n];
        });
        if (last) {
          for (let k = 0; k < sides; k++) {
            const [A, B, C, D] = [last[k], last[k + 1], ring[k + 1], ring[k]];
            for (const q of [A, B, C, A, C, D]) this.p(...q);
          }
          this.fills(
            p.map((q, i) => Math.min(q, before[i]) - r * 0.8),
            p.map((q, i) => Math.max(q, before[i]) + r * 0.8),
          );
        }
        [last, before] = [ring, p];
      }
      return this;
    }
  }

  /* ---------- cases ---------- */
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
    const lifted = [0, 14, 95];
    put("cpu", new Solid().look("#b9bdbe", 0.9).box(cx - 22, cy - 22, 13, 44, 44, 4, 1.6), lifted, {
      die: true,
      opens: [-60, 0, 6],
      tags: [["lid", cx - 12, cy + 15, 17.4]],
    });
    tiles(pc.cores, 38, 38).forEach(([x, y, w, h], i) =>
      put("cpu", new Solid().look("#8c9092", 0.6).box(cx - 19 + x, cy + 19 - y - h, 17, w, h, 0.8, 0.2), lifted, {
        core: i,
        lid: true,
      }),
    );
    // Under its lid: a little board, the silicon and, on it, its cores.
    const chip = new Solid()
      .look("#1b3a30", 0.45)
      .box(cx - 22, cy - 22, 11.4, 44, 44, 1.5, 0.3)
      .look("#8f9497", 0.7);
    for (let k = 0; k < 9; k++)
      for (const side of [-1, 1]) chip.box(cx - 17 + k * 4, cy + side * 16.4 - 1, 12.9, 2, 2, 0.8, 0.1);
    chip.look("#39404a", 0.95).box(cx - 14, cy - 11.5, 12.9, 28, 23, 1, 0.15);
    put("cpu", chip, lifted, {
      inner: true,
      bounds: [],
      tags: [
        ["board", cx + 19, cy - 19, 13],
        ["silicon", cx + 13, cy - 11, 14],
      ],
    });
    tiles(pc.cores, 25, 20).forEach(([x, y, w, h], i) =>
      put(
        "cpu",
        new Solid().look("#6d757c", 0.7).box(cx - 12.5 + x + 0.4, cy + 10 - y - h, 13.9, w, h, 0.4, 0.1),
        lifted,
        {
          inner: true,
          bounds: [],
          tile: i,
          ...(i ? {} : { tags: [["core", cx - 12.5 + x + w / 2, cy + 10 - y - h / 2, 14.4]] }),
        },
      ),
    );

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
        const plate = own().look("#4a5154", 0.8).box(x, 0, 5, 1.6, 133, 30.5, 0.5);
        for (let k = 0; k < 5; k++) plate.box(x - 0.2, 9 + k * 24, 8, 2, 19, 21, 0.7);
        add(plate, {
          face: [1, 0, 0],
          opens: side > 0 ? [26, 0, 80] : [-20, 0, -44],
          ...(side > 0 ? { tags: [["plate", o[0] + 7.4, o[1] + 112, o[2] + 26]] } : {}),
        });
      }
      add(own().look("#b8964a", 0.8).plug(1.5, 4, -3, 4, 125, 4, 0.2), {
        bounds: [],
        tags: [["pins", o[0] + 3.5, o[1] + 20, o[2] - 3]],
      });
      add(
        own()
          .look(INK, 0.17, i * 0.08)
          .bar(1.4, 1.5, 32, 4.4, 130, 6.2, 1, 0.5),
        { opens: [0, 0, 12] },
      );
      // Between its plates: the board, its chips on both sides and, in a DDR5 one, the regulator that also measures.
      const make = () => {
        const inside = own().look("#17302a", 0.45).box(2.9, 0, 0, 1.3, 133, 31, 0.2).look("#0b0d0f", 0.5);
        for (let k = 0; k < 8; k++)
          for (const x of [1.8, 4.2]) inside.box(x, 6 + k * 14.4 + (k > 3 ? 8 : 0), 9, 1.1, 10.6, 14, 0.3);
        if (pc.ddr5)
          inside
            .look("#4e5558", 0.8)
            .box(4.2, 62.5, 10, 1.3, 7, 7, 0.3)
            .look("#8f9497", 0.7)
            .box(4.2, 61, 20, 1.4, 4, 4, 0.3)
            .box(4.2, 67, 20, 1.4, 4, 4, 0.3);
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

    const supply = new Solid().look("#1f2326", 0.45),
      p = dual ? [5, 40, -100, 160, 150, 86] : mini ? [218, 190, 24, 126, 64, 104] : [8, 12, 24, 165, 84, 150],
      face = dual || mini;
    supply.box(...p, 2.5).look("#4e5558", 0.7);
    for (const r of mini ? [10, 20, 30] : [12, 24, 36, 48, 60])
      face
        ? supply.round([p[0] + p[3] / 2, p[1] + p[4] / 2, dual ? p[2] - 0.8 : p[2] + p[5]], 2, r + 1, 0.8, r - 1)
        : supply.round([p[0] + 82, p[1] + 84, p[2] + 75], 1, r + 1, 0.8, r - 1);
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

  /** Which way the air goes through each wall, until the user says something else. */
  const AIR = { front: "in", side: "in", bottom: "in", top: "out", rear: "out" };
  const SEEDS = 15,
    PACE = 9,
    LONGEST = 150; // lines from each fan, millimetres of a step and the most steps
  /**
   * The way of the air, as lines of points `[x, y, z, near the processor, near the card]`: how long
   * they have gone beside what gets hot. It is a drawing and not a simulation: each fan blows or
   * sucks in its own direction, the closer the stronger, and the big parts are gone around.
   */
  function airflow({ pieces, vents, grilles, box }) {
    const solids = pieces.filter((p) => p.solid && p.key && p.key !== "fans" && !p.fades && !p.die && p.core == null);
    const around = (p, margin) => {
      const all = p.solid.boxes,
        low = [0, 1, 2].map((k) => Math.min(...all.map((b) => b[k])) - margin),
        high = [3, 4, 5].map((k) => Math.max(...all.map((b) => b[k])) + margin);
      if (p.key === "board") high[2] = 24;
      return [...low, ...high];
    };
    const walls = solids.filter((p) => p.key !== "cpu" || p.pin).map((p) => around(p, 5)),
      hot = ["cpu", "gpu"].map((sign) => solids.filter((p) => p.key.startsWith(sign)).map((p) => around(p, 0)));
    const ins = vents.filter((v) => v.kind === "in"),
      outs = vents.filter((v) => v.kind === "out"),
      lines = [];
    // What the fans do not balance goes through the grilles.
    const spare = ins.length - outs.length,
      leak = {
        way: spare > 0 ? [-1, 0, 0] : box[1][0] === grilles.front[0] ? [-1, 0, 0] : [0, 1, 0],
        at: spare > 0 ? grilles.rear : grilles.front,
        i: -1,
      };
    if (spare > 0 || !outs.length) outs.push({ ...leak, kind: "out", weight: Math.max(spare, 1) });
    if (spare < 0 || !ins.length) ins.push({ ...leak, kind: "in", weight: Math.max(-spare, 1), deep: 0 });
    const blow = (p) => {
      const v = [0, 0, 0],
        push = (way, k) => {
          for (const a of [0, 1, 2]) v[a] += way[a] * k;
        };
      for (const vent of [...ins, ...vents.filter((one) => one.kind === "push")]) {
        const r = sub(p, vent.at),
          ahead = dot(r, vent.way),
          off = dot(r, r) - ahead * ahead,
          wide = 46 + Math.max(ahead, 0) * 0.3;
        if (ahead > -30) push(vent.way, (Math.exp(-off / (2 * wide * wide)) * 1.5) / (1 + ahead / 130));
        // The blades also make it turn, less and less.
        if (ahead > 0 && off < 90 * 90) push(cross(vent.way, r), (Math.exp(-ahead / 160) * 0.55) / 60);
      }
      for (const vent of outs) {
        const r = sub(vent.at, p),
          far = Math.hypot(...r);
        push(r, ((vent.weight ?? 1) * 46) / (far * (far + 60)) / outs.length ** 0.5);
      }
      return unit(v);
    };
    const beside = (p, boxes) =>
      boxes.reduce((most, b) => {
        const d = Math.hypot(...[0, 1, 2].map((k) => Math.max(b[k] - p[k], 0, p[k] - b[k + 3])));
        return Math.max(most, 1 - d / 70);
      }, 0);
    /** Without the corners that come from going around the parts. The ends stay. */
    const smooth = (line) => {
      for (let round = 0; round < 4; round++)
        line = line.map((q, k) =>
          k && k < line.length - 1 ? q.map((v, a) => (a > 2 ? v : (line[k - 1][a] + 2 * v + line[k + 1][a]) / 4)) : q,
        );
      return line;
    };
    /** Out of the parts, by their nearest face, and inside the case. */
    const free = (p) => {
      for (const b of walls) {
        if (![0, 1, 2].every((k) => p[k] > b[k] && p[k] < b[k + 3])) continue;
        let face = 0,
          least = Infinity;
        for (let k = 0; k < 6; k++) {
          const d = Math.abs(p[k % 3] - b[k]);
          if (d < least && (k !== 2 || b[2] > 30)) [face, least] = [k, d];
        }
        p[face % 3] = b[face];
      }
      return p.map((v, k) => Math.min(Math.max(v, (k === 2 ? 0 : box[0][k]) + 8), box[1][k] - 8));
    };
    ins.forEach((vent, n) =>
      times(vent.weight ? SEEDS * 2 : SEEDS, (s) => {
        const [i, j] = [0, 1, 2].filter((k) => !vent.way[k]),
          t = s * 2.4 + n,
          r = (vent.weight ? 95 : 50) * Math.sqrt((s + 0.7) / (vent.weight ? SEEDS * 2 : SEEDS));
        let p = [...vent.at];
        p[i] += Math.cos(t) * r;
        p[j] += Math.sin(t) * r;
        const near = [0, 0],
          line = [],
          keep = () => {
            hot.forEach((boxes, k) => {
              near[k] += (beside(p, boxes) * PACE) / 200;
            });
            line.push([...p, ...near]);
          };
        p = add(p, vent.way, -70);
        for (let gone = 0; gone < 70 + (vent.deep ?? 0); gone += PACE) {
          p = add(p, vent.way, PACE);
          keep();
        } // straight through the fan
        let way = vent.way;
        for (let k = 0; k < LONGEST; k++) {
          const last = p;
          way = unit(add(way, blow(p), 0.45)); // the air does not turn at once
          p = free(add(p, way, PACE));
          if (Math.hypot(...sub(p, last)) < 1) break; // a corner without a way out
          way = unit(sub(p, last));
          keep();
          const exit = outs.find((one) => {
            const r = sub(p, one.at),
              ahead = -dot(r, one.way);
            return ahead < 30 && Math.hypot(...r) < (one.weight ? 90 : 62);
          });
          if (!exit) continue;
          const end = add(
            exit.at,
            sub(p, exit.at).map((v, a) => (exit.way[a] ? 0 : v * 0.9)),
          ); // each one keeps its own way through the blades
          for (let gone = 0; gone < 130; gone += PACE) {
            way = unit(add(way, exit.way, 0.6));
            p = gone < 36 ? add(p, unit(add(sub(end, p), exit.way, 30)), PACE) : add(p, way, PACE);
            keep();
          }
          break;
        }
        lines.push({ i: vent.i, points: smooth(line) });
      }),
    );
    return lines;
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

  function boardOf(bw, bh, top, small) {
    const m = new Solid(14, top, 8),
      b = (x, down, z, w, h, d, r) => m.box(x, -down - h, z, w, h, d, r); // `down` from its top edge
    m.look("#15191b", 0.55);
    b(0, 0, 0, bw, bh, 2, 0.4);
    // Copper lines that show under the varnish, and the little parts all over it.
    m.look("#2a3235", 0.7);
    for (let k = 0; k < 9; k++) {
      b(138, 56 + k * 7, 1.9, small ? 9 : 19, 0.9, 0.3, 0);
      b(76 + k * 6, 124, 1.9, 0.9, small ? 40 : 58, 0.3, 0);
    }
    if (!small)
      for (let k = 0; k < 7; k++) {
        b(150 + k * 4, 172, 1.9, 0.9, 46 + k * 6, 0.3, 0);
        b(30 + k * 3, 196 + k * 4.4, 1.9, 118 - k * 3, 0.9, 0.3, 0);
      }
    for (let k = 0; k < (small ? 26 : 74); k++) {
      // where nothing else goes, always in the same places
      const some = (n) => Math.abs(Math.sin(k * n + 1) * 437.5) % 1,
        x = 60 + some(12.9) * (bw - 76),
        down = 136 + some(78.2) * (bh - 146);
      m.look(["#0b0d0f", "#6f5a3c", "#8f9497"][k % 3], 0.5);
      b(x, down, 1.9, k % 4 ? 1.7 : 3.6, k % 4 ? 3 : 3.6, 1.1, 0.2);
    }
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
    m.look("#3c4245", 0.5);
    for (let k = 0; k < 8; k++) b(56, 33 + k * 11, 2, 7.6, 8, 6, 0.8);
    for (let k = 0; k < (small ? 5 : 6); k++) b(72 + k * 11.4, 32, 2, 8, 7.6, 6, 0.8);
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
    // In the pieces that come apart when it is opened. Its fins and the board they cool, between the plate at the back and the cover of the fans.
    const board = own(),
      fins = own(),
      plate = own(),
      cover = own();
    let g = fins;
    g.look("#0b0d0f", 0.3).box(4, 14 - T, 10, long - 8, T - 20, 108, 0);
    g.look("#727a7d", 0.8);
    for (let k = 0; k * 3.4 < long - 14; k++) g.box(7 + k * 3.4, 12 - T, 8, 1.1, T - 20, 112 + (k % 2) * 3, 0);
    g.look("#b98a62", 0.95);
    for (const z of [26, 44, 84, 102]) g.round([long - 7, 10 - T / 2 + (z % 4 ? 5 : -5), z], 0, 3, 6, 0, 16);
    board.look("#11181a", 0.5).box(2, -7.6, 6, long - 4, 1.8, 118, 0.3);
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
    g.look("#b8964a", 0.8).plug(24, -3.5, -4, 90, 1.6, 6, 0.2);
    // The plate that shows at the back of the PC, with its connectors.
    g.look("#a4a8aa", 0.85).box(-15, -T - 2, -8, 2, T + 3, 134, 0.5);
    g.look("#0c0e10", 0.4);
    for (let k = 0; k < 4; k++) g.box(-16, -22, 14 + k * 26, 1, 9, 18, 0.3);
    const plug = n === 1 ? long - 40 : long * 0.62;
    g.look("#0d0f11", 0.4).box(plug, -4, 112, 34, 8, 14, 1);
    // Under the board, what the fins cool: the chip, its memory around it and the coils that feed them.
    const middle = long * 0.44,
      stood = (solid) => (up ? solid.stand([y, 12], [up.y, up.z]) : solid),
      make = () => {
        const chips = own(),
          under = (color, gloss, x, z, w, d, h, r = 0.3) => chips.look(color, gloss).box(x, -7.6 - h, z, w, h, d, r);
        under("#1b3a30", 0.45, middle - 24, 41, 48, 48, 1.6);
        under("#39404a", 0.95, middle - 14, 51, 28, 28, 2.5, 0.15);
        for (const z of [38, 57.5, 77])
          for (const x of [middle - 42, middle + 28]) under("#0b0d0f", 0.5, x, z, 13, 15, 1.3);
        for (const x of [middle - 20, middle + 7]) for (const z of [22, 94]) under("#0b0d0f", 0.5, x, z, 14, 13, 1.3);
        for (let k = 0; k < 7; k++)
          for (const x of [middle - 58, middle + 47]) {
            under("#4a5154", 0.6, x, 14 + k * 14, 9, 9, 5, 0.8);
            under("#14181a", 0.4, x + (x < middle ? -8 : 11), 15.5 + k * 14, 6, 6, 1.2);
          }
        for (let k = 0; k < 9; k++)
          chips.look("#8f9497", 0.8).round([middle + 72, -12.4, 18 + k * 11], 1, 3.4, 4.8, 0, 14);
        return stood(chips);
      };
    [board, fins, plate, cover].forEach(stood);
    /** What looks down looks to the front if it stands: the same for a way and for a place. */
    const way = ([a, b, c]) => (up ? [a, c, -b] : [a, b, c]),
      spot = (name, a, b, c) => (up ? [name, 26 + a, up.y + c, up.z - b] : [name, 26 + a, y + b, 12 + c]),
      slides = way([0, -14, 156]);
    if (up) put(key, new Solid().look("#4a5053", 0.7).box(13, up.y, up.z + 4, long * 0.7, 3.4, T - 8, 1), away, { i }); // the support it rests on
    put(key, cover, away, {
      i,
      opens: slides,
      face: way([0, -1, 0]),
      pin: up ? [26 + long * 0.93, up.y + 116, up.z + T + 0.6] : [26 + long * 0.93, y - T * 0.46, 140.6],
      tags: [spot("fans", fans.at(-1), -T, 65)],
    });
    put(key, fins, away, { i, opens: slides, tags: [spot("fins", long * 0.06, -T * 0.6, 100)] });
    put(key, plate, away, { i, opens: way([0, 34, 0]) });
    put(key, board, away, { i, tags: [spot("link", 60, -4, -3)] });
    put(key, null, away, {
      i,
      make,
      inner: true,
      bounds: [],
      tags: [spot("chip", middle, -10.2, 65), spot("vram", middle - 36, -9, 45), spot("coils", middle + 51, -12.6, 32)],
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
        s.look("#12201d", 0.5).box(0, 0, 0, 80, 22, 1.2, 0.2).look("#0b0d0f", 0.5);
        for (const [at, w] of [
          [8, 13],
          [25, 19],
          [50, 19],
        ])
          s.box(at, 3, 1.2, w, 16, 1.6, 0.4);
        s.look("#b8964a", 0.8)
          .box(-3, 1.5, 0, 3, 19, 1.2, 0.1)
          .look("#a4a8aa", 0.85)
          .round([77, 11, 1.2], 2, 2.6, 1.2, 0, 16);
        const paper = new Solid(...s.o)
            .look("#2c3235", 0.6)
            .box(24, 3.4, 2.8, 47, 15.2, 0.4, 0.1)
            .look("#c9cccb", 0.3)
            .box(27, 13.6, 3.2, 24, 2, 0.2, 0)
            .box(27, 10.4, 3.2, 38, 0.9, 0.2, 0)
            .box(27, 7.6, 3.2, 31, 0.9, 0.2, 0),
          away = [0, -8 - i * 6, 62],
          name = (what, a, b) => [what, s.o[0] + a, s.o[1] + b, s.o[2] + 3];
        put("disks", s, away, {
          i,
          face: [0, 0, 1],
          pin: [14 + x + 72, top - down - 8, 14],
          tags: [name("brain", 14, 11), name("flash", 34, 6), name("flash", 60, 6), name("contacts", -1.5, 11)],
        });
        put("disks", paper, away, { i, opens: [0, 27, 4] });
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
        .box(0, 0, 0, W, 1.6, D, 0.6)
        .box(0, 1.6, 0, 1.6, 24, D, 0.4)
        .box(W - 1.6, 1.6, 0, 1.6, 52, D, 0.4)
        .look("#1b3a30", 0.4)
        .box(6, 5, 6, W - 14, 1.8, D - 12, 0.3);
      // From the outlet to the PC: the filter, the big capacitor, the transformer between two heatsinks, and what smooths the 12 V.
      s.look("#c7a13a", 0.5)
        .box(12, 6.8, 14, 14, 20, 22, 1.4)
        .look("#b98a62", 0.9)
        .round([24, 7, 62], 1, 12, 9, 5.5, 32)
        .round([24, 17, 62], 1, 12, 5, 5.5, 32);
      s.look("#20242c", 0.6)
        .round([50, 7, 112], 1, 17, 46, 0, 40)
        .look("#c9cccb", 0.6)
        .round([50, 53, 112], 1, 15.6, 0.8, 0, 40);
      for (const x of [46, 104]) {
        s.look("#9ea3a5", 0.8).box(x, 6.8, 16, 3, 50, 74, 0.4);
        for (let k = 0; k < 6; k++) s.box(x + 3, 14 + k * 7, 16, 8, 1.4, 74, 0.2);
      }
      s.look("#0b0d0f", 0.5);
      for (let k = 0; k < 3; k++) s.box(43, 14, 24 + k * 22, 3, 18, 12, 0.6).box(101, 14, 24 + k * 22, 3, 18, 12, 0.6);
      s.look("#d6b04a", 0.35).box(64, 7, 34, 30, 34, 36, 1.6).look("#2f3436", 0.4).box(60, 17, 46, 38, 14, 12, 1);
      for (let k = 0; k < 4; k++)
        for (const x of [126, 141])
          s.look("#1f2a44", 0.5)
            .round([x, 7, 24 + k * 17], 1, 6.4, 22, 0, 24)
            .look("#c9cccb", 0.6)
            .round([x, 29, 24 + k * 17], 1, 5.6, 0.5, 0, 24);
      s.look("#b98a62", 0.95)
        .round([92, 7, 116], 1, 16, 14, 7, 40)
        .look("#17302a", 0.4)
        .box(150, 7, 14, 1.6, 44, 122, 0.3)
        .look("#0c0e10", 0.4);
      for (let k = 0; k < 6; k++) s.box(151.6, 12 + (k % 2) * 18, 20 + (k >> 1) * 40, 7, 12, 30, 0.6);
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
  /** A flat square whose colour carries its own coordinates, for what the shader draws on it. */
  function sheet(corners, uv) {
    const s = new Solid();
    for (const i of [0, 1, 2, 0, 2, 3]) {
      s.c = [...uv[i], 0];
      s.p(corners[i], [0, 0, 1], 1);
    }
    return s;
  }
  const HALO = 76;
  const halo = () =>
    sheet(
      [
        [-HALO, -HALO, 14.5],
        [HALO, -HALO, 14.5],
        [HALO, HALO, 14.5],
        [-HALO, HALO, 14.5],
      ],
      [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ],
    );

  /* ---------- where the light gets ---------- */
  const CELL = 11,
    RIM = 2; // millimetres of a cell, and how many empty ones there are around
  /** The lamps in up to eight groups of neighbours, which light the rest well enough. */
  function beamsOf(lamps) {
    const each = Math.max(Math.ceil(lamps.length / 8), 1);
    return times(Math.ceil(lamps.length / each), (k) => {
      const own = lamps.slice(k * each, (k + 1) * each);
      return {
        own,
        at: [0, 1, 2].map((i) => own.reduce((sum, { at }) => sum + at[i], 0) / own.length),
        away: own[0].away,
      };
    });
  }
  /**
   * The PC as cells: how full each one is, and how much of each beam reaches it. It is what gives
   * the corners their shade and the lights their shadows, and it only changes with the PC: a picture
   * just looks it up.
   */
  function cellsOf({ pieces, core, box }, beams) {
    const [from, to] = core ?? box,
      low = from.map((v) => v - RIM * CELL),
      size = to.map((v, k) => 2 * Math.ceil((v - from[k]) / CELL / 2) + 2 * RIM),
      [w, h, d] = size,
      full = new Float32Array(w * h * d);
    const fill = (b, much) => {
      // A thin plate also stops the light: it counts five times what it takes up.
      const [X, Y, Z] = [0, 1, 2].map((k) => {
        const p = (b[k] - low[k]) / CELL,
          q = (b[k + 3] - low[k]) / CELL,
          all = [];
        for (let i = Math.max(Math.floor(p), 0); i < Math.min(q, size[k]); i++)
          all.push([i, Math.min((Math.min(q, i + 1) - Math.max(p, i)) * 5, 1)]);
        return all;
      });
      for (const [z, c] of Z)
        for (const [y, e] of Y) for (const [x, g] of X) full[x + w * (y + h * z)] += c * e * g * much;
    };
    for (const p of pieces)
      if (!p.glass && !p.fades && !p.die && p.core == null)
        for (const b of p.bounds ?? p.solid?.boxes ?? []) fill(b, p.mesh || p.sheer ? 0.3 : 1); // some light goes through a fan and through a plate with holes
    for (let i = 0; i < full.length; i++) full[i] = Math.min(full[i], 1);
    // The lamps are as wide as a fan, so their shadows are soft: with half of the cells each way it is enough.
    const seen = [0, 1].map(() => new Uint8Array(full.length / 2).fill(255));
    beams.forEach(({ at }, n) => {
      const [lx, ly, lz] = at.map((v, k) => (v - low[k]) / CELL),
        own = seen[n >> 2];
      for (let z = 1, i = n & 3; z < d; z += 2)
        for (let y = 1; y < h; y += 2)
          for (let x = 1; x < w; x += 2, i += 4) {
            const dx = lx - x,
              dy = ly - y,
              dz = lz - z,
              far = Math.sqrt(dx * dx + dy * dy + dz * dz);
            let left = 1;
            for (let s = 1.4; s < far - 1.4 && left > 0.02; s++)
              left *=
                1 -
                0.8 *
                  full[
                    Math.floor(x + (dx * s) / far) +
                      w * (Math.floor(y + (dy * s) / far) + h * Math.floor(z + (dz * s) / far))
                  ];
            own[i] = left * 255;
          }
    });
    return { low, size, full: Uint8Array.from(full, (v) => v * 255), seen };
  }

  /* ---------- WebGL ---------- */
  const VERTEX = `#version 300 es
layout(location=0) in vec3 p; layout(location=1) in vec3 n; layout(location=2) in vec4 c; layout(location=3) in float e;
uniform mat4 view, model, sun; out vec3 at, normal, own; out vec4 tone, shade; out float led;
void main() { vec4 w = model * vec4(p, 1); at = w.xyz; own = p; normal = mat3(model) * n; tone = c; led = e; shade = sun * w; gl_Position = view * w; }`;
  // What both ways of drawing it have in common.
  const SHARED = `#version 300 es
precision highp float; precision highp sampler2DShadow; precision highp sampler3D;
in vec3 at, normal, own; in vec4 tone, shade; in float led; out vec4 color;
const int GLASS = 1, HALO = 2, LABEL = 3, FLOOR = 4, GLOW = 5; const vec3 SUN = vec3(.3796, .6749, .6327);
uniform vec3 eye, dye; uniform float time, alpha, hue0, dim, level, power, there; uniform int mode, lights, lampCount;
uniform vec4 heat, pick; uniform sampler2DShadow map; uniform sampler2D text; uniform vec4 lamps[8]; uniform vec3 dyes[8]; uniform vec2 ground;
float shadow(vec3 n) { vec3 s = shade.xyz / shade.w * .5 + .5; s.z -= .0016 + .003 * (1. - max(dot(n, SUN), 0.)); float v = 0.; for (int i = 0; i < 9; i++) v += texture(map, s + vec3(vec2(i % 3 - 1, i / 3 - 1) / 1400., 0)); return v / 9.; }
/* How much of a plate with holes is there: 0 in a hole. Far away, the same grey all over. */
float plate() {
  if (led > -.5) return 1.;
  vec3 m = abs(normal); vec2 p = m.x > max(m.y, m.z) ? own.yz : m.y > m.z ? own.xz : own.xy, s = vec2(1, 1.7320508) * -led;
  vec2 a = mod(p, s) - s * .5, b = mod(p - s * .5, s) - s * .5; float w = length(fwidth(p)) * .6, r = -led * .39, d = min(length(a), length(b));
  return mix(smoothstep(r - w, r + w, d), .45, smoothstep(.25, .8, w / -led));
}
void label() { float t = texture(text, tone.xy).a * .92 * (1. - dim) * there; color = vec4(vec3(.9) * t, t); }
/* What goes away does it grain by grain, so that nothing has to be drawn from the back to the front. */
void crumble() { if (there < 1. && fract(sin(dot(floor(own / 2.6), vec3(12.9898, 78.233, 37.719))) * 43758.5453) >= there) discard; }
`;
  // Each part in the colour of its figure, as on a plan.
  const FIGURES = `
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
void main() {
  if (mode == LABEL) { label(); return; }
  if (mode == GLOW) { float r = length(tone.xy); color = vec4(dye * exp(-r * r * 4.5) * smoothstep(1., .6, r) * alpha, 0); return; }
  if (mode == FLOOR) {
    // The shadow of the PC, and its lights on the table.
    vec3 spill = vec3(0); for (int i = 0; i < lampCount; i++) spill += lampAt(i, vec3(0, 1, 0), 14000.);
    float fade = smoothstep(1., .35, length((at.xz - ground) / vec2(620., 480.))) * there;
    color = vec4((1. - exp(-spill * .55 * (1. - dim))) * fade * fade, (1. - shadow(vec3(0, 1, 0))) * .5 * fade); return;
  }
  if (mode != GLASS) crumble();
  vec3 v = normalize(eye - at), n = normalize(normal); if (dot(n, v) < 0.) n = -n;
  vec3 base = tone.rgb; float gloss = tone.a;
  vec3 l2 = normalize(vec3(-.7, .25, .5)), h = normalize(SUN + v);
  float metal = smoothstep(.5, .95, gloss), sharp = mix(12., 160., gloss), rim = pow(1. - max(dot(n, v), 0.), 4.);
  if (mode == GLASS) { float spark = pow(max(dot(n, h), 0.), 220.), a = alpha * .035 * (1. + rim * 14. + spark * 26.); color = vec4(vec3(.72, .75, .76) * min(a, 1.), min(a, 1.)); return; }
  float lit = shadow(n);
  vec3 sky = mix(vec3(.12, .12, .125), vec3(.54, .55, .57), n.y * .5 + .5), glint = mix(vec3(.05), base * 1.6 + .08, metal);
  vec3 c = base * (1. - metal * .55) * (sky + vec3(2.7, 2.6, 2.45) * max(dot(n, SUN), 0.) * lit + vec3(.64, .67, .72) * max(dot(n, l2), 0.));
  c += glint * (pow(max(dot(n, h), 0.), sharp) * lit * mix(.6, 3.2, gloss) + pow(max(dot(n, normalize(l2 + v)), 0.), sharp * .5) * .5) + rim * vec3(.12, .125, .13) * (.4 + gloss);
  if (led > .5) c = base * .5;
  c = mix(c, painted(c, n, v), heat.a);
  vec3 spill = vec3(0); for (int i = 0; i < lampCount; i++) spill += lampAt(i, n, 2400.);
  c += spill * (base + .06) * .8; // what the hot parts leave on the ones beside them
  c += pick.rgb * (pow(1. - max(dot(n, v), 0.), 1.6) * 1.1 + .1) * pick.a;
  c = 1. - exp(-c * 1.35 * (1. - dim));
  color = vec4(pow(c, vec3(1. / 2.2)), 1) * alpha * plate();
}`;
  // How a camera turns light into a picture: what is very bright loses its colour little by little.
  const DEVELOP = `
vec3 develop(vec3 x) { x *= .82; return pow(clamp(x * (2.51 * x + .03) / (x * (2.43 * x + .59) + .14), 0., 1.), vec3(1. / 2.2)); }
`;
  // As in a photo studio in the dark: the parts reflect its lamps, and the LEDs light the rest.
  const STUDIO = `
uniform sampler3D cells, beamsA, beamsB; uniform vec3 low, span; uniform float whole, day; uniform bool raw;
vec3 hue(float h) { return pow(.5 + .5 * cos((h + vec3(0, 2. / 3., 1. / 3.)) * 6.28318), vec3(1.6)); }
vec3 lamp(float h) { return power * (lights == 2 ? hue(h - time * .07) : lights == 1 ? dye : vec3(0)); }
float full(vec3 p, float far) { vec3 q = (p - low) / span, e = abs(q - .5); return textureLod(cells, q, far).r * smoothstep(.6, .5, max(e.x, max(e.y, e.z))) * whole; }
/* How much of the room is seen from here that way, looking up what is in between. */
float open(vec3 way) { return exp(-1.25 * (full(at + way * 15., 0.) * .5 + full(at + way * 36., 1.) * .6 + full(at + way * 80., 2.) * .7 + full(at + way * 160., 3.) * .5)); }
float panel(vec2 p, vec2 size, float soft) { vec2 q = smoothstep(size + soft, size - soft, abs(p)); return q.x * q.y; }
/* What there is around the PC to be reflected: a big soft light over it, a tall one at each side and a
   dim one in front. The rougher the surface, the more they blur. */
vec3 studio(vec3 d, float rough) {
  vec3 p = at - vec3(ground.x, 0, ground.y); float soft = mix(20., 900., rough * rough);
  vec3 c = mix(vec3(.02, .021, .024), vec3(.09, .094, .104), d.y * .5 + .5);
  if (d.y > .01) c += vec3(3.1, 3., 2.85) * panel(p.xz + d.xz * (1250. - p.y) / d.y - vec2(-60., 210.), vec2(520., 200.), soft);
  if (abs(d.x) > .01) { float side = sign(d.x); c += (side > 0. ? vec3(1.1, 1.15, 1.25) : vec3(.9, .85, .8)) * panel(p.zy + d.zy * (side * 1300. - p.x) / d.x - vec2(260., 420.), vec2(110., 520.), soft); }
  if (d.z > .01) c += vec3(.34, .35, .37) * panel(p.xy + d.xy * (1900. - p.z) / d.z - vec2(-500., 700.), vec2(900., 420.), soft + 120.);
  return c;
}
/* How much of a light a surface throws towards the eye. */
vec3 shine(vec3 n, vec3 v, vec3 l, float rough, vec3 f0) {
  vec3 h = normalize(l + v); float a = rough * rough, a2 = a * a, nh = max(dot(n, h), 0.), lh = max(dot(l, h), 0.), d = nh * nh * (a2 - 1.) + 1.;
  return f0 * a2 / (4. * d * d * max(lh * lh, .1) * (rough + .5));
}
void main() {
  if (mode == LABEL) { label(); return; }
  if (mode == HALO) { float r = length(tone.xy), g = (exp(-pow((r - .74) * 8., 2.)) + .3 * exp(-pow((r - .74) * 3.4, 2.))) * smoothstep(1., .86, r); color = vec4(lamp(hue0 + (tone.y / max(r, .01) * .5 + .5) * .35) * g * .42 * there, 0); return; }
  vec3 v = normalize(eye - at);
  if (mode == FLOOR) {
    vec3 spill = vec3(0); for (int i = 0; i < lampCount; i++) { vec3 d = lamps[i].xyz - at; float q = dot(d, d); spill += dyes[i] * d.y * inversesqrt(q) * 3600. / (q + 16000.); }
    // Alpha is how much of a dark room there is around: on paper only the shadow and the squares show.
    float fade = smoothstep(1., .3, length((at.xz - ground) / vec2(660., 600.))) * there, dark = 1. - open(vec3(0, 1, 0)) * mix(.45, 1., shadow(vec3(0, 1, 0)));
    // A square every ten centimetres, to see how big it is.
    vec2 g = at.xz / 100., w = fwidth(g), e = abs(fract(g - .5) - .5); vec2 mark = 1. - smoothstep(w * .6, w * 1.6, e);
    vec3 c = (vec3(.006, .0065, .007) + spill * .3) * (1. + max(mark.x, mark.y) * .9) * (1. - dim) * fade * fade * (1. - dark * .5) * alpha;
    color = vec4(raw ? c : develop(c), mix(dark * .55 + max(mark.x, mark.y) * .07, mix(.5, .8, dark), alpha) * fade); return; // in the dark it also covers some of the relief behind
  }
  if (mode != GLASS) crumble();
  vec3 n = normalize(normal); if (dot(n, v) < 0.) n = -n;
  float facing = max(dot(n, v), .001), graze = pow(1. - facing, 5.);
  vec3 r = reflect(-v, n);
  if (mode == GLASS) {
    // Almost all of it goes through: what shows is the room on it, more the lower one looks.
    vec3 c = studio(r, .06) * (.035 + .9 * graze) + pick.rgb * pick.a * .1;
    color = vec4((raw ? c : develop(c)) * alpha * (1. - dim), (.09 + .4 * graze) * alpha); return;
  }
  vec3 base = tone.rgb / (1. + tone.rgb * 2.6); // white paint next to black parts, both within what a picture can hold
  float gloss = tone.a, metal = smoothstep(.55, .9, gloss), rough = mix(.78, .22, gloss);
  vec3 body = base * (1. - metal), f0 = mix(vec3(.04), min(base * 1.6 + .05, 1.), metal);
  float free = open(n), lit = shadow(n) * max(dot(n, SUN), 0.);
  vec3 sun = vec3(1.9, 1.84, 1.74) * lit * day, c = body * (sun + (mix(vec3(.12, .122, .13), vec3(.55, .56, .58), n.y * .5 + .5) + vec3(1.9, 1.93, 2.) * max(dot(n, normalize(v + vec3(-.25, .35, 0))), 0.)) * free * day);
  c += shine(n, v, SUN, max(rough, .3), f0) * sun;
  c += (f0 + (max(vec3(1. - rough), f0) - f0) * graze) * studio(r, rough) * open(r);
  if (lights > 0) {
    vec3 q = (at + n * 9. - low) / span; vec4 a = texture(beamsA, q), b = texture(beamsB, q);
    for (int i = 0; i < lampCount; i++) {
      vec3 d = lamps[i].xyz - at; float far = dot(d, d); d *= inversesqrt(far + 3250.); // it is a ring as wide as a fan and not a point: from close by, its light comes from the sides
      vec3 e = dyes[i] * mix(1., i < 4 ? a[i] : b[i - 4], whole) * 9000. / (far + 3250.);
      c += (body + .008) * (e * (max(dot(n, d), 0.) * .85 + .15) + dyes[i] * .11 / (1. + far / 60000.)) + e * shine(n, v, normalize(d), sqrt(min(max(rough * rough, .12) + 20. * inversesqrt(far + 3250.), 1.)), f0) * max(dot(n, d), 0.); // and from close by its reflection is wide
    }
  }
  if (led > .5) { vec3 e = lamp(led - 1. + hue0); c = mix(base * (.25 + .5 * free), (e + dot(e, vec3(.2, .7, .1)) * .09 + .01) * gloss * 11., lights > 0 ? power : 0.); }
  if (heat.a > 0.) c = mix(c, heat.rgb * (.25 + dot(c, vec3(.6))), heat.a);
  c += pick.rgb * (pow(1. - facing, 2.) * .7 + .05) * pick.a;
  c = min(c, led > .5 ? 12. : 1.1) * (1. - dim); // only the lights glow, and a spark on an edge thinner than a dot would blink
  color = vec4(raw ? c : develop(c), 1) * alpha * plate();
}`;
  const CORNERS =
    "#version 300 es\nout vec2 uv; void main() { uv = vec2(gl_VertexID << 1 & 2, gl_VertexID & 2); gl_Position = vec4(uv * 2. - 1., 0, 1); }";
  // The glow of what is very bright: the picture gets smaller and softer a few times, and comes back.
  const SOFTEN = `#version 300 es
precision highp float; in vec2 uv; uniform sampler2D from; uniform vec2 dot1; uniform float back; uniform bool first; out vec4 color;
vec3 pixel(float x, float y) { return texture(from, uv + vec2(x, y) * dot1).rgb; }
void main() {
  vec3 c;
  if (back > 0.) c = (pixel(0., 0.) * 4. + (pixel(-1., 0.) + pixel(1., 0.) + pixel(0., -1.) + pixel(0., 1.)) * 2. + pixel(-1., -1.) + pixel(1., -1.) + pixel(-1., 1.) + pixel(1., 1.)) / 16.;
  else c = (pixel(-1., -1.) + pixel(1., -1.) + pixel(-1., 1.) + pixel(1., 1.)) * .125 + pixel(0., 0.) * .125 + (pixel(-2., 0.) + pixel(2., 0.) + pixel(0., -2.) + pixel(0., 2.)) * .0625 + (pixel(-2., -2.) + pixel(2., -2.) + pixel(-2., 2.) + pixel(2., 2.)) * .03125;
  if (first) { float top = max(c.r, max(c.g, c.b)); c *= smoothstep(.8, 1.6, top); }
  color = vec4(c, back);
}`;
  const FINISH = `#version 300 es
precision highp float; in vec2 uv; uniform sampler2D from, glow; uniform bool raw; uniform float table; out vec4 color;${DEVELOP}
void main() {
  vec4 c = texture(from, uv); color = c; if (!raw) return;
  // A grain that the eye does not see hides the steps between two almost equal dark tones.
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5;
  color = vec4(develop(c.rgb + texture(glow, uv).rgb * .46 * mix(table, 1., c.a)) + grain / 255. * step(.001, c.a), c.a);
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
precision highp float; in float along, side, warm, ends, own; uniform vec3 tones[3]; uniform float alpha; uniform bool raw; out vec4 color;
// A thread with a soft tail: f is how much of its length has gone by.
float thread(float f, float thin) { return smoothstep(0., .9, f) * smoothstep(1., .955, f) * exp(-side * side * thin * mix(3., 1., f)); }
void main() {
  float slow = along * .62 + own * 7.3, dust = fract(along * 1.4 + own * 3.1);
  vec2 speck = vec2((dust - .5) * 136., (side - sin(own * 40.) * .5) * 9.);
  float a = thread(fract(along), 160.) * .85 + thread(fract(slow), 60.) * .3 + exp(-dot(speck, speck) / 3.) * .9 + .07 * exp(-side * side * 4.) * (1. - side * side);
  vec3 c = mix(mix(tones[0], tones[1], smoothstep(0., .5, warm)), tones[2], smoothstep(.5, 1., warm));
  a *= alpha * ends;
  color = vec4((raw ? c * .8 + .015 : pow(c * 1.5 + .03, vec3(1. / 2.2))) * a, a * .6); // it adds some of its light to what is behind
}`;
  const SHADOWS = "#version 300 es\nprecision highp float; void main() {}";
  const SHADOW = 2048,
    FOCUS = 3.4,
    NEAR = 200,
    FAR = 7000;

  /** Null if this browser cannot do it, or would do it with the processor. */
  function start(canvas) {
    const gl = canvas.getContext("webgl2", {
      antialias: false,
      depth: false,
      alpha: true,
      powerPreference: "low-power",
      failIfMajorPerformanceCaveat: true,
    }); // it smooths its edges by itself
    if (!gl) return null;
    let figures,
      studio,
      flat,
      airy,
      soften,
      finish,
      air = null,
      meshes,
      shadows,
      live,
      stage = null,
      shines,
      scene = null,
      moved = true,
      shadowed = "",
      view = STILL,
      eye = [0, 0, 0],
      aim = eye;

    function program(vs, fs) {
      const p = gl.createProgram();
      for (const [type, source] of [
        [gl.VERTEX_SHADER, vs],
        [gl.FRAGMENT_SHADER, fs],
      ]) {
        const s = gl.createShader(type);
        gl.shaderSource(s, source);
        gl.compileShader(s);
        gl.attachShader(p, s);
      }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || "WebGL");
      const known = new Map(),
        at = (name) => {
          if (!known.has(name)) known.set(name, gl.getUniformLocation(p, name));
          return known.get(name);
        };
      return { use: () => gl.useProgram(p), at };
    }
    function upload(solid) {
      const vao = gl.createVertexArray(),
        buffer = gl.createBuffer();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(solid.v), gl.STATIC_DRAW);
      [
        [3, 0],
        [3, 12],
        [4, 24],
        [1, 40],
      ].forEach(([n, from], i) => {
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, n, gl.FLOAT, false, 44, from);
      });
      return { vao, buffer, count: solid.v.length / 11 };
    }
    function prepare() {
      figures = program(VERTEX, SHARED + FIGURES);
      studio = program(VERTEX, SHARED + DEVELOP + STUDIO);
      flat = program(VERTEX, SHADOWS);
      airy = program(AIR_VERTEX, AIR_FRAGMENT);
      soften = program(CORNERS, SOFTEN);
      finish = program(CORNERS, FINISH);
      shines = !!(gl.getExtension("EXT_color_buffer_float") ?? gl.getExtension("EXT_color_buffer_half_float")); // to keep how bright a light is, beyond white
      air = stage = null;
      meshes = {
        frame: upload(fanFrame()),
        ring: upload(fanRing()),
        blades: upload(fanBlades(7, 0.86)),
        rotor: upload(fanBlades(11, 0.5, true)),
        stator: upload(fanStator()),
        halo: upload(halo()),
        glow: upload(
          sheet(
            [
              [-1, -1, 0],
              [1, -1, 0],
              [1, 1, 0],
              [-1, 1, 0],
            ],
            [
              [-1, -1],
              [1, -1],
              [1, 1],
              [-1, 1],
            ],
          ),
        ),
        floor: null,
      };
      live = [];
      const map = gl.createTexture(),
        target = gl.createFramebuffer();
      gl.bindTexture(gl.TEXTURE_2D, map);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW, SHADOW);
      for (const [k, v] of [
        [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
        [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE],
      ])
        gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, map, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      shadows = { map, target };
    }
    try {
      prepare();
    } catch (error) {
      console.error(error);
      return null;
    }

    /** Where it is drawn before it goes to the page. `bright`: with room for what is brighter than white, which then glows. */
    function stageOf(W, H, bright) {
      const key = [W, H, bright].join(),
        format = bright ? gl.RGBA16F : gl.RGBA8;
      if (stage?.key === key) return stage;
      for (const { target, texture, buffers = [] } of stage?.all ?? []) {
        gl.deleteFramebuffer(target);
        gl.deleteTexture(texture ?? null);
        buffers.forEach((b) => gl.deleteRenderbuffer(b));
      }
      const all = [],
        own = (one) => {
          all.push(one);
          return one;
        };
      const picture = (w, h) => {
        const texture = gl.createTexture(),
          target = gl.createFramebuffer();
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
        for (const [k, v] of [
          [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
          [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
          [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
          [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
        ])
          gl.texParameteri(gl.TEXTURE_2D, k, v);
        gl.bindFramebuffer(gl.FRAMEBUFFER, target);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
        return own({ w, h, texture, target });
      };
      const whole = picture(W, H),
        small = bright ? times(5, (k) => picture(Math.max(W >> (k + 1), 1), Math.max(H >> (k + 1), 1))) : [];
      const samples = Math.min(
          gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES)?.[0] ?? 0,
          W * H > 4e6 ? 2 : 4,
        ),
        target = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      const buffers = [
        [gl.COLOR_ATTACHMENT0, format],
        [gl.DEPTH_ATTACHMENT, gl.DEPTH_COMPONENT24],
      ].map(([where, kind]) => {
        const buffer = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
        gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, kind, W, H);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, where, gl.RENDERBUFFER, buffer);
        return buffer;
      });
      const many = own({ target, buffers }),
        ready = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      stage = { key, whole, small, many, all };
      if (ready || !bright) return stage;
      shines = false; // this card said that it could, and it cannot
      return stageOf(W, H, false);
    }
    /** The picture that was drawn, with the glow of its lights, on the page. */
    function show({ whole, small, many }, W, H, table) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, many.target);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, whole.target);
      gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]); // a phone would keep it for nothing
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.bindVertexArray(null);
      gl.activeTexture(gl.TEXTURE1);
      const pass = (from, to) => {
        gl.bindTexture(gl.TEXTURE_2D, from.texture);
        gl.bindFramebuffer(gl.FRAMEBUFFER, to?.target ?? null);
        gl.viewport(0, 0, to?.w ?? W, to?.h ?? H);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      };
      if (small.length) {
        soften.use();
        gl.uniform1i(soften.at("from"), 1);
        const step = (from, to, back) => {
          gl.uniform2f(soften.at("dot1"), 1 / from.w, 1 / from.h);
          gl.uniform1f(soften.at("back"), back);
          gl.uniform1i(soften.at("first"), from === whole);
          pass(from, to);
        };
        [whole, ...small].reduce((from, to) => (step(from, to, 0), to));
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        small.toReversed().reduce((from, to) => (step(from, to, 0.8), to));
        gl.disable(gl.BLEND);
        gl.activeTexture(gl.TEXTURE5);
        gl.bindTexture(gl.TEXTURE_2D, small[0].texture);
        gl.activeTexture(gl.TEXTURE1);
      }
      finish.use();
      gl.uniform1i(finish.at("from"), 1);
      gl.uniform1i(finish.at("glow"), 5);
      gl.uniform1i(finish.at("raw"), small.length > 0);
      gl.uniform1f(finish.at("table"), table);
      pass(whole, null);
    }
    /** What `cellsOf` worked out, where the shader looks it up. */
    function shade() {
      const {
        low,
        size: [w, h, d],
        full,
        seen,
      } = cellsOf(scene, scene.beams);
      scene.cells = {
        low,
        span: [w, h, d].map((v) => v * CELL),
        textures: [[full, gl.R8, gl.RED], ...seen.map((one) => [one, gl.RGBA8, gl.RGBA])].map(
          ([data, format, kind]) => {
            const texture = gl.createTexture();
            gl.activeTexture(gl.TEXTURE2);
            gl.bindTexture(gl.TEXTURE_3D, texture);
            gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
            gl.texImage3D(
              gl.TEXTURE_3D,
              0,
              format,
              ...(format === gl.R8 ? [w, h, d] : [w / 2, h / 2, d / 2]),
              0,
              kind,
              gl.UNSIGNED_BYTE,
              data,
            );
            gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
            if (format === gl.R8) gl.generateMipmap(gl.TEXTURE_3D);
            for (const [k, v] of [
              [gl.TEXTURE_MIN_FILTER, format === gl.R8 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR],
              [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
              [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
              [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE],
            ])
              gl.texParameteri(gl.TEXTURE_3D, k, v);
            return texture;
          },
        ),
      };
    }

    /** The lines of the air as triangles, two for each step. They are only worked out when somebody wants to see them. */
    function prepareAir() {
      const v = [];
      airflow(scene).forEach(({ i, points }, n) => {
        const corner = (k, side) => {
          const [x, y, z, ...near] = points[k],
            a = points[Math.max(k - 1, 0)],
            b = points[Math.min(k + 1, points.length - 1)];
          v.push(
            x,
            y,
            z,
            ...unit(sub(b.slice(0, 3), a.slice(0, 3))),
            k * PACE,
            side,
            i < 0 ? 16 : i % 16,
            (n * 0.37) % 1,
            ...near,
          );
        };
        for (let k = 1; k < points.length; k++)
          for (const [at, side] of [
            [k - 1, -1],
            [k - 1, 1],
            [k, 1],
            [k - 1, -1],
            [k, 1],
            [k, -1],
          ])
            corner(at, side);
      });
      const vao = gl.createVertexArray(),
        buffer = gl.createBuffer();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
      [
        [3, 0],
        [3, 12],
        [4, 24],
        [2, 40],
      ].forEach(([size, from], k) => {
        gl.enableVertexAttribArray(k);
        gl.vertexAttribPointer(k, size, gl.FLOAT, false, 48, from);
      });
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
      const paper = document.createElement("canvas"),
        pen = paper.getContext("2d");
      [paper.width, paper.height] = [Math.round(w * 4), Math.round(h * 4)];
      const font = (px) => {
        pen.font = `600 ${px}px Bahnschrift, "DIN Alternate", system-ui, sans-serif`;
      };
      font(paper.height * 0.8);
      font(Math.min(paper.height * 0.8, (paper.height * 0.8 * paper.width) / pen.measureText(words).width));
      pen.textBaseline = "middle";
      pen.textAlign = middle ? "center" : "left";
      pen.fillText(words, middle ? paper.width / 2 : 0, paper.height * 0.54);
      const texture = gl.createTexture();
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, paper);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      for (const wrap of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
        gl.texParameteri(gl.TEXTURE_2D, wrap, gl.CLAMP_TO_EDGE);
      return texture;
    }
    const own = (solid) => {
      const m = upload(solid);
      live.push(m);
      return m;
    };
    /** Takes what `layout` decided and leaves the drawing ready. */
    function build(next) {
      for (const m of live.splice(0)) {
        gl.deleteVertexArray(m.vao);
        gl.deleteBuffer(m.buffer);
        if (m.texture) gl.deleteTexture(m.texture);
      }
      if (air) {
        gl.deleteVertexArray(air.vao);
        gl.deleteBuffer(air.buffer);
        air = null;
      }
      if (scene?.cells) {
        scene.cells.textures.forEach((texture) => gl.deleteTexture(texture));
        scene.cells = null;
      }
      scene = next;
      scene.beams = beamsOf(scene.lamps);
      for (const p of scene.pieces) {
        p.heat ??= [0, 0, 0, 0, 0];
        if (p.solid) {
          p.drawn = own(p.solid);
          p.solid.v = null;
        } // the graphics card has them now
        else if (p.label) {
          const {
            at: [x, y, z],
            w,
            h,
          } = p.label;
          p.drawn = own(
            sheet(
              [
                [x, y, z],
                [x + w, y, z],
                [x + w, y + h, z],
                [x, y + h, z],
              ],
              [
                [0, 1],
                [1, 1],
                [1, 0],
                [0, 0],
              ],
            ),
          );
          p.drawn.texture = written(p.label);
        } else p.drawn = p.make ? null : meshes[p.mesh]; // the first ones are built when somebody opens their part
      }
      const [[x, , z], [X, , Z]] = scene.box,
        y = scene.floor;
      meshes.floor = own(
        sheet(
          [
            [x - 500, y, z - 400],
            [X + 500, y, z - 400],
            [X + 500, y, Z + 400],
            [x - 500, y, Z + 400],
          ],
          [
            [0, 0],
            [0, 0],
            [0, 0],
            [0, 0],
          ],
        ),
      );
      moved = true;
    }
    /** How far a piece is from its place, with the PC taken apart and its own part opened so much. */
    const movedBy = (p, apart, opened = 0) =>
      p.away.map((v, i) => v * eased(apart) + (p.opens?.[i] ?? 0) * eased(opened));
    /** Where a piece is now: its own turn, and how far it went from its place. */
    function place(p, apart, turned = true, opened = 0) {
      let m = turned && p.turn ? mul(p.base, spun(p.turn)) : p.base;
      if (apart || (opened && p.opens)) {
        const far = movedBy(p, apart, opened);
        m = m.slice();
        for (const i of [0, 1, 2]) m[12 + i] += far[i];
      }
      return m;
    }
    /** The nearest the camera can be with everything inside its part of the window, and how far it has to look aside for the PC to be in its middle: `[distance, x, y]`. */
    function fit({ right, up, out }, wide, high, apart) {
      const boxes = apart
        ? scene.pieces.flatMap((p) => extent(p).map((b) => b.map((v, i) => v + p.away[i % 3])))
        : [[...scene.box[0], ...scene.box[1]]];
      const corners = boxes.flatMap((b) =>
        times(8, (i) => {
          const q = sub([b[i & 1 ? 3 : 0], b[i & 2 ? 4 : 1], b[i & 4 ? 5 : 2]], scene.middle);
          return [dot(q, right), dot(q, up), dot(q, out)];
        }),
      );
      let far = 3000,
        x = 0,
        y = 0;
      for (let round = 0; round < 4; round++) {
        // nearer things look bigger, so it takes a few tries
        const [l, r, b, t] = [0, 1].flatMap((k) => {
          const seen = corners.map((q) => (q[k] * FOCUS) / (far - q[2]));
          return [Math.min(...seen), Math.max(...seen)];
        });
        far *= Math.max((r - l) / 2 / wide, (t - b) / 2 / high);
        [x, y] = [(l + r) / 2, (b + t) / 2];
      }
      return [far, x, y];
    }
    /** Where the light of each painted part is, from the highest figure: `{ at, reach, level, colour }`. */
    function glows(open) {
      const own = scene.pieces.filter(
        (p) =>
          p.key &&
          !p.inner &&
          p.heat[3] > 0 &&
          p.heat[4] > 0.05 &&
          !p.fades &&
          !p.die &&
          p.core == null &&
          extent(p).length,
      );
      return own
        .map((p) => {
          const [b] = extent(p),
            size = [0, 1, 2].map((k) => b[k + 3] - b[k]);
          return {
            at: size.map((v, k) => b[k] + v / 2 + p.away[k] * open),
            reach: Math.hypot(...size) / 2,
            level: p.heat[4] * Math.min(p.heat[3], 1),
            colour: p.heat.slice(0, 3),
          };
        })
        .sort((a, b) => b.level * b.reach - a.level * a.reach)
        .slice(0, 8);
    }
    /** What lets the rest show through. */
    const clear = (p) => p.glass || (p.cover && eye[2] < 0);
    const extent = (p) =>
      (p.extent ??= (() => {
        const all = p.bounds ?? p.solid?.boxes ?? [];
        return all.length ? [[0, 1, 2, 3, 4, 5].map((i) => Math[i < 3 ? "min" : "max"](...all.map((b) => b[i])))] : [];
      })());
    /** The box that some pieces take up, where they are now: of the ones that matter most, if there are some. An opened part shows also what it has inside. */
    function boxOf(mine, apart = 0, opened = 0) {
      const pieces = scene.pieces.filter((p) => !p.fades && !p.far && mine(p)),
        main = pieces.filter((p) => p.pin && !p.inner),
        boxes = (list, much) => {
          const all = list.flatMap((p) => {
            const far = movedBy(p, apart, much);
            return (p.room ?? (p.inner && p.solid ? p.solid.boxes : extent(p))).map((b) =>
              b.map((v, i) => v + far[i % 3]),
            );
          });
          return all.length
            ? [0, 1, 2, 3, 4, 5].map((i) => Math[i < 3 ? "min" : "max"](...all.map((b) => b[i])))
            : null;
        };
      const shut = boxes(main.length ? main : pieces.filter((p) => !p.inner), 0),
        wide = opened
          ? boxes(
              pieces.filter((p) => !p.lid && (p.inner || p.opens || !main.length || p.pin)),
              1,
            )
          : null;
      return shut && wide ? shut.map((v, i) => v + (wide[i] - v) * eased(opened)) : shut;
    }
    const seenFrom = (yaw, pitch) => {
      const [sy, cy, sp, cp] = [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch)];
      return { right: [cy, 0, -sy], up: [-sy * sp, cp, -cy * sp], out: [sy * cp, sp, cy * cp] };
    };

    /**
     * `look`: `{ yaw, pitch, zoom, apart, area: [left, top, right, bottom], lights, dye, time, hot, tint, open, air, focus }`, with the area in fractions of the canvas.
     * `lights`: 0 none, 1 the colour `dye`, 2 all of them, 3 each part shines with the colour of its figure, `heat`: `[r, g, b, how much, height]`.
     * `power`: how much a piece is on, from 0 to 1, without which all of them are.
     * `air`: `{ alpha, gone, heats, tones }`. `focus`: `{ box, near, keep, lone, fill }`: what the camera is going to, as `boxOf` tells it, how much of the way it has gone, how much each piece keeps its light, how much the others have gone away, and the share of its room that it takes.
     * `opened`: how much of the way the pieces of the part in sight have gone when it is opened.
     * `table`: how much of the lights shows around the PC, 0 where it is on something as light as paper.
     * Without `quality`, 1, it draws with all the detail of the screen. Without `glow` the lights are flat, which is less work.
     */
    function draw(look, quality = 1, glow = true) {
      if (!scene || gl.isContextLost()) return;
      const { clientWidth, clientHeight } = canvas,
        dpr = Math.min(devicePixelRatio, 1.5) * quality,
        W = Math.round(clientWidth * dpr),
        H = Math.round(clientHeight * dpr);
      if (!W || !H) return;
      if (canvas.width !== W || canvas.height !== H) {
        canvas.width = W;
        canvas.height = H;
      }
      const { apart, opened = 0 } = look,
        [l, t, r, b] = look.area,
        aspect = W / H,
        open = eased(apart);
      const { box: all = null, near: approach = 0, keep = () => 1, lone = 0, fill = 0.7 } = look.focus ?? {},
        dimOf = (p) => approach * 0.72 * (1 - keep(p));
      /** How much of a piece is there: the ones around a part that is alone go away, and what is inside only shows when it is opened. */
      const thereOf = (p) => {
        const mine = 1 - lone * (1 - keep(p));
        return p.inner
          ? keep(p) && lone
            ? Math.min(opened * 5, 1)
            : 0
          : p.lid && keep(p) && lone
            ? mine * Math.max(1 - opened * 1.6, 0)
            : mine;
      };
      const here = scene.pieces.filter((p) => thereOf(p) > 0);
      for (const p of here)
        if (!p.drawn) {
          p.drawn = own(p.make());
          moved = true;
        }
      // The room comes from the first point of view, so that turning it does not change its size.
      const at = seenFrom(...scene.home),
        wide = aspect * (r - l),
        high = b - t;
      const key = [wide, high].join();
      if (scene.fitted !== key) {
        scene.fitted = key;
        scene.fits = [fit(at, wide, high, false), fit(at, wide, high, true)];
      }
      let [near, aside, above] = [0, 1, 2].map((i) => scene.fits[0][i] + (scene.fits[1][i] - scene.fits[0][i]) * open),
        middle = scene.middle;
      const { right, up, out } = seenFrom(look.yaw, look.pitch);
      let front = NEAR; // where the picture begins: up close, nearer
      if (all && approach > 0) {
        // a good part of its room for the chosen one, in the middle
        const size = [0, 1, 2].map((k) => all[k + 3] - all[k]),
          reach = Math.hypot(...size) / 2,
          k = eased(approach),
          close = Math.min(Math.max((reach * FOCUS) / (fill * Math.min(wide, high)), 560 - 380 * lone), near);
        near *= (close / near) ** k;
        front = Math.min(NEAR, Math.max(near / look.zoom - reach * 2, 30));
        [aside, above] = [aside * (1 - k), above * (1 - k)];
        middle = add(
          middle,
          sub(
            [0, 1, 2].map((i) => (all[i] + all[i + 3]) / 2),
            middle,
          ),
          k,
        );
      }
      const far = (near * 1.03) / look.zoom;
      eye = add(middle, out, far);
      aim = middle;
      const lens = new Float32Array([
        FOCUS / aspect,
        0,
        0,
        0,
        0,
        FOCUS,
        0,
        0,
        1 - l - r + aside / aspect,
        t + b - 1 + above,
        (FAR + front) / (front - FAR),
        -1,
        0,
        0,
        (2 * FAR * front) / (front - FAR),
        0,
      ]);
      const towards = (x, y, z, from) =>
        new Float32Array([
          x[0],
          y[0],
          z[0],
          0,
          x[1],
          y[1],
          z[1],
          0,
          x[2],
          y[2],
          z[2],
          0,
          -dot(x, from),
          -dot(y, from),
          -dot(z, from),
          1,
        ]);
      view = mul(lens, towards(right, up, out, eye));
      const sz = unit([0.45, 0.8, 0.75]),
        sx = unit(cross([0, 1, 0], sz)),
        sy = cross(sz, sx),
        S = 620,
        deep = 2300;
      const sun = mul(
        new Float32Array([1 / S, 0, 0, 0, 0, 1 / S, 0, 0, 0, 0, -2 / deep, 0, 0, 0, -(deep + 200) / deep, 1]),
        towards(sx, sy, sz, add(scene.middle, sz, 1200)),
      );

      gl.enable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, shadows.map);
      const send = (use, mesh, m) => {
        gl.uniformMatrix4fv(use.at("model"), false, m);
        gl.bindVertexArray(mesh.vao);
        gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
      };
      const faded = (p) => p.fades && apart > 0.05,
        solid = (p) => !clear(p) && !p.sheer && !p.label && p.mesh !== "halo" && !faded(p);
      const still = [apart, opened, lone, lone && all].join();
      if (moved || shadowed !== still) {
        // the shadows only change when something moves
        [moved, shadowed] = [false, still];
        flat.use();
        gl.bindFramebuffer(gl.FRAMEBUFFER, shadows.target);
        gl.viewport(0, 0, SHADOW, SHADOW);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        gl.uniformMatrix4fv(flat.at("view"), false, sun);
        for (const p of here)
          if ((solid(p) || p.cover) && thereOf(p) > 0.5) send(flat, p.drawn, place(p, apart, false, opened));
      }
      const real = look.lights !== 3,
        main = real ? studio : figures,
        bright = stageOf(W, H, real && glow && shines).small.length > 0;
      if (real && !scene.cells) shade();
      gl.bindFramebuffer(gl.FRAMEBUFFER, stage.many.target);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, shadows.map);
      main.use();
      gl.viewport(0, 0, W, H);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const u = main.at,
        mode = (n, alpha = 1) => {
          gl.uniform1i(u("mode"), n);
          gl.uniform1f(u("alpha"), alpha);
        },
        plain = () => {
          gl.uniform4f(u("heat"), 0, 0, 0, 0);
          gl.uniform4f(u("pick"), 0, 0, 0, 0);
          gl.uniform1f(u("level"), 0);
        };
      gl.uniformMatrix4fv(u("view"), false, view);
      gl.uniformMatrix4fv(u("sun"), false, sun);
      gl.uniform3fv(u("eye"), eye);
      gl.uniform1f(u("time"), look.time);
      gl.uniform1i(u("lights"), look.lights);
      gl.uniform3fv(u("dye"), linear(look.dye));
      gl.uniform1i(u("map"), 0);
      gl.uniform1i(u("text"), 1);
      gl.uniform1f(u("hue0"), 0);
      gl.uniform1f(u("there"), 1);
      gl.uniform2f(u("ground"), scene.middle[0], scene.middle[2]);
      if (real) {
        const { low, span, textures } = scene.cells;
        textures.forEach((texture, i) => {
          gl.activeTexture(gl.TEXTURE2 + i);
          gl.bindTexture(gl.TEXTURE_3D, texture);
          gl.uniform1i(u(["cells", "beamsA", "beamsB"][i]), 2 + i);
        });
        gl.uniform3fv(u("low"), low);
        gl.uniform3fv(u("span"), span);
        gl.uniform1f(u("whole"), Math.max(1 - open * 4, 0) * (1 - lone)); // what was in the way moves
        gl.uniform1f(u("day"), scene.lamps.length ? 1 + 0.7 * lone : 1.7); // without lights of its own it needs more of the ones of the room
        gl.uniform1i(u("raw"), bright);
      }
      const scaled = real ? [] : glows(open),
        powerOf = (p) => (look.power && p ? look.power(p) : 1);
      const colourOf = (lamp) =>
        (lamp.colour
          ? linear(lamp.colour)
          : look.lights === 1
            ? linear(look.dye)
            : rainbow(lamp.hue - look.time * 0.07)
        ).map((v) => v * powerOf(lamp.of) * (lamp.of ? thereOf(lamp.of) : 1));
      const lit = real
        ? (look.lights ? scene.beams : []).map(({ at, away, own }) => [
            add(at, away, open),
            own.map(colourOf).reduce((a, b) => add(a, b)),
          ])
        : scaled.map(({ at, level, colour }) => [at, colour.map((v) => v * level * 1.6 * (1 - lone))]);
      gl.uniform1i(u("lampCount"), lit.length);
      if (lit.length) {
        gl.uniform4fv(
          u("lamps[0]"),
          lit.flatMap(([at]) => [...at, 0]),
        );
        gl.uniform3fv(
          u("dyes[0]"),
          lit.flatMap(([, colour]) => colour),
        );
      }
      /** With the lights of a piece: none, its own colour or the ones of the whole PC. */
      const lightUp = ({ colour, lit: on = true }) => {
        gl.uniform1i(u("lights"), look.lights === 3 ? 3 : on && look.lights ? (colour ? 1 : look.lights) : 0);
        if (colour || look.lights === 1) gl.uniform3fv(u("dye"), linear(colour || look.dye));
      };

      mode(0);
      const tint = linear(look.tint ?? "#ffffff");
      const dress = (p) => {
        gl.uniform4f(u("heat"), p.heat[0], p.heat[1], p.heat[2], p.heat[3]);
        gl.uniform1f(u("level"), p.heat[4]);
        gl.uniform4f(u("pick"), ...tint, Number(look.hot?.(p) ?? 0) * (look.open ? 0.4 : 1));
        gl.uniform1f(u("dim"), dimOf(p));
        gl.uniform1f(u("there"), thereOf(p));
        gl.uniform1f(u("power"), powerOf(p));
      };
      for (const p of here) {
        if (!solid(p)) continue;
        const m = place(p, apart, true, opened);
        dress(p);
        send(main, p.drawn, m);
        if (p.mesh === "frame") {
          gl.uniform1f(u("hue0"), p.hue);
          lightUp(p);
          send(main, meshes.ring, m);
          lightUp({});
          gl.uniform1f(u("hue0"), 0);
        }
      }
      gl.uniform1f(u("dim"), 0);
      plain();
      gl.enable(gl.BLEND);
      gl.depthMask(false);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      for (const p of here)
        if (p.sheer) {
          dress(p);
          send(main, p.drawn, place(p, apart));
        }
      gl.uniform1f(u("dim"), 0);
      plain();
      gl.uniform1f(u("there"), 1 - lone);
      if (eye[1] > scene.floor && lone < 1) {
        mode(4, look.table ?? 1);
        gl.uniform1f(u("dim"), approach * 0.72);
        send(main, meshes.floor, STILL);
      }
      mode(3);
      gl.activeTexture(gl.TEXTURE1);
      for (const p of here)
        if (p.label) {
          gl.uniform1f(u("dim"), dimOf(p));
          gl.uniform1f(u("there"), thereOf(p));
          gl.bindTexture(gl.TEXTURE_2D, p.drawn.texture);
          send(main, p.drawn, place(p, apart, true, opened));
        }
      gl.uniform1f(u("dim"), 0);
      gl.uniform1f(u("there"), 1);
      if (look.open) {
        mode(0, 0.24);
        gl.uniform4f(u("heat"), ...tint, 1);
        for (const spot of scene.free) send(main, meshes.frame, spot.base);
        plain();
      }
      if (scaled.length) {
        // a glow around the ones with the highest figures
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.disable(gl.DEPTH_TEST);
        for (const { at, reach, level, colour } of scaled) {
          mode(5, 0.34 * level * (1 - approach));
          gl.uniform3fv(u("dye"), colour);
          send(
            main,
            meshes.glow,
            basis(
              right.map((v) => v * reach * 1.7),
              up.map((v) => v * reach * 1.7),
              out,
              at,
            ),
          );
        }
        gl.enable(gl.DEPTH_TEST);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      } else if (look.lights && !bright && approach < 0.5) {
        mode(2);
        gl.blendFunc(gl.ONE, gl.ONE);
        for (const p of here)
          if (p.mesh === "halo") {
            gl.uniform1f(u("hue0"), p.hue);
            gl.uniform1f(u("power"), powerOf(p));
            gl.uniform1f(u("there"), thereOf(p));
            lightUp(p);
            send(main, p.drawn, place(p, apart, true, opened));
          }
        gl.uniform1f(u("there"), 1);
        lightUp({});
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.uniform1f(u("hue0"), 0);
      }
      if (open < 0.98 && !look.open && lone < 1) {
        mode(1, (1 - open) * (1 - lone));
        for (const p of here) if (clear(p)) send(main, p.drawn, place(p, apart));
      }
      if (look.air && open < 0.5 && lone < 1) {
        air ??= prepareAir();
        airy.use();
        gl.uniformMatrix4fv(airy.at("view"), false, view);
        gl.uniform1fv(airy.at("gone[0]"), look.air.gone);
        gl.uniform1f(airy.at("aspect"), aspect);
        gl.uniform1i(airy.at("raw"), bright);
        gl.uniform1f(airy.at("alpha"), look.air.alpha * (1 - 2 * open) * (1 - 0.7 * approach) * (1 - lone)); // near a part it would cover it
        gl.uniform2fv(airy.at("heats"), look.air.heats);
        gl.uniform3fv(airy.at("tones[0]"), look.air.tones);
        gl.bindVertexArray(air.vao);
        gl.drawArrays(gl.TRIANGLES, 0, air.count);
      }
      gl.depthMask(true);
      show(stage, W, H, look.table ?? 1);
    }
    /** Where a point shows, in fractions of the canvas. */
    function project(p) {
      const [x, y, w] = [0, 1, 3].map((i) => view[i] * p[0] + view[4 + i] * p[1] + view[8 + i] * p[2] + view[12 + i]);
      return [(x / w) * 0.5 + 0.5, 0.5 - (y / w) * 0.5];
    }
    /** The way from the camera to a spot of the canvas, also in fractions. */
    function ray(x, y) {
      // The point at two depths, by solving the matrix of the last drawing.
      const [nx, ny] = [x * 2 - 1, 1 - y * 2],
        rows = [0, 1].map((i) => [0, 1, 2, 3].map((k) => view[k * 4 + i] - [nx, ny][i] * view[k * 4 + 3]));
      const way = unit(cross(rows[0].slice(0, 3), rows[1].slice(0, 3))),
        ahead = dot(way, sub(aim, eye)) < 0 ? -1 : 1;
      return way.map((v) => v * ahead);
    }
    /** The first piece on the way from a point, or null: maybe one of the case, which has no name. */
    function hit(from, way, apart, pieces = scene.pieces) {
      let best = null,
        near = Infinity;
      for (const p of pieces) {
        if (p.inner || clear(p) || p.sheer || p.label || (p.fades && apart > 0.05)) continue;
        const shift = apart ? p.away.map((v) => v * eased(apart)) : [0, 0, 0],
          o = sub(from, shift);
        const all = p.bounds ?? p.solid?.boxes ?? [];
        if (all.length > 1 && cut(extent(p)[0], o, way) == null) continue;
        for (const b of all) {
          const d = cut(b, o, way);
          if (d != null && d < near) [best, near] = [p, d];
        }
      }
      return best;
    }
    canvas.addEventListener("webglcontextlost", (e) => e.preventDefault()); // the driver restarted
    canvas.addEventListener("webglcontextrestored", () => {
      prepare();
      api.onback?.();
    });
    const api = { build, write, draw, project, ray, hit, extent, boxOf, movedBy, eye: () => eye, onback: null };
    return api;
  }
  /** How far along the way a box begins, or null if it is not there. */
  function cut(b, from, way) {
    let near = 0.5,
      far = Infinity;
    for (let k = 0; k < 3; k++) {
      if (Math.abs(way[k]) < 1e-6) {
        if (from[k] <= b[k] || from[k] >= b[k + 3]) return null;
        continue;
      }
      const [p, q] = [(b[k] - from[k]) / way[k], (b[k + 3] - from[k]) / way[k]];
      near = Math.max(near, Math.min(p, q));
      far = Math.min(far, Math.max(p, q));
    }
    return near < far ? near : null;
  }

  return {
    layout,
    shape,
    beamsOf,
    cellsOf,
    start,
    placeIn,
    radiatorIn,
    usualFlow: (place) => AIR[place],
    linear,
    eased,
  };
})();
