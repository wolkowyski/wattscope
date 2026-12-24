/* ---------- the PC in three dimensions ---------- */
// models.js decides where each part goes and render.js draws it. What it draws, how it is painted and the hand
// that turns it are here.
const plan = $("plan"),
  view = $("view"),
  planTip = $("plan-tip");
let pc3d = null;
/** On a phone it waits until somebody opens it. */
function wakeScene() {
  pc3d = Pc3d.start(plan);
  view.classList.toggle("flat", !pc3d); // without WebGL the names and their figures take its place
  scene.made = "";
  if (pc3d)
    pc3d.onback = () => {
      scene.made = "";
      render();
    }; // the driver restarted and took the pieces with it
}
const TILT = [-0.12, 1.35],
  ZOOM = [0.7, 2.6];
// `part`: the one that is alone, and `unit` which one of them, if there are several; `lone`: how much the rest has gone; `opened`: how open it is; `before`: how the PC was seen until then.
const scene = {
  layout: null,
  leaders: new Map(),
  spots: new Map(),
  apart: reducedMotion.matches ? 0 : 1,
  near: 0,
  focus: null,
  part: null,
  unit: 0,
  lone: 0,
  opened: 0,
  before: null,
  air: localStorage.getItem("wattscope.air") === "on" ? 1 : 0,
  desk: localStorage.getItem("wattscope.desk") === "on",
  power: reducedMotion.matches ? 1 : 0,
  gone: new Float32Array(17),
  yaw: 0,
  pitch: 0,
  zoom: 1,
  time: 0,
  made: "",
  moving: {},
  hover: null,
  hot: null,
  flares: new Map(),
  building: false,
  header: null,
};
if (!pocket) wakeScene();
const svg = (tag, attributes = {}, ...children) => {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attributes)) node.setAttribute(k, v);
  node.append(...children);
  return node;
};
const COLORS = {
  cpu: "--cpu",
  gpu: "--gpu",
  ram: "--ram",
  disks: "--others",
  fans: "--others",
  board: "--others",
  psu: "--others",
  monitor: "--others",
};
const signOf = (key) => key.replace(/\d+$/, "");
const shortName = (name) =>
  name.replace(/^(NVIDIA|AMD|Intel(\(R\))?)\s+/i, "").replace(/^(GeForce|Radeon)\s+(?=[RG]TX?|RX)/i, "");

/** What the user said, or what the name of the motherboard tells: makers mark the small ones with an M or an I. */
function boardSize() {
  const name = meta.board ?? "";
  return (
    meta.config.board ||
    (/\bITX\b|\d{3}[A-Z]{0,2}[ -]?I\b/i.test(name) && meta.ram.length < 3
      ? "itx"
      : /\d{3}[A-Z]?M\b/i.test(name)
        ? "matx"
        : "atx")
  );
}
/** Which slot of the board each module sits in, or the usual ones when the firmware does not say. */
function ramSlots() {
  const slots = meta.ram.map((m) => {
    const slot = slotOf(m);
    return slot && "AB".indexOf(slot[1].toUpperCase()) * 2 + Number(slot[2]);
  });
  const known = slots.every((n) => n != null && n >= 0 && n < 4) && new Set(slots).size === slots.length;
  return known ? slots : meta.ram.slice(0, 4).map((_, i) => [1, 3, 0, 2][i]);
}
/**
 * How many fans a video card has and how many slots it takes, as the ones that use as much usually do:
 * no program can see it. The ones that NVIDIA itself sells have fewer, and what they measure is known.
 * What was chosen comes first.
 */
function cardShape(i) {
  const { maker, watts } = meta.cards?.[i] ?? {},
    name = meta.gpus[i],
    [, series, last] = name.match(/(\d{1,2})(\d0)\b/) ?? [];
  // A Radeon says it in the hundreds, like the RX 7900, except the last ones, like the RX 9070.
  const tier = /\bRX \d{3}\b/.test(name) ? 60 : last === "00" ? `${series.at(-1)}0` : last;
  const usual = watts ?? Number(meta.config.gpu_w || { 90: 350, 80: 300, 70: 220, 60: 170, 50: 75 }[tier] || 170),
    own = maker === "NVIDIA" && series;
  const [long, slots] = (own && FOUNDERS[name.match(/\b[RG]TX \d{4}( Ti| SUPER)?/i)?.[0].toUpperCase()]) || [];
  const fans = Number(meta.config.card_fans) || (own ? (series >= 20 ? 2 : 1) : usual <= 80 ? 1 : usual <= 235 ? 2 : 3);
  return {
    fans,
    thick: Number(meta.config.slots) || slots || Math.min(usual <= 200 || own ? 2 : usual < 400 ? 3 : 4, fans + 1),
    long: Number(meta.config.card_long) || long,
  };
}
/** What there is in the PC and how it was built, as `Pc3d.layout` wants it. */
function describePc(s) {
  const { config } = meta,
    groups = fanGroups(s),
    kinds = coreKinds();
  const fans = groups.map((g) => ({
    place: g.place,
    count: g.place === "pump" ? 0 : g.count,
    lit: isLit(g),
    colour: g.colour,
    flow: g.flow,
  }));
  const sample = ["cooler", "front", "rear"].map((place) => ({
    place,
    count: 1,
    lit: config.lights !== "off",
    unknown: true,
  }));
  return {
    form: meta.form,
    box: config.case || "mid",
    size: caseSize() ?? undefined,
    board: boardSize(),
    water: config.cooler === "water",
    radiator: config.radiator || "top",
    white: config.skin === "white",
    ram: ramSlots(),
    ddr5: meta.ram.some((m) => m.kind === "DDR5"),
    gpus: meta.gpus.map(shortName),
    disks: meta.disks.map((d) => (d.kind === "SD" ? "USB" : d.kind)),
    psu: meta.psu ? `${nf0.format(meta.psu.watts)} W` : "",
    cores: meta.cores.slice(0, 64).map(([kind]) => (kinds.get(kind) ?? "P") !== "P"),
    cpu: (meta.cpu ?? "").match(/Ryzen \w+(?: PRO)? \w+|Ultra \d \w+|i[3579]-\w+/)?.[0] ?? "",
    chip: chipShape(meta.cpu ?? ""),
    fans: fans.length || !meta.desktop ? fans : sample,
    cards: meta.gpus.map((_, i) => cardShape(i)),
    glow: config.card_lights,
    upright: config.card === "upright",
    strips: config.strips === "on",
    desk: scene.desk && !scene.building ? meta.monitors : null, // building it, the PC needs all the room
  };
}
/** How the processor looks under its cooler, by its name: the desktop Ryzen since the 7000 have a lid with notches and their cores in a chip apart. */
function chipShape(name) {
  if (/Intel/i.test(name)) return "intel";
  return /Ryzen \d (?:PRO )?[79]\d{3}(?:X3D|X)?\b(?!\w)/.test(name) ? "am5" : "square";
}
/** Lays the PC out again when something in it changed. */
function buildScene(s) {
  if (scene.building && !meta.desktop) openBuilder(false); // it was said meanwhile that it is a laptop
  const pc = { ...describePc(s), open: scene.building },
    made = JSON.stringify(pc);
  if (made === scene.made) return;
  const before = scene.layout?.home,
    layout = Pc3d.layout(pc);
  if (!before || (scene.yaw === before[0] && scene.pitch === before[1])) [scene.yaw, scene.pitch] = layout.home; // unless the user turned it
  Object.assign(scene, { layout, made, hover: null, seenFrom: "", plannedFrom: "", fresh: true, spots: new Map() });
  if (scene.focus) pickUnit(scene.unit);
  pc3d?.build(layout);
  $("plan-air").hidden = !layout.grilles; // only through a case that has them
}

/** The part of the drawing where the PC goes, free of names and choices, in fractions. */
function areaOf({ w: W, h: H }) {
  if (scene.building) return narrow.matches ? [0.03, 0.05, 0.97, 0.95] : [0.02, 0.06, 1 - 372 / W, 0.95];
  if (scene.photo) {
    const { l, t, r, b } = frameOfPhoto({ w: W, h: H }),
      x = (r - l) * 0.08,
      y = (b - t) * 0.08;
    return [(l + x) / W, (t + y) / H, (r - x) / W, (b - y) / H];
  }
  if (narrow.matches) return [0.04, 0.05, 0.96, 0.95];
  // Alone, a part has beside it what is told about it.
  const side = 56 + 188 * TEXT,
    k = Pc3d.eased(scene.lone),
    mix = (a, b) => a + (b - a) * k,
    room = Pc3d.eased(scene.opened), // and, opened, the names around it
    [beside, over] = !scene.part ? [0, 0] : isWide() ? [0, 0.1] : [0.15, 0];
  return [
    mix(side / W, 0.02 + beside * room),
    mix(34 / H, 0.08 + over * room),
    mix(1 - side / W, besideLesson(W) - beside * room),
    mix(1 - 34 / H, 0.9 - over * room),
  ];
}
/** Where the drawing of a part alone ends, in fractions. */
const besideLesson = (W) => 1 - ($("lesson").offsetWidth / U + 24) / W;
/** The pieces of the part that is chosen: of the ones that repeat, only one of them. */
function isMine(p) {
  if (!scene.focus || (p.key !== scene.focus && p.part !== scene.focus) || p.fades || p.far) return false;
  return (
    !["ram", "disks", "fans"].includes(scene.focus) ||
    ((p.i ?? 0) === scene.unit && (scene.focus !== "fans" || p.spot === scene.spot))
  );
}
/** Which ones there are of a part that repeats, by their place in the list of the PC. */
const unitsOf = (key) =>
  ["ram", "disks", "fans"].includes(key)
    ? [...new Set(scene.layout.pieces.filter((p) => p.key === key && !p.inner).map((p) => p.i ?? 0))]
    : [];
/** Whether there is something to see inside, or only names. */
const opensUp = () => scene.layout?.pieces.some((p) => isMine(p) && (p.inner || p.tags));
// How much detail: the one that was chosen, `full` or `light`, or as much as this PC or phone can keep up with.
let detail3d = localStorage.getItem("wattscope.detail") ?? "",
  quality = 1,
  glow = true,
  slow = 0;
const sharpness = () => (detail3d === "light" ? Math.min(quality, 0.75) : quality),
  glows = () => glow && detail3d !== "light";
/** Counts how many pictures in a row came late, each one `passed` milliseconds after the last. */
function keepUp(passed) {
  slow = passed > 60 && passed < 900 ? slow + 1 : 0; // one per second is a window that another one covers
  if (slow <= 20) return;
  slow = 0;
  if (glow && !detail3d)
    glow = false; // first without the glow of the lights, and then with fewer dots
  else if (detail3d !== "full") quality = Math.max(quality * 0.75, 0.4);
}
function drawScene(seconds = 0, detail = sharpness()) {
  const { layout } = scene,
    size = rectOf(plan);
  if (!pc3d || !layout || !size.w) return;
  scene.time += seconds;
  const k = seconds ? Math.min(seconds * 5, 1) : 1;
  scene.heating = false;
  for (const p of layout.pieces) {
    if (p.spins) p.turn = ((p.turn ?? 0) + (p.turns ?? 0) * spinOf(p) * seconds * 2 * Math.PI) % (2 * Math.PI);
    if (!p.goal) continue;
    p.heat = p.heat.map((v, i) => v + (p.goal[i] - v) * k);
    scene.heating ||= p.goal.some((v, i) => Math.abs(v - p.heat[i]) > 0.01);
  }
  for (let i = 0; i < 17; i++) scene.gone[i] = (scene.gone[i] + airSpeed(scene.groups?.[i]) * seconds) % 1000;
  const groups = scene.groups ?? [],
    tone = scene.building ? "--ink" : (COLORS[signOf(scene.hot ?? "")] ?? "--ink");
  pc3d.draw(
    {
      yaw: scene.yaw,
      pitch: scene.pitch,
      zoom: scene.zoom,
      apart: scene.apart,
      area: areaOf(size),
      time: scene.time,
      open: scene.building,
      focus: {
        box: scene.focus && pc3d.boxOf(isMine, scene.apart, scene.opened),
        near: scene.near,
        keep: (p) => (isMine(p) ? 1 : 0),
        lone: Pc3d.eased(scene.lone),
        seen: scene.part && bestSide(),
      },
      opened: scene.opened,
      power: poweredOn,
      air: layout.grilles &&
        scene.air * scene.power > 0 && {
          alpha: scene.air * scene.power,
          gone: scene.gone,
          heats: scene.warmth ?? [0, 0],
          tones: scaleTones().flat(),
        },
      ...(isReal() ? lightsNow() : { lights: 3, dye: "#ffffff" }),
      tint: toneOf(tone),
      hot: (p) =>
        scene.building
          ? p.key === "fans" && groups[p.i]?.header === scene.header
          : scene.photo
            ? 0
            : Math.max(scene.hot && p.key === scene.hot ? 1 : 0, flareOf(p.key)),
    },
    detail,
    detail > 1 || glows(),
  );
  if (scene.photo) return;
  drawTags(size);
  if (scene.lone) return; // the names of the others are away
  const from = [
    scene.yaw,
    scene.pitch,
    scene.zoom,
    scene.apart,
    scene.near,
    scene.focus,
    size.w,
    size.h,
    narrow.matches,
    tabs.layout,
  ].join();
  if (from !== scene.seenFrom) {
    scene.seenFrom = from;
    drawLeaders(size);
  } else if (from !== scene.plannedFrom) {
    // nothing moved since the last picture
    scene.plannedFrom = from;
    if (planLeaders(size)) scene.seenFrom = ""; // the names changed places: the lines follow them, and once more when they are there
    drawLeaders(size);
  }
}
/* Turning on: not everything at once, but as a PC does. First the motherboard, then what hangs from
   it, and the fans one after the other, which blow hard for a moment before they settle. */
const WAKES = { board: 0, psu: 0, cpu: 0.08, ram: 0.2, disks: 0.3, gpu: 0.36, fans: 0.46, monitor: 0.5 },
  RISING = 0.3; // when each one begins and how long it takes, in shares of the whole
function poweredOn(p) {
  if (scene.power === 1 || scene.power === 0) return scene.power;
  const late = p.key === "fans" || !p.key ? (p.hue ?? 0) * 0.24 : (p.i ?? 0) * 0.05;
  return Math.min(Math.max((scene.power - (WAKES[signOf(p.key ?? "fans")] ?? 0.46) - late) / RISING, 0), 1);
}
/** Going off they all slow down together, and going on each one follows its light. */
const spinOf = (p) => (gone ? scene.power : poweredOn(p) * (1 + 1.6 * (1 - scene.power)));
/** The whole of it: the lights, the fans and the cables of the diagram. */
function turnOn() {
  if ((scene.moving.power ?? scene).power === 1) return; // it is on, or on its way
  settle({ power: 1 }, 3200);
  if (goesByItself())
    (wiring?.parts ?? []).forEach(({ key, kind }, i) => {
      if (kind !== "none") setTimeout(() => cables.has(key) && sendPulse(key), 200 + i * 160);
    });
}
/** How much a part still shines after its use rose at once, from 1 to 0. */
function flareOf(key) {
  const k = 1 - (performance.now() - (scene.flares.get(key) ?? -Infinity)) / 1500;
  return k > 0 && k <= 1 ? k * 0.9 : 0;
}
/** The lights that were chosen: none, one colour or all of them. */
function lightsNow() {
  const { lights } = meta.config;
  return { lights: gone || lights === "off" ? 0 : lights ? 1 : 2, dye: lights?.[0] === "#" ? lights : "#ffffff" };
}
const toneOf = (name) => getComputedStyle(view).getPropertyValue(name).trim();

/* It draws while something moves: the fans, the lights, a hand or the colours. With another window
   in front, only when there is something new to show. */
let looping = false,
  drawnAt = 0;
function tick(now) {
  if (document.hidden || !onScreen.has("view")) {
    looping = false;
    return;
  }
  const busy = drag || scene.settling || scene.heating,
    going = busy || goesByItself(),
    passed = now - drawnAt;
  if (going && !busy) keepUp(passed);
  drawnAt = now;
  drawScene(going ? Math.min(passed, 100) / 1000 : 0);
  if (busy) requestAnimationFrame(tick);
  else if (going)
    paced(30, tick); // plenty for the fans
  else looping = false;
}
function animate() {
  if (looping || !pc3d) return;
  looping = true;
  drawnAt = performance.now();
  requestAnimationFrame(tick);
}
addEventListener("focus", animate);

/* Each name has a line to its part. While the drawing moves, the line follows a spot of the part;
   when it stops, all of them are planned together so that they cross as little as possible. */
const placeOf = ({ p, at }) => at.map((v, i) => v + p.away[i] * Pc3d.eased(scene.apart));
const isSeen = (key, spot) => {
  const eye = pc3d.eye();
  return (
    pc3d.hit(
      eye,
      placeOf(spot).map((v, i) => v - eye[i]),
      scene.apart,
    )?.key === key
  );
};
/** Where a line could end: the best spot of each piece of the part, its middle and near its edges. */
function spotsOf(key) {
  const pieces = scene.layout.pieces.filter((p) => p.key === key && !p.fades),
    main = pieces.filter((p) => p.pin);
  return (main.length ? main : pieces).flatMap((p) => {
    const [x, y, z, X, Y, Z] = pc3d.extent(p)[0] ?? [];
    return [
      ...(p.pin ? [{ p, at: p.pin }] : []),
      ...(x == null
        ? []
        : [
            [(x + X) / 2, (y + Y) / 2, Z + 0.4],
            [x + 14, (y + Y) / 2, Z + 0.4],
            [X - 14, (y + Y) / 2, Z + 0.4],
            [(x + X) / 2, Y - 8, Z + 0.4],
            [x - 0.4, (y + Y) / 2, Z - 12],
            [X + 0.4, (y + Y) / 2, Z - 12],
            [(x + X) / 2, y - 0.4, Z - 12],
            [(x + X) / 2, Y + 0.4, Z - 12],
          ].map((at) => ({ p, at }))),
    ];
  });
}
/** A spot of the part that nothing covers, the same as before while it can be seen. */
function spotOf(key) {
  const last = scene.spots.get(key);
  if (last && isSeen(key, last)) return { at: placeOf(last), hidden: false };
  const spots = spotsOf(key),
    spot = spots.find((one) => isSeen(key, one));
  if (spot) scene.spots.set(key, spot);
  return spots.length ? { at: placeOf(spot ?? last ?? spots[0]), hidden: !spot } : null;
}
/** Where the line under a name ends, on the side of the drawing. */
function edgeOf(node, origin) {
  const r = rectOf(node),
    left = node.parentNode === $("tabs").firstElementChild;
  const out = left ? 14 : -14;
  return [(left ? r.r : r.l) - origin.l + out, r.b - origin.t - 0.5, out];
}
const cross = ([a, b], [c, d]) => {
  const side = (p, q, o) => Math.sign((q[0] - p[0]) * (o[1] - p[1]) - (q[1] - p[1]) * (o[0] - p[0]));
  return side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
};
/** The sides where the names go in this case, until the lines ask for others. */
const usualSides = () => scene.layout.sides.join(";");
/** Chooses the spot of each line and, on the first view, also which name goes where. Tells whether some name moved. */
function planLeaders({ w: W, h: H }) {
  if (narrow.matches || scene.building || !tabs.size) return false;
  const origin = rectOf(view),
    names = [...tabs.keys()],
    nodes = names.map((key) => tabs.get(key).node),
    slots = nodes.map((node) => edgeOf(node, origin));
  const CELL = 12,
    seen = new Map(),
    eye = pc3d.eye();
  /** Which part shows in that spot of the drawing. */
  const partAt = (x, y) => {
    const id = Math.round(x / CELL) * 1e4 + Math.round(y / CELL);
    if (!seen.has(id)) seen.set(id, pc3d.hit(eye, pc3d.ray(x / W, y / H), scene.apart)?.key ?? null);
    return seen.get(id);
  };
  const spots = names.map((key) => {
    const all = spotsOf(key),
      free = all.filter((spot) => isSeen(key, spot));
    return (free.length ? free : all.slice(0, 1)).map((spot) => {
      const [x, y] = pc3d.project(placeOf(spot));
      return { spot, end: [x * W, y * H] };
    });
  });
  /** The best way from a slot to a part: over as few other parts as possible, and short. */
  const ways = names.map((key, i) =>
    slots.map((start) =>
      spots[i]
        .map(({ spot, end }) => {
          const length = Math.hypot(end[0] - start[0], end[1] - start[1]),
            steps = Math.floor(length / CELL);
          let cost = length / 200 + (spot.at === spot.p.pin ? 0 : 2) + (key === "fans" ? 0 : (spot.p.i ?? 0) * 1.5); // any fan is as good as another one
          for (let k = 1; k < steps; k++) {
            const other = partAt(
              start[0] + ((end[0] - start[0]) * k) / steps,
              start[1] + ((end[1] - start[1]) * k) / steps,
            );
            if (other && other !== key) cost++;
          }
          return { spot, line: [start, end], cost };
        })
        .sort((a, b) => a.cost - b.cost)
        .slice(0, 6),
    ),
  );
  /** Gives each part, in order, the way that crosses the fewest lines already chosen. */
  const choose = (order) => {
    const chosen = [];
    let total = 0,
      crossed = false;
    order.forEach((slot, i) => {
      const priced = ways[i][slot].map((way) => ({
        way,
        cost:
          way.cost +
          chosen.reduce(
            (sum, { line }) =>
              sum +
              (cross(line, way.line) ? 12 : 0) +
              (Math.hypot(line[1][0] - way.line[1][0], line[1][1] - way.line[1][1]) < 26 ? 4 : 0),
            0,
          ),
      }));
      const best = priced.reduce((a, b) => (b.cost < a.cost ? b : a), { way: null, cost: Infinity });
      if (!best.way) return;
      crossed ||= chosen.some(({ line }) => cross(line, best.way.line));
      chosen.push(best.way);
      total += best.cost;
    });
    return { chosen, total, crossed };
  };
  let order = names.map((_, i) => i),
    best = choose(order);
  const [yaw, pitch] = scene.layout.home,
    first = scene.yaw === yaw && scene.pitch === pitch && scene.zoom === 1 && scene.apart === 0 && scene.near === 0;
  // Two names change places while that makes it better. If some line still crosses another one, it is
  // tried again from other places: the best way to go from the first ones is not always the best one.
  for (let turn = 0; first && turn < 4 && (!turn || best.crossed); turn++) {
    let mine = turn ? order.map((_, i) => order[(i * [1, 3, 5, 7][turn] + turn) % order.length]) : order;
    if (new Set(mine).size < mine.length) mine = order.toReversed();
    let plan = choose(mine);
    for (let better = true; better;) {
      better = false;
      for (let i = 0; i < mine.length; i++)
        for (let j = i + 1; j < mine.length; j++) {
          const other = mine.slice();
          [other[i], other[j]] = [other[j], other[i]];
          const next = choose(other);
          if (next.total < plan.total - 0.5) {
            [mine, plan, better] = [other, next, true];
          }
        }
    }
    if (plan.total < best.total - 0.5) [order, best] = [mine, plan];
  }
  names.forEach((key, i) => {
    const way = best.chosen.find(({ spot }) => spot.p.key === key);
    if (way && spots[i].length) scene.spots.set(key, way.spot);
  });
  if (order.every((slot, i) => slot === i)) return false;
  const before = nodes.map((node) => node.getBoundingClientRect()),
    sides = [...$("tabs").children],
    held = nodes.map((node) => [sides.indexOf(node.parentNode), [...node.parentNode.children].indexOf(node)]),
    focused = document.activeElement;
  const placed = names.map((_, i) => ({ node: nodes[i], at: held[order[i]] }));
  sides.forEach((side, k) =>
    side.replaceChildren(
      ...placed
        .filter(({ at }) => at[0] === k)
        .sort((a, b) => a.at[1] - b.at[1])
        .map(({ node }) => node),
    ),
  );
  if (nodes.includes(focused)) focused.focus({ preventScroll: true });
  localStorage.setItem(
    "wattscope.names",
    JSON.stringify({
      from: usualSides(),
      order: sides.map((side) => [...side.children].map((node) => node.dataset.part)),
    }),
  );
  if (reducedMotion.matches) return true;
  // The names slide to their new place, and the lines come back when they are there.
  const slides = nodes.map((node, i) => {
    const now = node.getBoundingClientRect();
    return node.animate(
      [{ transform: `translate(${before[i].left - now.left}px, ${before[i].top - now.top}px)` }, { transform: "none" }],
      { duration: 350, easing: "ease-out" },
    ).finished;
  });
  $("leaders").classList.add("waiting");
  Promise.all(slides).finally(() => {
    $("leaders").classList.remove("waiting");
    scene.seenFrom = "";
    animate();
  });
  return true;
}
/** From the line under each name to its part, solid, dashed or dotted like the cables. */
function drawLeaders({ w: W, h: H }) {
  const origin = rectOf(view),
    wide = !narrow.matches && !scene.building && !scene.photo;
  $("leaders").setAttribute("viewBox", `0 0 ${origin.w} ${origin.h}`);
  for (const [key, tab] of tabs) {
    let leader = scene.leaders.get(key);
    if (!leader) {
      leader = { line: svg("path"), end: svg("circle", { r: 3.5 }) };
      leader.node = svg("g", {}, leader.line, leader.end);
      leader.node.style.setProperty("--c", `var(${tab.color})`);
      leader.node.dataset.kind = tab.kind; // from its first picture, and not from the next reading
      $("leaders").append(leader.node);
      scene.leaders.set(key, leader);
    }
    const spot = spotOf(key);
    leader.node.style.display = spot && wide ? "" : "none";
    leader.at = null;
    if (!spot) continue;
    const [px, py] = pc3d.project(spot.at),
      [x, y] = (leader.at = [px * W, py * H]);
    const [from, line, out] = edgeOf(tab.node, origin);
    leader.line.setAttribute("d", `M${from - out} ${line}h${out}L${x.toFixed(1)} ${y.toFixed(1)}`);
    leader.end.setAttribute("cx", x.toFixed(1));
    leader.end.setAttribute("cy", y.toFixed(1));
    leader.node.classList.toggle("behind", spot.hidden);
    leader.node.classList.toggle("aside", scene.near > 0.5 && key !== scene.focus);
  }
  for (const [key, leader] of scene.leaders)
    if (!tabs.has(key)) {
      leader.node.remove();
      scene.leaders.delete(key);
    }
  raiseHills();
}
/** The relief behind the PC: a hill on each part, as high as the figure that its colour shows. */
function raiseHills() {
  // Alone, a part has a single one, behind it.
  if (scene.part) {
    const { w: W, h: H } = rectOf(plan),
      [l, t, r, b] = areaOf({ w: W, h: H });
    scene.hills = [[((l + r) / 2) * W, ((t + b) / 2) * H, Math.min(scene.heat?.get(scene.part) ?? 0, 1)]];
  } else
    scene.hills = [...scene.leaders]
      .filter(([, leader]) => leader.at)
      .map(([key, leader]) => [...leader.at, Math.min(scene.heat?.get(key) ?? 0, 1)]);
  if (reducedMotion.matches || !document.hasFocus()) relief.paint(0);
}

/* What is known of one piece: figures for the label, and values to paint it. */
const shared = (part, count) => ({
  watts: part[0] == null ? null : part[0] / count,
  said: part[0] == null ? null : `≈ ${fmtRange(part.slice(3))}${count > 1 ? L(" entre todos", " among all") : ""}`,
});
const READINGS = {
  cpu: (i, s) => ({ name: meta.cpu ?? PART_NAMES.cpu, watts: s.cpu[0], use: detail?.cpu.use, temp: detail?.cpu.temp }),
  gpu: (i, s) => {
    const g = detail?.gpus[i];
    return { name: meta.gpus[i], watts: s.gpus[i]?.[0], use: g && busiest(g), temp: g?.temp, rpm: g?.rpm };
  },
  ram: (i, s) => {
    const ram = detail?.ram,
      [watts, temp] = ram?.modules[i] ?? [],
      m = meta.ram[i];
    return {
      name: `${ramName(m)}, ${slotName(m, i)}`,
      ...(watts == null ? shared(s.ram, meta.ram.length) : { watts }),
      use: ram && (ram.fill[i]?.[0] ?? ram.used / ram.total) * 100,
      temp,
    };
  },
  disks: (i, s) => {
    const d = detail?.disks[i],
      disk = meta.disks[i];
    return {
      name: disk.name || disk.kind,
      ...shared(s.disks, meta.disks.length),
      use: s.busy[i] == null ? null : s.busy[i] * 100,
      temp: d?.temp,
    };
  },
  fans: (i, s) => {
    const groups = fanGroups(s),
      g = groups[i];
    if (!g)
      return {
        name: L("Ventilador de ejemplo", "Sample fan"),
        hint: s.rpm.length
          ? ""
          : L(
              "Con HWiNFO abierto, o poniéndolos en «Armar», se ven los tuyos.",
              "Open HWiNFO, or add them in “Build”, to see yours.",
            ),
      };
    const where = g.count > 1 ? `${g.count} ${WHERE[g.place]}` : capital(WHERE[g.place]);
    return { name: [g.header, where].filter(Boolean).join(", "), ...shared(s.fans, countFans(groups)), rpm: g.rpm };
  },
  board: (i, s) => ({
    name: meta.board ?? L("Placa madre", "Motherboard"),
    ...shared(s.board, 1),
    temp: detail?.board.length ? Math.max(...detail.board.map((b) => b[1])) : null,
  }),
  psu: (i, s) => ({
    name: psuTitle() ?? (meta.portable ? L("Cargador", "Charger") : PART_NAMES.psu),
    watts: s.loss && (s.loss[0] + s.loss[1]) / 2,
    said: s.loss && `≈ ${fmtRange(s.loss)} ${L("en calor", "as heat")}`,
    use: meta.psu && s.total ? ((s.total[0] + s.total[1]) / 2 / meta.psu.watts) * 100 : null,
  }),
  monitor: (i, s) => {
    const name = meta.monitors[i],
      [, normal] = readMonitors().find(([other]) => other === name) ?? [],
      known = !!normal && s.monitor;
    return {
      name,
      watts: known
        ? half(s.monitor) / Math.max(readMonitors().filter(([other]) => meta.monitors.includes(other)).length, 1)
        : null,
      said: known ? `≈ ${fmtRange(s.monitor)}${meta.monitors.length > 1 ? L(" entre todos", " among all") : ""}` : null,
      hint: known
        ? ""
        : L(
            "Con los watts de su ficha, que se cargan en Tu PC, también se cuenta.",
            "With the watts of its specifications, filled in in Your PC, it counts too.",
          ),
    };
  },
  battery: (i, s) => ({
    name: L("Batería", "Battery"),
    watts: s.battery?.[0],
    hint: s.battery ? L(`Cargada al ${s.battery[1]} %`, `Charged to ${s.battery[1]} %`) : "",
  }),
};
const busiest = (g) => Math.max(0, ...g.engines.map((e) => e[1]));
/* Colour scales. The one for watts is a square root, so that 5 W can be told from nothing next to 300 W. */
const PAINTS = {
  watts: { marks: ["0 W", "75 W", "300 W"], of: (r) => (r.watts == null ? null : Math.sqrt(r.watts / 300)) },
  temp: { marks: ["20 °C", "60 °C", "100 °C"], of: (r) => (r.temp == null ? null : (r.temp - 20) / 80) },
  use: { marks: ["0 %", "50 %", "100 %"], of: (r) => (r.use == null ? null : r.use / 100) },
};
let paint = localStorage.getItem("wattscope.paint") ?? "real";
/** With its own colours and lights: they would spoil the ones of a scale. */
const isReal = () => paint === "real" || scene.building;
// The colour, how much of it, and how high the figure is in the scale: -1 for the case, which only is there.
const UNPAINTED = [0, 0, 0, 0, 0],
  NO_FIGURE = [0.075, 0.08, 0.085, 1, 0],
  AROUND = [0.05, 0.06, 0.065, 1, -1];
view.closest(".bench").dataset.paint = paint;
const inkOfCpu = () => (scene.cpuInk ??= Pc3d.linear(toneOf("--cpu")));
const scaleTones = () => (scene.tones ??= ["--cold", "--warm", "--glow"].map((name) => Pc3d.linear(toneOf(name))));
/** From cold to warm in the first half of the scale, and to hot in the second. */
function heatOf(k) {
  if (k == null) return NO_FIGURE;
  const [cold, warm, glow] = scaleTones();
  const t = Math.min(Math.max(k, 0) * 2, 1),
    u = Math.min(Math.max(k * 2 - 1, 0), 1);
  return [...cold.map((v, i) => (v + (warm[i] - v) * t) * (1 - u) + glow[i] * u), 1, Math.min(Math.max(k, 0), 1)];
}

/** The scale under the drawing, with a mark for each part where its figure is. */
let scaleDrawn = "";
function renderScale(marks) {
  const parts = [...scene.heat]
    .filter(([key]) => tabs.has(key))
    .map(([key, k]) => [key, Math.min(k, 1)])
    .filter(([, k]) => k > 0)
    .sort((a, b) => a[1] - b[1]);
  const now = JSON.stringify([paint, lang, parts.map(([key, k]) => [key, k.toFixed(2)])]);
  if (now === scaleDrawn) return;
  scaleDrawn = now;
  $("scale").hidden = paint === "real";
  if (paint === "real") return;
  // The icons make room for each other; the line of each one ends in its figure.
  const wide = 1 / 12,
    at = parts.map(([, k]) => Math.min(Math.max(k, wide / 2), 1 - wide / 2));
  for (let k = 1; k < at.length; k++) at[k] = Math.max(at[k], at[k - 1] + wide);
  for (let k = at.length - 1, end = 1 - wide / 2; k >= 0; k--, end -= wide) at[k] = Math.min(at[k], end);
  const lines = svg(
    "svg",
    { viewBox: "0 0 100 10", preserveAspectRatio: "none", "aria-hidden": "true" },
    ...parts.map(([, k], i) => svg("path", { d: `M${at[i] * 100} 0L${k * 100} 10` })),
  );
  $("scale").replaceChildren(
    el(
      "div",
      { className: "scale-parts" },
      ...parts.map(([key], i) => {
        const node = icon(signOf(key));
        node.style.left = `${at[i] * 100}%`;
        return node;
      }),
    ),
    lines,
    el("i"),
    ...marks.map((m) => el("span", {}, m)),
    el("p", {}, L("En gris, lo que no tiene ese dato.", "In grey, what does not have that figure.")),
  );
}

/** What the screens of the drawing say: how hot the processor is, on its cooler, and what the PC uses, on the monitors. */
function writeScreens(own, { pieces }, s) {
  const { temp } = READINGS.cpu(0, s),
    says = { cpu: temp == null ? " " : celsius(temp), monitor: wattsNow(s) || "—" };
  for (const p of pieces) if (p.live) own.write(p, gone ? " " : says[p.key]);
}
function renderScene(s) {
  buildScene(s);
  const real = isReal(),
    { marks, of } = PAINTS[paint === "real" ? "watts" : paint],
    list = coreList(s);
  scene.heat = new Map();
  scene.groups = fanGroups(s);
  scene.warmth = [s.series.cpu, s.series.gpu].map((w) => Math.sqrt((w ?? 0) / 300)); // what the air takes away, as in the scale of watts
  const known = new Map();
  for (const p of scene.layout.pieces) {
    if (!READINGS[signOf(p.key ?? "")]) {
      if (p.shell || p.solid) p.goal = real ? UNPAINTED : AROUND;
      if (scene.fresh && p.goal) p.heat = p.goal;
      continue;
    }
    const id = `${p.key} ${p.i ?? 0}`;
    if (!known.has(id)) known.set(id, READINGS[signOf(p.key)](p.i ?? 0, s));
    const r = known.get(id);
    const k = gone || p.unknown || p.key === "battery" ? null : of(r);
    scene.heat.set(p.key, Math.max(scene.heat.get(p.key) ?? 0, k ?? 0));
    if (p.spins) p.turns = (p.unknown ? 0 : (r.rpm ?? 0)) / 60 / SLOWED;
    p.goal = real ? UNPAINTED : heatOf(k);
    if (p.tile != null) {
      const use = gone ? 0 : (list[p.tile]?.use ?? 0) / 100;
      p.goal = [...inkOfCpu(), use, use];
    } // each core lights up with what it works, with any paint
    if (p.core != null && !real && !gone) {
      const { watts: own, use, temp } = list[p.core] ?? {};
      p.goal = heatOf(
        paint === "watts"
          ? own == null
            ? null
            : of({ watts: own * list.length })
          : paint === "temp"
            ? temp == null
              ? null
              : (temp - 20) / 80
            : use == null
              ? null
              : use / 100,
      );
    }
    if (scene.fresh) p.heat = p.goal;
  }
  scene.fresh = false;
  if (pc3d) writeScreens(pc3d, scene.layout, s);
  renderScale(marks);
  const build = L("«Armar»", "“Build”");
  setText(
    $("plan-note"),
    scene.part
      ? L(
          "Arrastrá para girarla. Por dentro es el dibujo de una típica, para ver cómo funciona: no es una foto de la tuya.",
          "Drag to turn it. Inside it is the drawing of a typical one, to see how it works: it is not a photo of yours.",
        )
      : scene.air && pc3d && scene.layout.grilles
        ? airNote()
        : !pc3d
          ? L(
              "Este navegador no puede dibujar la PC en tres dimensiones. Los datos de cada parte están igual.",
              "This browser cannot draw the PC in three dimensions. The figures of each part are here all the same.",
            )
          : `${L("Arrastrá para girarla y elegí una parte para ver su detalle.", "Drag to turn it and choose a part to see its details.")} ${
              !meta.desktop
                ? L(
                    "Las partes son las tuyas; dónde está cada una, de ejemplo.",
                    "The parts are yours; where each one is, an example.",
                  )
                : remote
                  ? L(
                      "El gabinete y los ventiladores se eligen en la PC.",
                      "The case and the fans are chosen on the PC.",
                    )
                  : L(
                      `Las partes son las que tiene tu PC. El gabinete, el cooler, las luces y los ventiladores los elegís en ${build}.`,
                      `The parts are the ones in your PC. You choose the case, the cooler, the lights and the fans in ${build}.`,
                    )
            }`,
  );
  for (const [key, leader] of scene.leaders) leader.node.dataset.kind = tabs.get(key)?.kind;
  raiseHills();
  if (scene.building) renderBuilder(s);
  renderTip(s);
  assemble();
  animate();
}

/* Pointing at a part, or at its name, singles it out. */
function point(key) {
  if (scene.hot === key) return;
  scene.hot = key;
  for (const [k, tab] of tabs) tab.node.classList.toggle("hot", k === key);
  for (const [k, leader] of scene.leaders) leader.node.classList.toggle("hot", k === key);
  animate();
}
function renderTip(s = samples.at(-1)) {
  const p = scene.hover;
  planTip.style.display = p && s && !gone ? "block" : "none";
  if (!p || !s || gone) return;
  const r = READINGS[signOf(p.key)](p.i ?? 0, s);
  const rows = [
    [L("Consumo", "Power"), r.said ?? (r.watts == null ? null : fmtW(r.watts))],
    [L("Uso", "Usage"), r.use == null ? null : pct(r.use)],
    [L("Temperatura", "Temperature"), r.temp == null ? null : celsius(r.temp)],
    [L("Velocidad", "Speed"), r.rpm ? `${nf0.format(r.rpm)} RPM` : null],
  ].filter((x) => x[1]);
  planTip.replaceChildren(
    el("b", {}, r.name),
    ...rows.map(([k, v]) => el("div", {}, el("span", {}, k), el("span", {}, v))),
    ...(r.hint ? [r.hint] : []),
  );
  const [x, y] = scene.pointer,
    room = view.clientWidth - planTip.offsetWidth - 8;
  planTip.style.left = `${Math.max(8, x + 18 > room ? x - planTip.offsetWidth - 18 : x + 18)}px`;
  planTip.style.top = `${Math.min(y + 14, view.clientHeight - planTip.offsetHeight - 8)}px`;
}

function turn(yaw, pitch, zoom = scene.zoom) {
  scene.yaw = yaw;
  scene.pitch = Math.min(Math.max(pitch, scene.part ? -TILT[1] : TILT[0]), TILT[1]); // a part alone can be seen from below
  scene.zoom = Math.min(Math.max(zoom, ZOOM[0]), ZOOM[1]);
  const [y, p] = scene.part ? lookOf(scene.part) : scene.layout.home;
  $("plan-home").disabled = scene.yaw === y && scene.pitch === p && scene.zoom === 1;
  animate();
}
/** Moves the pieces (`apart`) or the point of view (`yaw`, `pitch`, `zoom`) little by little. */
function settle(goal, ms = 700) {
  const start = performance.now(),
    keys = Object.keys(goal),
    from = Object.fromEntries(keys.map((k) => [k, scene[k]]));
  for (const key of keys) scene.moving[key] = goal;
  scene.settling = true;
  const step = () => {
    const mine = keys.filter((key) => scene.moving[key] === goal); // the rest, another movement took over
    const k = reducedMotion.matches ? 1 : Math.min((performance.now() - start) / ms, 1),
      e = "apart" in goal ? k : Pc3d.eased(k); // the pieces ease by themselves
    for (const key of mine) {
      scene[key] = k === 1 ? goal[key] : from[key] + (goal[key] - from[key]) * e;
      if (k === 1) delete scene.moving[key];
    }
    scene.settling = Object.values(scene.moving).some(Boolean);
    turn(scene.yaw, scene.pitch, scene.zoom);
    if (k === 1 && goal.near === 0 && scene.near === 0) {
      scene.focus = null;
      scene.seenFrom = "";
    }
    if (mine.length && k < 1) requestAnimationFrame(step);
  };
  step();
}
/** From where a part is best seen: in front of its best side, a little from above and from one side. */
function lookOf(key) {
  const [x, y, z] = scene.layout.pieces.find((p) => p.key === key && isMine(p) && p.face)?.face ?? [0, 0.5, 1],
    up = Math.abs(y) > 0.9;
  return up
    ? [-0.5, Math.sign(y) * 0.75]
    : [Math.atan2(x, z) + (key === "board" || key === "cpu" ? -0.25 : key === "ram" ? -0.3 : -0.45), 0.26];
}
/** The same once it is opened: its pieces go away along the way that it looks, so they are seen from more to one side. */
function lookOpen(key) {
  const [yaw, pitch] = lookOf(key),
    [x, y, z] = scene.layout.pieces.find((p) => p.key === key && isMine(p) && p.face)?.face ?? [0, 0, 1];
  const spread = scene.layout.pieces.some((p) => isMine(p) && p.opens?.some((v, i) => Math.abs(v * [x, y, z][i]) > 20));
  if (!spread || key === "fans" || key === "psu") return [yaw, pitch];
  return Math.abs(y) > 0.9 ? [yaw - 0.12, Math.sign(y) * 0.52] : [yaw - (key === "ram" ? 0.5 : 0.6), 0.34];
}
/** Whether the part that is alone, once it is opened, is wider than tall. */
function isWide() {
  const box = pc3d.boxOf(isMine, scene.apart, 1),
    [yaw, pitch] = lookOpen(scene.part);
  if (!box) return false;
  const [x, y, z] = [0, 1, 2].map((k) => box[k + 3] - box[k]),
    flat = x * Math.abs(Math.sin(yaw)) + z * Math.abs(Math.cos(yaw));
  return (
    x * Math.abs(Math.cos(yaw)) + z * Math.abs(Math.sin(yaw)) >
    y * Math.abs(Math.cos(pitch)) + flat * Math.abs(Math.sin(pitch))
  );
}
/** From where the part that is alone fills its room, on the way from closed to opened. */
function bestSide() {
  const [from, to] = [lookOf(scene.part), lookOpen(scene.part)],
    k = Pc3d.eased(scene.opened);
  return from.map((v, i) => v + (to[i] - v) * k);
}
/** Chooses which one of the ones that repeat is seen. */
function pickUnit(unit) {
  const units = unitsOf(scene.focus);
  scene.unit = units.includes(unit) ? unit : (units[0] ?? 0);
  scene.spot = scene.layout.pieces.find((p) => p.key === "fans" && !p.inner && (p.i ?? 0) === scene.unit)?.spot;
}
/** The camera goes to a part and the rest goes away, or all of it comes back with null. */
function approach(key, unit = null) {
  if (!pc3d || !scene.layout || (!key && !scene.focus)) return;
  if (key) {
    if (scene.building) openBuilder(false);
    if (scene.photo) openPhoto(false);
    const whole = 2 * Math.PI;
    if (!scene.part) scene.before = [scene.yaw, scene.pitch, scene.zoom];
    Object.assign(scene, { focus: key, part: key, hover: null });
    pickUnit(unit);
    point(null);
    if (scene.apart) takeApart(false);
    const [yaw, pitch] = lookOf(key);
    scene.yaw -= Math.round((scene.yaw - yaw) / whole) * whole; // by the shortest way
    settle({ near: 1, lone: 1, opened: 0, yaw, pitch, zoom: 1 }, 1000);
  } else {
    const [yaw, pitch, zoom] = scene.before ?? [...scene.layout.home, 1];
    scene.part = null;
    settle({ near: 0, lone: 0, opened: 0, yaw, pitch, zoom }, 900);
  }
  showOpen(false);
}
/** Opens the part that is alone, or closes it. */
function showOpen(open) {
  const button = $("part-open"),
    able = !!scene.part && opensUp(),
    names = able && !scene.layout.pieces.some((p) => isMine(p) && p.inner);
  button.hidden = !able;
  button.setAttribute("aria-pressed", open);
  setText(
    button,
    names
      ? open
        ? L("Esconder los nombres", "Hide the names")
        : L("Ver qué es cada cosa", "See what each thing is")
      : open
        ? L("Cerrar", "Close it")
        : L("Abrir", "Open it"),
  );
}
$("part-open").addEventListener("click", (e) => {
  const open = e.currentTarget.getAttribute("aria-pressed") !== "true";
  showOpen(open);
  // The camera goes with it, unless the user had already chosen from where to look.
  const [from, to] = open ? [lookOf(scene.part), lookOpen(scene.part)] : [lookOpen(scene.part), lookOf(scene.part)],
    own = Math.abs(scene.yaw - from[0]) > 0.02 || Math.abs(scene.pitch - from[1]) > 0.02;
  settle({ opened: open ? 1 : 0, ...(own ? {} : { yaw: to[0], pitch: to[1] }) }, open ? 1700 : 1200);
});

/* The names of what an opened part has inside, each one with its line: at both sides of the drawing, or over and under it if it is wider than tall. */
let tagsFor = "";
const tagNodes = [];
function drawTags({ w: W, h: H }) {
  const box = $("tags"),
    k = scene.part ? Math.max(scene.opened * 3 - 2, 0) : 0,
    shows = k > 0;
  box.style.opacity = k;
  box.hidden = !shows;
  if (!shows) return;
  const all = scene.layout.pieces
    .filter((p) => isMine(p) && p.tags)
    .flatMap((p) =>
      p.tags.map(([name, ...at]) => ({
        name,
        at: at.map((v, i) => v + pc3d.movedBy(p, scene.apart, scene.opened)[i]),
      })),
    )
    .filter(({ name }, i, list) => list.findIndex((one) => one.name === name) === i);
  const now = `${scene.focus} ${scene.unit} ${narrow.matches} ${all.map(({ name }) => name)}`;
  if (now !== tagsFor) {
    tagsFor = now;
    tagNodes.splice(0);
    const lines = svg("svg", { "aria-hidden": "true" });
    for (const [i, { name }] of all.entries()) {
      const one = {
        name: el("span", {}, TAG_NAMES[signOf(scene.focus)][name]),
        line: svg("path"),
        end: svg("g", {}, svg("circle", { r: narrow.matches ? 9 : 3 }), svg("text", {}, String(i + 1))),
      };
      lines.append(one.line, one.end);
      tagNodes.push(one);
    }
    box.replaceChildren(lines, ...tagNodes.map(({ name }) => name));
  }
  box.firstChild.setAttribute("viewBox", `0 0 ${W} ${H}`);
  const spots = all
    .map(({ at }, i) => {
      const [x, y] = pc3d.project(at);
      return { ...tagNodes[i], x: x * W, y: y * H };
    })
    .sort((a, b) => a.x - b.x);
  spots.forEach(({ name, line, end, x, y }, i) => {
    end.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
    const there = Math.min(Math.max(k * (spots.length + 2) - i, 0), 1); // one after the other
    for (const node of [name, line, end]) node.style.opacity = there;
  });
  if (narrow.matches) return; // there each one has a number, and its name goes below the drawing
  const half = Math.ceil(spots.length / 2),
    wide = isWide();
  box.classList.toggle("rows", wide);
  // Half of them at each side, in order, so that no line crosses another one.
  if (wide) spots.sort((a, b) => a.y - b.y);
  [spots.slice(0, half), spots.slice(half)].forEach((list, second) =>
    wide ? tagRow(list, second, W, H) : tagColumn(list, second, W, H),
  );
}
/** Where each one goes along its side: as near its spot as the ones beside it let. `sizes`: how much each one takes up. */
function inLine(spots, sizes, from, to) {
  const places = spots.map((at) => Math.min(Math.max(at, from), to));
  for (let i = 1; i < places.length; i++)
    places[i] = Math.max(places[i], places[i - 1] + (sizes[i - 1] + sizes[i]) / 2);
  for (let i = places.length - 1, most = to - (sizes[i] ?? 0) / 2; i >= 0; i--) {
    places[i] = Math.min(places[i], most);
    most = places[i] - (sizes[i] + (sizes[i - 1] ?? 0)) / 2;
  }
  return places;
}
function tagColumn(list, second, W, H) {
  const edge = second ? besideLesson(W) * W + 6 : 18;
  list.sort((a, b) => a.y - b.y);
  const places = inLine(
    list.map(({ y }) => y),
    list.map(({ name }) => name.offsetHeight / U + 8),
    0.1 * H,
    0.92 * H,
  );
  list.forEach(({ name, line, x, y }, i) => {
    Object.assign(name.style, {
      top: `${places[i] * U}px`,
      ...(second ? { left: "auto", right: `${(W - edge) * U}px` } : { left: `${edge * U}px`, right: "auto" }),
    });
    const wide = name.offsetWidth / U + 6,
      from = second ? edge - wide : edge + wide;
    line.setAttribute("d", `M${from.toFixed(1)} ${places[i].toFixed(1)}L${x.toFixed(1)} ${y.toFixed(1)}`);
  });
}
function tagRow(list, second, W, H) {
  const top = (second ? 0.885 : 0.095) * H,
    sizes = list.sort((a, b) => a.x - b.x).map(({ name }) => name.offsetWidth / U + 10);
  const places = inLine(
    list.map(({ x }) => x),
    sizes,
    18 + (sizes[0] ?? 0) / 2,
    besideLesson(W) * W + 6,
  );
  list.forEach(({ name, line, x, y }, i) => {
    Object.assign(name.style, { top: `${top * U}px`, left: `${places[i] * U}px`, right: "auto" });
    const from = top + ((second ? -1 : 1) * name.offsetHeight) / U / 2;
    line.setAttribute("d", `M${places[i].toFixed(1)} ${from.toFixed(1)}L${x.toFixed(1)} ${y.toFixed(1)}`);
  });
}

$("plan-desk").setAttribute("aria-pressed", scene.desk);
$("plan-desk").addEventListener("click", () => {
  scene.desk = !scene.desk;
  $("plan-desk").setAttribute("aria-pressed", scene.desk);
  localStorage.setItem("wattscope.desk", scene.desk ? "on" : "");
  const home = scene.layout?.home,
    atHome = home && scene.yaw === home[0] && scene.pitch === home[1];
  if (samples.length) renderScene(samples.at(-1));
  if (!atHome && scene.layout) settle({ yaw: scene.layout.home[0], pitch: scene.layout.home[1], zoom: 1 });
});

/* The air: which way each fan blows it, and what comes out of that. */
/** Lines that pass in a second. Without a figure, an ordinary speed; the last place is for the grilles. */
const airSpeed = (g) => (g ? (g.rpm ?? 700) : 700) / 900;
const flowOf = (g) => g.flow || Pc3d.usualFlow(wallOf(g));
function airNote() {
  const about = L(
    "Es un dibujo de por dónde pasa el aire según el sentido y las RPM de cada ventilador, no una simulación. Se calienta al pasar junto al procesador y la placa de video, según lo que gastan ahora.",
    "It is a drawing of where the air goes by the direction and the RPM of each fan, not a simulation. It warms up beside the processor and the video card, by what they use right now.",
  );
  const blown = { in: 0, out: 0 },
    inPlace = {};
  for (const g of scene.groups ?? [])
    if (g.place !== "pump" && wallOf(g) !== "cooler") {
      const wall = wallOf(g),
        way = flowOf(g),
        spots = scene.layout.spots[wall] - (inPlace[wall] ?? 0),
        count = Math.min(g.count, spots); // the second fan of a radiator pushes the same air
      inPlace[wall] = (inPlace[wall] ?? 0) + count;
      blown[way] += count * (g.rpm ?? 700);
    }
  if (!blown.in && !blown.out) return about;
  const share = blown.in / Math.max(blown.out, 1);
  return `${share > 1.15 ? L("Entra más aire del que sale: el polvo entra casi solo por los filtros.", "More air comes in than goes out: dust comes in almost only through the filters.") : share < 0.87 ? L("Sale más aire del que entra: el resto entra por las rendijas, con polvo.", "More air goes out than comes in: the rest comes in through the gaps, with dust.") : L("Entra casi tanto aire como sale.", "Almost as much air comes in as goes out.")} ${about}`;
}
$("plan-air").setAttribute("aria-pressed", scene.air > 0);
$("plan-air").addEventListener("click", () => {
  const on = $("plan-air").getAttribute("aria-pressed") !== "true";
  $("plan-air").setAttribute("aria-pressed", on);
  localStorage.setItem("wattscope.air", on ? "on" : "");
  settle({ air: on ? 1 : 0 }, 600);
  if (on) takeApart(false);
  if (samples.length) renderScene(samples.at(-1));
});
/** The hand takes over from any movement of the point of view. */
const hold = () => {
  for (const key of ["yaw", "pitch", "zoom"]) delete scene.moving[key];
};

let drag = null,
  pinch = null;
const fingers = new Map();
/** What is under the pointer, or null. `pieces` narrows where to look. */
function pieceAt(e, pieces) {
  if (!scene.layout) return null;
  const r = plan.getBoundingClientRect(),
    way = pc3d.ray((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  const p = pc3d.hit(
    pc3d.eye(),
    way,
    scene.apart,
    pieces ?? (scene.part ? scene.layout.pieces.filter(isMine) : undefined),
  );
  return p?.key || p?.place ? p : null;
}
const reach = () => {
  const [a, b] = [...fingers.values()];
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
};
plan.addEventListener("pointerdown", (e) => {
  if (e.button || !scene.layout) return;
  fingers.set(e.pointerId, [e.clientX, e.clientY]);
  if (fingers.size === 2) {
    pinch = { reach: reach(), zoom: scene.zoom };
    hold();
  }
  if (!drag) drag = { id: e.pointerId, x: e.clientX, y: e.clientY, yaw: scene.yaw, pitch: scene.pitch, moved: false };
});
plan.addEventListener("pointermove", (e) => {
  if (!drag) {
    if (e.pointerType !== "mouse") return;
    const origin = view.getBoundingClientRect(),
      was = scene.hover;
    scene.pointer = [e.clientX - origin.left, e.clientY - origin.top];
    scene.hover = scene.building || scene.photo ? null : pieceAt(e);
    if (scene.building) plan.style.cursor = pieceAt(e, builderSpots()) ? "pointer" : "";
    else plan.style.cursor = scene.hover ? "pointer" : "";
    point(scene.hover?.key ?? null);
    return scene.hover || was ? renderTip() : undefined;
  }
  if (!fingers.has(e.pointerId)) return;
  fingers.set(e.pointerId, [e.clientX, e.clientY]);
  if (pinch && fingers.size === 2) {
    drag.moved = true;
    return turn(scene.yaw, scene.pitch, (pinch.zoom * reach()) / pinch.reach);
  }
  if (e.pointerId !== drag.id || pinch) return;
  const dx = e.clientX - drag.x,
    dy = e.clientY - drag.y;
  if (!drag.moved) {
    if (Math.hypot(dx, dy) < 5) return;
    drag.moved = true;
    hold();
    scene.hover = null;
    plan.setPointerCapture(e.pointerId);
    view.classList.add("turning");
    renderTip();
  }
  turn(drag.yaw - dx * 0.008, drag.pitch + dy * 0.008);
});
const release = (e) => {
  fingers.delete(e.pointerId);
  if (!fingers.size) pinch = null;
  if (e.pointerId !== drag?.id) return;
  if (e.type === "pointerup" && !drag.moved) {
    if (scene.building) toggleFan(pieceAt(e, builderSpots()));
    else if (!scene.photo && !scene.part) {
      const p = pieceAt(e);
      if (tabs.has(p?.key)) choosePart(p.key, p.i);
    }
  }
  drag = null;
  view.classList.remove("turning");
};
plan.addEventListener("pointerup", release);
plan.addEventListener("pointercancel", release);
plan.addEventListener("pointerleave", () => {
  if (!drag) {
    scene.hover = null;
    point(null);
    renderTip();
  }
});
// The wheel moves the page, as everywhere. With Ctrl, or pinching a touchpad, it zooms.
plan.addEventListener(
  "wheel",
  (e) => {
    if (!e.ctrlKey || !scene.layout) return;
    e.preventDefault();
    hold();
    turn(scene.yaw, scene.pitch, scene.zoom * Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.002)));
  },
  { passive: false },
);
plan.addEventListener("keydown", (e) => {
  const [dx = 0, dy = 0, zoom = 1] =
    { ArrowLeft: [1], ArrowRight: [-1], ArrowUp: [0, -1], ArrowDown: [0, 1], "+": [0, 0, 1.15], "-": [0, 0, 1 / 1.15] }[
      e.key
    ] ?? [];
  if ((!dx && !dy && zoom === 1) || !scene.layout) return;
  e.preventDefault();
  hold();
  turn(scene.yaw + dx * 0.12, scene.pitch + dy * 0.12, scene.zoom * zoom);
});
for (const [id, factor] of [
  ["plan-near", 1.3],
  ["plan-far", 1 / 1.3],
])
  $(id).addEventListener("click", () => {
    if (scene.layout) settle({ zoom: Math.min(Math.max(scene.zoom * factor, ZOOM[0]), ZOOM[1]) }, 250);
  });
$("plan-home").addEventListener("click", () => {
  const [yaw, pitch] = scene.part ? lookOf(scene.part) : scene.layout.home,
    whole = 2 * Math.PI;
  scene.yaw -= Math.round((scene.yaw - yaw) / whole) * whole; // by the shortest way
  settle({ yaw, pitch, zoom: 1 });
  plan.focus({ preventScroll: true });
});
function takeApart(open) {
  $("plan-apart").setAttribute("aria-pressed", open);
  settle({ apart: open ? 1 : 0 }, 1000);
}
$("plan-apart").addEventListener("click", (e) => takeApart(e.currentTarget.getAttribute("aria-pressed") !== "true"));
$("paint").querySelector(`[value="${paint}"]`).checked = true;
$("paint").addEventListener("change", (e) => {
  paint = e.target.value;
  localStorage.setItem("wattscope.paint", paint);
  view.closest(".bench").dataset.paint = paint;
  scene.tones = null; // each scale has its own colours
  if (meta && samples.length) renderScene(samples.at(-1));
});
new ResizeObserver(animate).observe(view);

// The pieces come together the first time the drawing shows.
const assemble = () => {
  if (!scene.layout || !scene.seen || scene.whole) return;
  scene.whole = true;
  settle({ apart: 0 }, 1500);
  setTimeout(
    () => {
      if (!gone) turnOn();
    },
    reducedMotion.matches ? 0 : 900,
  );
};
new IntersectionObserver(
  ([entry]) => {
    scene.seen ||= entry.isIntersecting;
    assemble();
    animate();
  },
  { threshold: 0.3 },
).observe(view);

/* ---------- a photo of it ---------- */
// The same drawing with more detail, cut to a shape, on a background and with its name if wanted.
const SHAPES = { wide: 16 / 9, square: 1, tall: 4 / 5 },
  SHARP = 2400; // pixels of its long side
let shot = { shape: "wide", back: "relief", named: true };
/** Where the photo is cut from, in the units of the drawing. */
function frameOfPhoto({ w, h }) {
  const ratio = SHAPES[shot.shape],
    room = [w - 32, h - (narrow.matches ? 32 : 104)],
    wide = Math.min(room[0], room[1] * ratio),
    high = wide / ratio,
    l = (w - wide) / 2;
  return { l, t: 16, r: l + wide, b: 16 + high };
}
function renderFrame() {
  if (!scene.photo) return;
  const { l, t, r, b } = frameOfPhoto(rectOf(plan)),
    style = $("frame").style;
  Object.assign(style, {
    left: `${l / 16}rem`,
    top: `${t / 16}rem`,
    width: `${(r - l) / 16}rem`,
    height: `${(b - t) / 16}rem`,
  });
  $("frame").dataset.back = shot.back;
  view.dataset.back = shot.back;
  setText($("frame").firstElementChild, shot.named ? photoTitle().join("\n") : "");
}
const photoTitle = () => {
  const s = samples.at(-1),
    said = wattsNow(s);
  return [plateTitle(), said && (s.measured ? L(`${said} medidos`, `${said} measured`) : said)];
};
function takePhoto() {
  const size = rectOf(plan),
    { l, t, r, b } = frameOfPhoto(size),
    usual = Math.min(devicePixelRatio, 1.5),
    css = plan.clientWidth / size.w;
  const scale = Math.min(SHARP / Math.max(r - l, b - t) / css, 4096 / plan.clientWidth),
    paper = el("canvas", { width: Math.round((r - l) * css * scale), height: Math.round((b - t) * css * scale) }),
    pen = paper.getContext("2d"),
    k = scale * css;
  if (shot.back !== "none") {
    pen.fillStyle = toneOf("--paper");
    pen.fillRect(0, 0, paper.width, paper.height);
  }
  // Each one is copied right after it is drawn: the browser forgets it later.
  if (shot.back === "relief") {
    relief.paint(0, scale);
    pen.drawImage($("relief"), -l * k, -t * k);
    relief.paint(0);
  }
  drawScene(0, scale / usual);
  pen.drawImage(plan, -l * k, -t * k);
  drawScene();
  if (shot.named) {
    const [name, watts] = photoTitle(),
      unit = Math.min(paper.width, paper.height) / 26,
      font = getComputedStyle(view).fontFamily;
    pen.fillStyle = shot.back === "none" ? "#8c979c" : toneOf("--ink"); // this grey reads on anything
    pen.textBaseline = "alphabetic";
    pen.font = `600 ${unit}px ${font}`;
    pen.fillText(name, unit * 1.2, paper.height - unit * 2.4);
    pen.font = `300 ${unit}px ${font}`;
    pen.fillText(watts, unit * 1.2, paper.height - unit * 1.1);
    pen.textAlign = "right";
    pen.globalAlpha = 0.7;
    pen.fillText("wattscope", paper.width - unit * 1.2, paper.height - unit * 1.1);
  }
  return new Promise((resolve) => paper.toBlob(resolve, "image/png"));
}
function openPhoto(open) {
  if (!scene.layout || scene.building) return;
  scene.photo = open;
  point(null);
  view.classList.toggle("photo", open);
  $("photo-box").hidden = $("frame").hidden = !open;
  $("plan-photo").setAttribute("aria-pressed", open);
  delete view.dataset.back;
  setText($("photo-say"), "");
  renderFrame();
  scene.seenFrom = "";
  animate();
}
$("plan-photo").addEventListener("click", () => openPhoto(!scene.photo));
$("photo-box").addEventListener("change", (e) => {
  if (e.target.name === "shape") shot.shape = e.target.value;
  else if (e.target.name === "back") shot.back = e.target.value;
  else shot.named = e.target.checked;
  renderFrame();
  animate();
});
$("photo-save").addEventListener("click", async () => {
  saveFile(`wattscope ${plateTitle()}.png`, await takePhoto());
  setText($("photo-say"), L("Guardada en tus descargas.", "Saved in your downloads."));
});
$("photo-copy").addEventListener("click", async () => {
  const done = await copyImage(takePhoto());
  setText(
    $("photo-say"),
    done
      ? L("Copiada: ya la podés pegar.", "Copied: you can paste it now.")
      : L(
          "Este navegador no dejó copiarla. Guardala como archivo.",
          "This browser did not let it be copied. Save it as a file.",
        ),
  );
});
new ResizeObserver(renderFrame).observe(view);

/* ---------- building it ---------- */
// What Windows cannot see is chosen on the drawing: it shows right away and is saved a moment later.
const builder = $("builder");
let unsaved = null,
  unsavedTimer = 0,
  builderSay = "",
  builderDrawn = "";
/** `wrong`: what to do with the reason if it cannot be saved, for whoever asks from somewhere else. */
function choose(
  values,
  wrong = (reason) => {
    builderSay = reason;
  },
) {
  unsaved = { ...unsaved, ...values };
  Object.assign(meta.config, values);
  clearTimeout(unsavedTimer);
  unsavedTimer = setTimeout(async () => {
    const sent = unsaved,
      failed = await saveConfig(sent).then(() => "", reasonOf);
    if (failed) wrong(failed);
    else if (unsaved === sent) unsaved = null;
    if (scene.building) renderBuilder(samples.at(-1));
  }, 500);
  render();
}
/** Where a group hangs in the case that is chosen now. */
function wallOf(g) {
  const { cooler, radiator } = meta.config,
    box = meta.config.case || "mid";
  return g.place !== "cooler"
    ? Pc3d.placeIn(box, g.place)
    : cooler === "water"
      ? Pc3d.radiatorIn(Pc3d.shape(box, caseSize()), radiator || "top")
      : "cooler";
}
/** Changes the fans of a header, `change` gets its groups and returns the new ones. The ones that nobody touched stay as they were. */
function setFans(header, change) {
  const all = fanGroups(samples.at(-1)),
    own = all.filter((g) => g.header === header).map((g) => ({ ...g, lights: isLit(g) }));
  const kept = all.filter((g) => g.header !== header && g.said);
  choose({ fans: writeFans([...kept, ...change(own)]) });
}
const fansAt = (groups, place) =>
  groups.reduce((sum, g) => sum + (g.place !== "pump" && wallOf(g) === place ? g.count : 0), 0);
function addFan(header, place, step) {
  const s = samples.at(-1),
    all = fanGroups(s),
    own = all.filter((g) => g.header === header),
    here = own.find((g) => wallOf(g) === place);
  const there = fansAt(all, place);
  builderSay = "";
  if (step > 0 && there >= (scene.layout.room[place] ?? 0))
    builderSay = L("Ahí no entra otro.", "There is no room for another one there.");
  else if (step > 0 && own.some((g) => g.place === "pump"))
    builderSay = L("Ese conector es el de la bomba.", "That header is the one of the pump.");
  else if (step < 0 && !here) return;
  else if (step < 0 && here.rpm && countFans(own) === 1)
    builderSay = L(
      `${header} hace girar al menos uno. Ponelo primero en otro lugar.`,
      `${header} spins at least one. Put it somewhere else first.`,
    );
  if (builderSay) return renderBuilder(s);
  setFans(header, (groups) => {
    const g = groups.find((x) => wallOf(x) === place);
    if (g) g.count = Math.min(g.count + step, 12);
    else
      groups.push({
        header,
        place,
        count: 1,
        lights: groups[0]?.lights ?? meta.config.lights !== "off",
        colour: groups[0]?.colour,
        label: groups[0]?.label,
      });
    return groups.filter((x) => x.count > 0);
  });
}
/** Only the fans and the free places, so that a click goes through the rest. */
const builderSpots = () => [...scene.layout.free, ...scene.layout.pieces.filter((p) => p.key === "fans" && !p.unknown)];
function toggleFan(p) {
  if (p?.key) {
    scene.header = scene.groups[p.i].header;
    addFan(scene.header, p.place, -1);
  } else if (p) addFan(scene.header, p.place, 1);
}
/** Where the automatic shape of the card comes from. */
function autoCard() {
  const { maker, watts } = meta.cards?.[0] ?? {},
    name = `${shortName(meta.gpus[0])}${maker ? ` ${L("de", "by")} ${maker}` : ""}`;
  return watts
    ? L(
        `Auto usa lo más común para una placa de ${nf0.format(watts)} W, como tu ${name}.`,
        `Auto uses what is usual for a card of ${nf0.format(watts)} W, like your ${name}.`,
      )
    : L(`Auto usa lo más común para una ${name}.`, `Auto uses what is usual for a ${name}.`);
}
function renderBuilder(s) {
  const { config } = meta,
    box = config.case || "mid",
    water = config.cooler === "water",
    groups = fanGroups(s),
    room = scene.layout.room;
  const headers = [...new Set([...groups.map((g) => g.header), ""])];
  if (!headers.includes(scene.header)) scene.header = groups.find((g) => g.place !== "pump")?.header ?? "";
  const own = groups.filter((g) => g.header === scene.header),
    pump = own.some((g) => g.place === "pump"),
    count = countFans(own);
  const lights = config.lights === "off" ? "off" : config.lights ? "#" : "";
  // While a colour is being chosen nothing here changes, or its window would close.
  const now = JSON.stringify([
    { ...config, lights, fans: config.fans?.replace(/#[\da-f]{6}/gi, "#") },
    scene.header,
    headers,
    own.map((g) => g.count),
    room,
    builderSay,
  ]);
  if (now === builderDrawn) return;
  builderDrawn = now;
  const focused = document.activeElement?.closest?.("#builder") && document.activeElement.dataset.act,
    top = builder.scrollTop;
  const act = (node, name) => {
    node.dataset.act = name;
    return node;
  };
  const pick = (key, title, options, chosen) =>
    el(
      "fieldset",
      { className: "pick" },
      el("legend", {}, title),
      el(
        "div",
        { className: "choice" },
        ...options.map(([value, name]) => {
          const input = act(
            el("input", { type: "radio", name: `build-${key}`, checked: value === chosen }),
            `${key}-${value}`,
          );
          input.addEventListener("change", () => {
            builderSay = "";
            choose({ [key]: value === "#" ? "#2fa8ff" : value });
          });
          return el("label", {}, input, el("span", {}, name));
        }),
      ),
    );
  const button = (name, label, text, disabled, run) => {
    const b = act(el("button", { type: "button", ariaLabel: label, disabled }, text), name);
    b.addEventListener("click", run);
    return b;
  };
  const check = (name, text, checked, run) => {
    const input = act(el("input", { type: "checkbox", checked }), name);
    input.addEventListener("change", () => run(input.checked));
    return el("label", { className: "check" }, input, text);
  };

  const select = act(
    el(
      "select",
      {},
      ...headers.map((header) => {
        const g = groups.filter((x) => x.header === header),
          rpm = g[0]?.rpm,
          n = countFans(g);
        return el(
          "option",
          { value: header, selected: header === scene.header },
          `${header || L("Sin conector", "No header")}${rpm ? `, ${nf0.format(rpm)} RPM` : ""}${g.some((x) => x.place === "pump") ? L(", la bomba", ", the pump") : n ? ` (${n})` : ""}`,
        );
      }),
    ),
    "header",
  );
  select.addEventListener("change", () => {
    scene.header = select.value;
    builderSay = "";
    renderBuilder(samples.at(-1));
    animate();
  });
  /** Which way the ones of a wall blow. */
  const turnAround = (place, name) => {
    const here = own.find((g) => wallOf(g) === place),
      out = flowOf(here) === "out",
      other = out ? "in" : "out";
    const b = button(
      `flow-${place}`,
      `${name}: ${out ? L("saca aire. Darlo vuelta", "takes air out. Turn it around") : L("mete aire. Darlo vuelta", "brings air in. Turn it around")}`,
      out ? L("Saca aire", "Takes air out") : L("Mete aire", "Brings air in"),
      false,
      () =>
        setFans(scene.header, (list) =>
          list.map((g) => (wallOf(g) === place ? { ...g, flow: other === Pc3d.usualFlow(place) ? "" : other } : g)),
        ),
    );
    b.className = "flow";
    b.dataset.way = out ? "out" : "in";
    return b;
  };
  const places = Object.keys(room).map((place) => {
    const mine = fansAt(own, place),
      name = capital(WHERE[place]);
    const total = fansAt(groups, place);
    return el(
      "div",
      { className: "step" },
      el(
        "span",
        {},
        name,
        el(
          "small",
          {},
          L(`${Math.min(total, room[place])} de ${room[place]}`, `${Math.min(total, room[place])} of ${room[place]}`),
          ...(mine && place !== "cooler" ? [turnAround(place, name)] : []),
        ),
      ),
      button(`less-${place}`, `${L("Quitar", "Remove")}, ${name}`, "−", !mine, () => addFan(scene.header, place, -1)),
      el("b", {}, String(mine)),
      button(`more-${place}`, `${L("Agregar", "Add")}, ${name}`, "+", total >= room[place], () =>
        addFan(scene.header, place, 1),
      ),
    );
  });
  const colour = act(
    el("input", {
      type: "color",
      value: lights === "#" ? config.lights : "#2fa8ff",
      ariaLabel: L("Color de las luces", "Colour of the lights"),
    }),
    "colour",
  );
  colour.addEventListener("input", () => choose({ lights: colour.value }));
  // The lights of this header: as the rest of the PC, or in a colour of their own.
  const lit = own.some(isLit),
    tinted = own.find((g) => g.colour)?.colour,
    tint = act(
      el("input", {
        type: "color",
        value: tinted || "#2fa8ff",
        ariaLabel: L("Color de las luces de este conector", "Colour of the lights of this header"),
      }),
      "own-colour",
    );
  const dye = (value) => setFans(scene.header, (list) => list.map((g) => ({ ...g, colour: value })));
  tint.addEventListener("input", () => dye(tint.value));
  // What their label says: the same for all the ones of a header, which are usually equal.
  const written = own.find((g) => g.label?.some(Boolean))?.label ?? ["", "", ""];
  const labels = [
    [L("Motor (A)", "Motor (A)"), 5, 0.01],
    [L("RPM máx.", "Max. RPM"), 20000, 1],
    ...(lit ? [[L("Luces (A)", "Lights (A)"), 5, 0.01]] : []),
  ].map(([text, max, step], k) => {
    const input = act(
      el("input", { type: "number", min: step, max, step, inputMode: "decimal", value: written[k] }),
      `label-${k}`,
    );
    input.addEventListener("change", () => {
      if (input.validity.valid)
        setFans(scene.header, (list) =>
          list.map((g) => ({ ...g, label: [0, 1, 2].map((i) => (i === k ? input.value : (g.label?.[i] ?? ""))) })),
        );
    });
    return el("label", { className: "field" }, el("span", {}, text), input);
  });
  const cards = meta.gpus.length;
  const model = act(
    el("input", {
      type: "text",
      maxLength: 60,
      value: config.case_name ?? "",
      autocomplete: "off",
      spellcheck: false,
      placeholder: L("Lian Li O11, NZXT H5…", "Lian Li O11, NZXT H5…"),
    }),
    "model",
  );
  model.setAttribute("list", "case-models");
  model.addEventListener("change", () => {
    const name = model.value.trim(),
      [kind] = modelOf(name) ?? [];
    builderSay =
      kind != null
        ? modelOf(name)[1]
          ? L(
              "Listo: el dibujo toma su forma y sus medidas. Los ventiladores los ponés vos.",
              "Done: the drawing takes its shape and what it measures. You put the fans.",
            )
          : L(
              "Listo: el dibujo toma su forma. Los ventiladores los ponés vos.",
              "Done: the drawing takes its shape. You put the fans.",
            )
        : name
          ? L(
              "Ese no está en la lista: queda el nombre, y la forma la elegís abajo.",
              "That one is not on the list: the name stays, and you choose the shape below.",
            )
          : "";
    choose({ case_name: name, ...(kind != null ? { case: kind } : {}) });
  });
  const size = caseSize(),
    larger = size && Pc3d.shape(box, size).outside.some((mm, k) => mm > size[k] + 15);
  const long = act(
    el("input", {
      type: "number",
      min: 150,
      max: 400,
      step: 1,
      inputMode: "numeric",
      placeholder: cardShape(0).long ?? "Auto",
      value: config.card_long ?? "",
    }),
    "long",
  );
  long.addEventListener("change", () => {
    if (long.validity.valid) choose({ card_long: long.value });
  });
  builder.replaceChildren(
    el(
      "label",
      { className: "field" },
      el("span", {}, L("Modelo del gabinete, si lo sabés", "Model of the case, if you know it")),
      model,
    ),
    ...(size
      ? [
          el(
            "p",
            { className: "aside" },
            `${sizeText(size)}, ${L("de profundidad, alto y ancho, según su fabricante.", "in depth, height and width, as its maker says.")}${larger ? L(" El dibujo es un poco más grande, para que entren las partes.", " The drawing is somewhat bigger, so that the parts fit.") : ""}`,
          ),
        ]
      : []),
    pick(
      "case",
      L("Gabinete", "Case"),
      [
        ["", "Mid tower"],
        ["full", "Full tower"],
        ["dual", L("Pecera", "Fish tank")],
        ["mini", L("Chico", "Small")],
      ],
      config.case,
    ),
    ...(box === "mini"
      ? [
          el(
            "p",
            { className: "aside" },
            L(
              "En el chico entra una placa madre Mini-ITX y una sola placa de video, acostada.",
              "In the small one there is room for a Mini-ITX motherboard and a single video card, lying down.",
            ),
          ),
        ]
      : [
          pick(
            "board",
            L("Placa madre", "Motherboard"),
            [
              ["itx", "Mini-ITX"],
              ["matx", "Micro-ATX"],
              ["atx", "ATX"],
            ],
            boardSize(),
          ),
        ]),
    pick(
      "cooler",
      L("Cooler del procesador", "Processor cooler"),
      [
        ["", L("De aire", "Air")],
        ["water", L("Líquida", "Liquid")],
      ],
      config.cooler,
    ),
    ...(water
      ? [
          pick(
            "radiator",
            L("Su radiador", "Its radiator"),
            scene.layout.radiators.map((place) => [
              place,
              place === "side" ? L("Costado", "Side") : capital(WHERE[place]),
            ]),
            wallOf({ place: "cooler" }),
          ),
        ]
      : []),
    ...(cards
      ? [
          pick(
            "card_fans",
            L("Ventiladores de la placa de video", "Fans of the video card"),
            [
              ["", "Auto"],
              ["1", "1"],
              ["2", "2"],
              ["3", "3"],
            ],
            config.card_fans,
          ),
          pick(
            "slots",
            L("Su grosor, en ranuras", "How thick it is, in slots"),
            [
              ["", "Auto"],
              ["2", "2"],
              ["3", "3"],
              ["4", "4"],
            ],
            config.slots,
          ),
          el(
            "label",
            { className: "field" },
            el("span", {}, L("Su largo en milímetros, si lo sabés", "How long it is in millimetres, if you know it")),
            long,
          ),
          ...(config.card_fans && config.slots ? [] : [el("p", { className: "aside" }, autoCard())]),
          pick(
            "card_lights",
            L("Luces de la placa de video", "Lights of the video card"),
            [
              ["", L("Borde", "Edge")],
              ["fans", L("Borde y ventiladores", "Edge and fans")],
              ["off", L("No tiene", "None")],
            ],
            config.card_lights,
          ),
        ]
      : []),
    ...(scene.layout.stands
      ? [
          pick(
            "card",
            L("Posición de la placa de video", "Position of the video card"),
            [
              ["", L("Acostada", "Lying down")],
              ["upright", L("Parada, mirando al vidrio", "Upright, facing the glass")],
            ],
            config.card,
          ),
        ]
      : []),
    el(
      "fieldset",
      { className: "pick" },
      el("legend", {}, L("Ventiladores", "Fans")),
      el(
        "label",
        { className: "field" },
        el("span", {}, L("Conector de la placa madre", "Header of the motherboard")),
        select,
      ),
      ...(water || pump
        ? [
            check("pump", L("Ahí va la bomba, no ventiladores", "The pump is there, not fans"), pump, (on) =>
              setFans(scene.header, () => [
                { header: scene.header, count: 1, place: on ? "pump" : "front", lights: false },
              ]),
            ),
          ]
        : []),
      ...(pump ? [] : places),
      ...(count
        ? [
            check("lit", L("Tienen luces", "They have lights"), lit, (on) =>
              setFans(scene.header, (list) => list.map((g) => ({ ...g, lights: on }))),
            ),
            ...(lit
              ? [
                  el(
                    "div",
                    { className: "check" },
                    check("own", L("De un color propio", "In a colour of their own"), !!tinted, (on) =>
                      dye(on ? tint.value : ""),
                    ),
                    ...(tinted ? [tint] : []),
                  ),
                ]
              : []),
            el(
              "p",
              { className: "aside" },
              L(
                "Lo que dice su etiqueta, si la tenés a mano: el motor va a 12 V y las luces a 5 V. Con eso el margen se achica.",
                "What their label says, if you have it at hand: the motor goes at 12 V and the lights at 5 V. With that the margin gets smaller.",
              ),
            ),
            el("div", { className: "fields labels" }, ...labels),
          ]
        : []),
    ),
    pick(
      "skin",
      L("Color del gabinete", "Colour of the case"),
      [
        ["", L("Negro", "Black")],
        ["white", L("Blanco", "White")],
      ],
      config.skin,
    ),
    pick(
      "lights",
      L("Luces", "Lights"),
      [
        ["", L("Arcoíris", "Rainbow")],
        ["#", L("Un color", "One colour")],
        ["off", L("Apagadas", "Off")],
      ],
      lights,
    ),
    ...(lights === "#" ? [el("label", { className: "check" }, colour, L("Elegir el color", "Choose the colour"))] : []),
    check(
      "strips",
      L("Tiras de luces en los bordes del vidrio", "Light strips along the edges of the glass"),
      config.strips === "on",
      (on) => choose({ strips: on ? "on" : "" }),
    ),
  );
  const { missing } = scene.layout;
  setText(
    $("builder-say"),
    builderSay ||
      (missing
        ? L(
            `${missing} no entran en este gabinete: no se dibujan, pero se cuentan.`,
            `${missing} do not fit in this case: they are not drawn, but they count.`,
          )
        : pc3d
          ? L(
              "Tocá un lugar libre para poner un ventilador de ese conector, o uno puesto para sacarlo.",
              "Click a free place to put a fan of that header, or one that is there to take it out.",
            )
          : ""),
  );
  builder.scrollTop = top;
  if (focused) builder.querySelector(`[data-act="${focused}"]`)?.focus({ preventScroll: true });
}
function openBuilder(open) {
  if (!scene.layout || !samples.length) return;
  if (scene.photo) openPhoto(false);
  if (open && lonePart) leaveByHand();
  scene.building = open;
  builderSay = builderDrawn = "";
  view.classList.toggle("building", open);
  $("plan-build").setAttribute("aria-pressed", open);
  setText($("plan-build"), open ? L("Listo", "Done") : L("Armar", "Build"));
  $("plan-apart").disabled = open;
  $("builder-box").hidden = !open;
  point(null);
  if (open) takeApart(false);
  render();
}
$("plan-build").addEventListener("click", () => openBuilder(!scene.building));
$("build-go").addEventListener("click", () => {
  window.history.pushState(null, "", "#inside"); // so that going back returns to Your PC
  goTo($("inside"));
  openBuilder(true);
});
