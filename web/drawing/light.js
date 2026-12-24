"use strict";
/**
 * What moves through the PC and is worked out only once: the way of the air, and where the light gets.
 */
const Light = (() => {
  const { add, sub, dot, cross, unit, times } = Solids;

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

  return { PACE, CELL, airflow, beamsOf, cellsOf };
})();
