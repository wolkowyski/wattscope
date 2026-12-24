"use strict";
/**
 * The maths of the drawing, and the solids that its parts are made of: plain triangles with a colour and a gloss, in
 * millimetres.
 */
const Solids = (() => {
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
    /** What it is made of, from here to the next `look`: it only shows from close by. */
    skin(name) {
      this.e = { brushed: 0.06, board: 0.14, grain: 0.22, silicon: 0.3, print: 0.38 }[name];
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

  /** A flat square whose colour carries its own coordinates, for what the shader draws on it. */
  function sheet(corners, uv) {
    const s = new Solid();
    for (const i of [0, 1, 2, 0, 2, 3]) {
      s.c = [...uv[i], 0];
      s.p(corners[i], [0, 0, 1], 1);
    }
    return s;
  }

  return { add, sub, dot, cross, unit, mul, basis, STILL, spun, through, linear, rainbow, eased, times, Solid, sheet };
})();
