"use strict";
/**
 * What the boards of the PC carry, piece by piece: chips with what is printed on them, coils, capacitors and
 * contacts. They are typical ones, and they are only drawn as finely as they are seen.
 */
const Details = (() => {
  /** Always the same number for the same place, from 0 to 1. */
  const some = (k, n = 12.9898) => Math.abs(Math.sin(k * n + 1.7) * 43758.5) % 1;

  /**
   * A face to put things on. `o`: its corner. `u`, `v`: which axes go along it. `n`: which one goes out of it, and `way`,
   * 1 or -1, towards which side. What it returns puts a box on it: `(u, v, du, dv, from, high, r)`.
   */
  function face(s, o, [u, v, n], way = 1) {
    const put = (pu, pv, du, dv, from, high, r = 0.2) => {
      const p = [0, 0, 0],
        q = [0, 0, 0];
      [p[u], q[u]] = [o[u] + pu, du];
      [p[v], q[v]] = [o[v] + pv, dv];
      [p[n], q[n]] = [way > 0 ? o[n] + from : o[n] - from - high, high];
      s.box(...p, ...q, r);
      if (high < 1.3) s.boxes.pop(); // too thin to be in the way of anything, and there are hundreds
      return put;
    };
    put.disc = (pu, pv, radius, from, high, hole = 0, sides = 20) => {
      const c = [0, 0, 0];
      [c[u], c[v], c[n]] = [o[u] + pu, o[v] + pv, way > 0 ? o[n] + from : o[n] - from - high];
      s.round(c, n, radius, high, hole, sides);
      return put;
    };
    put.look = (...how) => (s.look(...how), put);
    put.skin = (name) => (s.skin(name), put);
    return put;
  }

  /** A black chip with what its maker prints on it and the dot of its first leg. `turned`: it is longer along the other axis. */
  function chip(on, u, v, du, dv, high, { color = "#0c0e10", turned = false } = {}) {
    on.look(color, 0.42).skin("grain")(u, v, du, dv, 0, high, 0.25);
    const [mu, mv] = turned ? [dv * 0.2, dv * 0.14] : [du * 0.14, dv * 0.24]; // around what is written
    on.look("#8d9598", 0.2).skin("print")(
      u + (turned ? du * 0.24 : mu),
      v + (turned ? mv : mv),
      du - (turned ? du * 0.48 : mu * 2),
      dv - mv * 2,
      high,
      0.03,
      0,
    );
    on.disc(u + du * 0.1, v + dv * 0.1, Math.min(du, dv) * 0.045, high, 0.03, 0, 12);
    return on;
  }
  /** A little part with a metal end at each side. */
  function bit(on, u, v, du, dv, high, color = "#8a7350") {
    on.look("#c3c7c8", 0.75)(u, v, du, dv, 0, high, 0.1).look(color, 0.35);
    if (du > dv) on(u + du * 0.24, v - 0.02, du * 0.52, dv + 0.04, 0, high + 0.04, 0.05);
    else on(u - 0.02, v + dv * 0.24, du + 0.04, dv * 0.52, 0, high + 0.04, 0.05);
    return on;
  }
  /** A coil in its square of iron, with its two ends and its number. */
  function choke(on, u, v, side, high) {
    on.look("#b9a77a", 0.7)(u + side * 0.2, v - 0.5, side * 0.6, side + 1, 0, 0.8, 0.1);
    on.look("#43494c", 0.5).skin("grain")(u, v, side, side, 0.3, high, side * 0.12);
    on.look("#8b9194", 0.25);
    for (const k of [0, 1, 2])
      on(u + side * (0.24 + k * 0.19), v + side * 0.38, side * 0.13, side * 0.24, high + 0.3, 0.03, 0);
    return on;
  }
  /** A capacitor like a little can, with the mark of its negative side. */
  function can(on, u, v, radius, high, dark = "#2a3a5c") {
    on.look("#c9cccb", 0.85).disc(u, v, radius, 0, high, 0, 28);
    on.look("#15181a", 0.4).disc(u, v, radius * 1.02, 0, high * 0.12, 0, 28);
    on.look(dark, 0.5)(u - radius * 0.72, v - radius * 0.72, radius * 0.5, radius * 1.44, high, 0.04, 0);
    return on;
  }
  /** The gold contacts of an edge, one by one, between `from` and `to` along `u`. `gaps`: where it has none. */
  function fingers(on, from, to, v, deep, pitch, gaps = []) {
    on.look("#c9a552", 0.78);
    for (let u = from; u + pitch * 0.64 <= to; u += pitch)
      if (!gaps.some(([a, b]) => u + pitch > a && u < b)) on(u, v, pitch * 0.64, deep, 0, 0.12, 0);
    return on;
  }
  /** Little parts all over a piece of a board, where `free(u, v)` says that there is nothing. */
  function crumbs(on, count, u, v, du, dv, free = () => true) {
    for (let k = 0; k < count; k++) {
      const pu = u + some(k, 12.9) * du,
        pv = v + some(k, 78.2) * dv,
        big = k % 5 === 0,
        [w, h] = k % 2 ? [big ? 3.2 : 1.7, big ? 1.8 : 0.9] : [big ? 1.8 : 0.9, big ? 3.2 : 1.7];
      if (free(pu, pv)) bit(on, pu, pv, w, h, big ? 1.1 : 0.6, ["#8a7350", "#15181a", "#5e4a33", "#15181a"][k % 4]);
    }
    return on;
  }

  /** Copper wire around a ring that lies on `axis`. */
  function toroid(s, c, axis, radius, thick, turns, color = "#b06a35") {
    const [i, j] = [(axis + 1) % 3, (axis + 2) % 3];
    s.look("#4b5a3c", 0.4).round(
      c.map((v, k) => (k === axis ? v - thick : v)),
      axis,
      radius + thick * 0.8,
      thick * 2,
      radius - thick * 0.8,
      36,
    );
    s.look(color, 0.85);
    for (let k = 0; k < turns; k++) {
      const a = (k / turns) * Math.PI * 2,
        at = (r, h) => {
          const p = [...c];
          p[i] += Math.cos(a) * r;
          p[j] += Math.sin(a) * r;
          p[axis] += h;
          return p;
        },
        [low, high] = [radius - thick * 1.15, radius + thick * 1.15];
      s.hose(at(low, -thick), at(low, thick * 1.7), at(high, thick * 1.7), at(high, -thick), thick * 0.24, 5, 6);
    }
    return s;
  }

  return { some, face, chip, bit, choke, can, fingers, crumbs, toroid };
})();
