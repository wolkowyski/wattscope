/* ---------- the PC in three dimensions ---------- */
// pc.js decides where each part goes and draws it. What it draws, how it is painted and the hand
// that turns it are here.
const plan = $("plan"), view = $("view"), planTip = $("plan-tip");
const pc3d = Pc3d.start(plan);
view.classList.toggle("flat", !pc3d); // without WebGL the names and their figures take its place
const TILT = [-0.12, 1.35], ZOOM = [0.7, 2.6];
const scene = { layout: null, leaders: new Map(), spots: new Map(), apart: reducedMotion.matches ? 0 : 1, yaw: 0, pitch: 0, zoom: 1, time: 0, made: "", moving: {}, hover: null, hot: null, building: false, header: null };
const svg = (tag, attributes = {}, ...children) => {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attributes)) node.setAttribute(k, v);
  node.append(...children);
  return node;
};
const COLORS = { cpu: "--cpu", gpu: "--gpu", ram: "--ram", disks: "--others", fans: "--others", board: "--others", psu: "--others" };
const signOf = (key) => key.replace(/\d+$/, "");
const shortName = (name) => name.replace(/^(NVIDIA|AMD|Intel(\(R\))?)\s+/i, "").replace(/^(GeForce|Radeon)\s+(?=[RG]TX?|RX)/i, "");

/** What the user said, or what the name of the motherboard tells: makers mark the small ones with an M or an I. */
function boardSize() {
  const name = meta.board ?? "";
  return meta.config.board || (/\bITX\b|\d{3}[A-Z]{0,2}[ -]?I\b/i.test(name) && meta.ram.length < 3 ? "itx" : /\d{3}[A-Z]?M\b/i.test(name) ? "matx" : "atx");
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
/** Lays the PC out again when something in it changed. */
function buildScene(s) {
  const { config } = meta, groups = fanGroups(s), threads = detail?.cpu.threads.length ?? 0;
  const fans = groups.map((g) => ({ place: g.place, count: g.place === "pump" ? 0 : g.count, lit: isLit(g) }));
  const sample = ["cooler", "front", "rear"].map((place) => ({ place, count: 1, lit: config.lights !== "off", unknown: true }));
  const pc = {
    portable: meta.portable, box: config.case || "mid", board: boardSize(), water: config.cooler === "water", radiator: config.radiator || "top", white: config.skin === "white",
    ram: ramSlots(), gpus: meta.gpus.map(shortName), disks: meta.disks.map((d) => d.kind), psu: meta.psu ? `${nf0.format(meta.psu.watts)} W` : "",
    cores: Math.min(s.cores.length || threads, 64), fans: fans.length || meta.portable ? fans : sample, open: scene.building,
  };
  const made = JSON.stringify(pc);
  if (made === scene.made) return;
  const before = scene.layout?.home, layout = Pc3d.layout(pc);
  if (!before || (scene.yaw === before[0] && scene.pitch === before[1])) [scene.yaw, scene.pitch] = layout.home; // unless the user turned it
  Object.assign(scene, { layout, made, hover: null, seenFrom: "", fresh: true, spots: new Map() });
  pc3d?.build(layout);
}

/** The part of the drawing where the PC goes, free of names and choices, in fractions. */
function areaOf({ w: W, h: H }) {
  if (scene.building) return narrow.matches ? [0.03, 0.05, 0.97, 0.95] : [0.02, 0.06, 1 - 372 / W, 0.95];
  return narrow.matches ? [0.04, 0.05, 0.96, 0.95] : [244 / W, 34 / H, 1 - 244 / W, 1 - 34 / H];
}
let quality = 1, slow = 0; // it goes down on a PC or a phone that cannot keep up
function drawScene(seconds = 0) {
  const { layout } = scene, size = rectOf(plan);
  if (!pc3d || !layout || !size.w) return;
  scene.time += seconds;
  const k = seconds ? Math.min(seconds * 5, 1) : 1;
  scene.heating = false;
  for (const p of layout.pieces) {
    if (p.spins) p.turn = ((p.turn ?? 0) + (p.turns ?? 0) * seconds * 2 * Math.PI) % (2 * Math.PI);
    if (!p.goal) continue;
    p.heat = p.heat.map((v, i) => v + (p.goal[i] - v) * k);
    scene.heating ||= p.goal.some((v, i) => Math.abs(v - p.heat[i]) > 0.01);
  }
  const { lights } = meta.config, groups = scene.groups ?? [], tone = scene.building ? "--ink" : COLORS[signOf(scene.hot ?? "")] ?? "--ink";
  pc3d.draw({
    yaw: scene.yaw, pitch: scene.pitch, zoom: scene.zoom, apart: scene.apart, area: areaOf(size), time: scene.time, open: scene.building,
    lights: lights === "off" || !isReal() ? 0 : lights ? 1 : 2, dye: lights?.[0] === "#" ? lights : "#ffffff", tint: toneOf(tone),
    hot: (p) => scene.building ? p.key === "fans" && groups[p.i]?.header === scene.header : !!scene.hot && p.key === scene.hot,
  }, quality);
  const from = [scene.yaw, scene.pitch, scene.zoom, scene.apart, size.w, size.h, narrow.matches, tabs.layout].join();
  if (from !== scene.seenFrom) {
    scene.seenFrom = from;
    drawLeaders(size);
  } else if (from !== scene.plannedFrom) { // nothing moved since the last picture
    scene.plannedFrom = from;
    if (planLeaders(size)) scene.seenFrom = ""; // the names changed places: the lines have to follow them
    else drawLeaders(size);
  }
}
const toneOf = (name) => getComputedStyle(view).getPropertyValue(name).trim();

/* It draws while something moves: the fans, the lights, a hand or the colours. With another window
   in front, only when there is something new to show. */
let looping = false, drawnAt = 0;
const goesByItself = () => document.body.dataset.state === "live" && document.hasFocus() && !reducedMotion.matches && !trials.running;
function tick(now) {
  if (document.hidden || !onScreen.has("view")) { looping = false; return; }
  const busy = drag || scene.settling || scene.heating, going = busy || goesByItself(), passed = now - drawnAt;
  if (going && !busy && passed < 30) return requestAnimationFrame(tick); // 30 pictures per second are plenty for the fans
  if (going && !busy) slow = passed > 60 ? slow + 1 : 0;
  if (slow > 20) { quality = Math.max(quality * 0.75, 0.4); slow = 0; }
  drawnAt = now;
  drawScene(going ? Math.min(passed, 100) / 1000 : 0);
  if (going) requestAnimationFrame(tick);
  else looping = false;
}
function animate() {
  if (looping || !pc3d) return;
  looping = true;
  drawnAt = performance.now();
  requestAnimationFrame(tick);
}
addEventListener("focus", animate);
if (pc3d) pc3d.onback = () => { scene.made = ""; render(); }; // the driver restarted and took the pieces with it

/* Each name has a line to its part. While the drawing moves, the line follows a spot of the part;
   when it stops, all of them are planned together so that they cross as little as possible. */
const placeOf = ({ p, at }) => at.map((v, i) => v + p.away[i] * Pc3d.eased(scene.apart));
const isSeen = (key, spot) => { const eye = pc3d.eye(); return pc3d.hit(eye, placeOf(spot).map((v, i) => v - eye[i]), scene.apart)?.key === key; };
/** Where a line could end: the best spot of each piece of the part, its middle and near its edges. */
function spotsOf(key) {
  const pieces = scene.layout.pieces.filter((p) => p.key === key && !p.fades), main = pieces.filter((p) => p.pin);
  return (main.length ? main : pieces).flatMap((p) => {
    const [x, y, z, X, Y, Z] = pc3d.extent(p)[0] ?? [];
    return [...(p.pin ? [{ p, at: p.pin }] : []), ...(x == null ? [] : [[(x + X) / 2, (y + Y) / 2, Z + 0.4], [x + 14, (y + Y) / 2, Z + 0.4], [X - 14, (y + Y) / 2, Z + 0.4], [(x + X) / 2, Y - 8, Z + 0.4], [x - 0.4, (y + Y) / 2, Z - 12], [X + 0.4, (y + Y) / 2, Z - 12], [(x + X) / 2, y - 0.4, Z - 12], [(x + X) / 2, Y + 0.4, Z - 12]].map((at) => ({ p, at })))];
  });
}
/** A spot of the part that nothing covers, the same as before while it can be seen. */
function spotOf(key) {
  const last = scene.spots.get(key);
  if (last && isSeen(key, last)) return { at: placeOf(last), hidden: false };
  const spots = spotsOf(key), spot = spots.find((one) => isSeen(key, one));
  if (spot) scene.spots.set(key, spot);
  return spots.length ? { at: placeOf(spot ?? last ?? spots[0]), hidden: !spot } : null;
}
/** Where the line under a name ends, on the side of the drawing. */
function edgeOf(node, origin) {
  const r = rectOf(node), left = node.parentNode === $("tabs").firstElementChild;
  const out = left ? 14 : -14;
  return [(left ? r.r : r.l) - origin.l + out, r.b - origin.t - 0.5, out];
}
const cross = ([a, b], [c, d]) => {
  const side = (p, q, o) => Math.sign((q[0] - p[0]) * (o[1] - p[1]) - (q[1] - p[1]) * (o[0] - p[0]));
  return side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
};
/** Chooses the spot of each line and, on the first view, also which name goes where. Tells whether some name moved. */
function planLeaders({ w: W, h: H }) {
  if (narrow.matches || scene.building || !tabs.size) return false;
  const origin = rectOf(view), names = [...tabs.keys()], nodes = names.map((key) => tabs.get(key).node), slots = nodes.map((node) => edgeOf(node, origin));
  const CELL = 12, seen = new Map(), eye = pc3d.eye();
  /** Which part shows in that spot of the drawing. */
  const partAt = (x, y) => {
    const id = Math.round(x / CELL) * 1e4 + Math.round(y / CELL);
    if (!seen.has(id)) seen.set(id, pc3d.hit(eye, pc3d.ray(x / W, y / H), scene.apart)?.key ?? null);
    return seen.get(id);
  };
  const spots = names.map((key) => {
    const all = spotsOf(key), free = all.filter((spot) => isSeen(key, spot));
    return (free.length ? free : all.slice(0, 1)).map((spot) => { const [x, y] = pc3d.project(placeOf(spot)); return { spot, end: [x * W, y * H] }; });
  });
  /** The best way from a slot to a part: over as few other parts as possible, and short. */
  const ways = names.map((key, i) => slots.map((start) => spots[i].map(({ spot, end }) => {
    const length = Math.hypot(end[0] - start[0], end[1] - start[1]), steps = Math.floor(length / CELL);
    let cost = length / 200 + (spot.at === spot.p.pin ? 0 : 2) + (key === "fans" ? 0 : (spot.p.i ?? 0) * 1.5); // any fan is as good as another one
    for (let k = 1; k < steps; k++) {
      const other = partAt(start[0] + (end[0] - start[0]) * k / steps, start[1] + (end[1] - start[1]) * k / steps);
      if (other && other !== key) cost++;
    }
    return { spot, line: [start, end], cost };
  }).sort((a, b) => a.cost - b.cost).slice(0, 6)));
  /** Gives each part, in order, the way that crosses the fewest lines already chosen. */
  const choose = (order) => {
    const chosen = [];
    let total = 0;
    order.forEach((slot, i) => {
      const priced = ways[i][slot].map((way) => ({ way, cost: way.cost + chosen.reduce((sum, { line }) => sum + (cross(line, way.line) ? 12 : 0) + (Math.hypot(line[1][0] - way.line[1][0], line[1][1] - way.line[1][1]) < 26 ? 4 : 0), 0) }));
      const best = priced.reduce((a, b) => b.cost < a.cost ? b : a, { way: null, cost: Infinity });
      if (!best.way) return;
      chosen.push(best.way);
      total += best.cost;
    });
    return { chosen, total };
  };
  let order = names.map((_, i) => i), best = choose(order);
  const [yaw, pitch] = scene.layout.home, first = scene.yaw === yaw && scene.pitch === pitch && scene.zoom === 1 && scene.apart === 0;
  // Two names change places while that makes it better.
  for (let better = first; better;) {
    better = false;
    for (let i = 0; i < order.length; i++) for (let j = i + 1; j < order.length; j++) {
      const other = order.slice();
      [other[i], other[j]] = [other[j], other[i]];
      const plan = choose(other);
      if (plan.total < best.total - 0.5) { [order, best, better] = [other, plan, true]; }
    }
  }
  names.forEach((key, i) => { const way = best.chosen.find(({ spot }) => spot.p.key === key); if (way && spots[i].length) scene.spots.set(key, way.spot); });
  if (order.every((slot, i) => slot === i)) return false;
  const before = nodes.map((node) => node.getBoundingClientRect()), sides = [...$("tabs").children], held = nodes.map((node) => [sides.indexOf(node.parentNode), [...node.parentNode.children].indexOf(node)]), focused = document.activeElement;
  const placed = names.map((_, i) => ({ node: nodes[i], at: held[order[i]] }));
  sides.forEach((side, k) => side.replaceChildren(...placed.filter(({ at }) => at[0] === k).sort((a, b) => a.at[1] - b.at[1]).map(({ node }) => node)));
  if (nodes.includes(focused)) focused.focus({ preventScroll: true });
  localStorage.setItem("wattscope.names", JSON.stringify(sides.map((side) => [...side.children].map((node) => node.dataset.part))));
  if (reducedMotion.matches) return true;
  // The names slide to their new place, and the lines come back when they are there.
  const slides = nodes.map((node, i) => {
    const now = node.getBoundingClientRect();
    return node.animate([{ transform: `translate(${before[i].left - now.left}px, ${before[i].top - now.top}px)` }, { transform: "none" }], { duration: 350, easing: "ease-out" }).finished;
  });
  $("leaders").classList.add("waiting");
  Promise.all(slides).finally(() => { $("leaders").classList.remove("waiting"); scene.seenFrom = ""; animate(); });
  return true;
}
/** From the line under each name to its part, solid, dashed or dotted like the cables. */
function drawLeaders({ w: W, h: H }) {
  const origin = rectOf(view), wide = !narrow.matches && !scene.building;
  $("leaders").setAttribute("viewBox", `0 0 ${origin.w} ${origin.h}`);
  for (const [key, tab] of tabs) {
    let leader = scene.leaders.get(key);
    if (!leader) {
      leader = { line: svg("path"), end: svg("circle", { r: 3.5 }) };
      leader.node = svg("g", {}, leader.line, leader.end);
      leader.node.style.setProperty("--c", `var(${tab.color})`);
      $("leaders").append(leader.node);
      scene.leaders.set(key, leader);
    }
    const spot = spotOf(key);
    leader.node.style.display = spot && wide ? "" : "none";
    leader.at = null;
    if (!spot) continue;
    const [px, py] = pc3d.project(spot.at), [x, y] = leader.at = [px * W, py * H];
    const [from, line, out] = edgeOf(tab.node, origin);
    leader.line.setAttribute("d", `M${from - out} ${line}h${out}L${x.toFixed(1)} ${y.toFixed(1)}`);
    leader.end.setAttribute("cx", x.toFixed(1));
    leader.end.setAttribute("cy", y.toFixed(1));
    leader.node.classList.toggle("behind", spot.hidden);
  }
  for (const [key, leader] of scene.leaders) if (!tabs.has(key)) { leader.node.remove(); scene.leaders.delete(key); }
  raiseHills();
}
/** The relief behind the PC: a hill on each part, as high as the figure that its colour shows. */
function raiseHills() {
  scene.hills = [...scene.leaders].filter(([, leader]) => leader.at).map(([key, leader]) => [...leader.at, Math.min(scene.heat?.get(key) ?? 0, 1)]);
  if (reducedMotion.matches || !document.hasFocus()) relief.paint(0);
}

/* What is known of one piece: figures for the label, and values to paint it. */
const shared = (part, count) => ({ watts: part[0] == null ? null : part[0] / count, said: part[0] == null ? null : `≈ ${fmtRange(part.slice(3))}${count > 1 ? L(" entre todos", " among all") : ""}` });
const READINGS = {
  cpu: (i, s) => ({ name: meta.cpu ?? PART_NAMES.cpu, watts: s.cpu[0], use: detail?.cpu.use, temp: detail?.cpu.temp }),
  gpu: (i, s) => {
    const g = detail?.gpus[i];
    return { name: meta.gpus[i], watts: s.gpus[i]?.[0], use: g && busiest(g), temp: g?.temp, rpm: g?.rpm };
  },
  ram: (i, s) => {
    const ram = detail?.ram, [watts, temp] = ram?.modules[i] ?? [], m = meta.ram[i];
    return { name: `${ramName(m)}, ${slotName(m, i)}`, ...(watts == null ? shared(s.ram, meta.ram.length) : { watts }), use: ram && (ram.used / ram.total) * 100, temp };
  },
  disks: (i, s) => {
    const d = detail?.disks[i], disk = meta.disks[i];
    return { name: disk.name || disk.kind, ...shared(s.disks, meta.disks.length), use: s.busy[i] == null ? null : s.busy[i] * 100, temp: d?.temp };
  },
  fans: (i, s) => {
    const groups = fanGroups(s), g = groups[i];
    if (!g) return { name: L("Ventilador de ejemplo", "Sample fan"), hint: s.rpm.length ? "" : L("Con HWiNFO abierto, o poniéndolos en «Armar», se ven los tuyos.", "Open HWiNFO, or add them in “Build”, to see yours.") };
    const where = g.count > 1 ? `${g.count} ${WHERE[g.place]}` : capital(WHERE[g.place]);
    return { name: [g.header, where].filter(Boolean).join(", "), ...shared(s.fans, countFans(groups)), rpm: g.rpm };
  },
  board: (i, s) => ({ name: meta.board ?? L("Placa madre", "Motherboard"), ...shared(s.board, 1), temp: detail?.board.length ? Math.max(...detail.board.map((b) => b[1])) : null }),
  psu: (i, s) => ({
    name: psuTitle() ?? (meta.portable ? L("Cargador", "Charger") : PART_NAMES.psu), watts: s.loss && (s.loss[0] + s.loss[1]) / 2, said: s.loss && `≈ ${fmtRange(s.loss)} ${L("en calor", "as heat")}`,
    use: meta.psu && s.total ? ((s.total[0] + s.total[1]) / 2 / meta.psu.watts) * 100 : null,
  }),
  battery: () => ({ name: L("Batería", "Battery"), hint: L("wattscope todavía no lee cuánto entrega.", "wattscope does not read yet how much it delivers.") }),
};
const busiest = (g) => Math.max(0, ...g.engines.map((e) => e[1]));
/* Colour scales. The one for watts is a square root, so that 5 W can be told from nothing next to 300 W. */
const PAINTS = {
  watts: { marks: ["0 W", "75 W", "300 W"], of: (r) => r.watts == null ? null : Math.sqrt(r.watts / 300) },
  temp: { marks: ["20 °C", "60 °C", "100 °C"], of: (r) => r.temp == null ? null : (r.temp - 20) / 80 },
  use: { marks: ["0 %", "50 %", "100 %"], of: (r) => r.use == null ? null : r.use / 100 },
};
let paint = localStorage.getItem("wattscope.paint") ?? "real";
/** With its own colours and lights: they would spoil the ones of a scale. */
const isReal = () => paint === "real" || scene.building;
const UNPAINTED = [0, 0, 0, 0], NO_FIGURE = [0.05, 0.052, 0.054, 0.92];
/** From cold to warm in the first half of the scale, and to hot in the second. */
function heatOf(k) {
  if (k == null) return NO_FIGURE;
  const [cold, warm, glow] = scene.tones ??= ["--cold", "--warm", "--glow"].map((name) => Pc3d.linear(toneOf(name)));
  const t = Math.min(Math.max(k, 0) * 2, 1), u = Math.min(Math.max(k * 2 - 1, 0), 1);
  return [...cold.map((v, i) => (v + (warm[i] - v) * t) * (1 - u) + glow[i] * u), 0.88];
}

function renderScene(s) {
  buildScene(s);
  const real = isReal(), { marks, of } = PAINTS[paint === "real" ? "watts" : paint], topCore = Math.max(5, ...s.cores), threads = detail?.cpu.threads ?? [];
  $("scale").hidden = paint === "real";
  if (paint !== "real") $("scale").replaceChildren(el("i"), ...marks.map((m) => el("span", {}, m)), el("p", {}, L("En gris, lo que no tiene ese dato.", "In grey, what does not have that figure.")));
  scene.heat = new Map();
  scene.groups = fanGroups(s);
  const known = new Map();
  for (const p of scene.layout.pieces) {
    if (!READINGS[signOf(p.key ?? "")]) continue;
    const id = `${p.key} ${p.i ?? 0}`;
    if (!known.has(id)) known.set(id, READINGS[signOf(p.key)](p.i ?? 0, s));
    const r = known.get(id), k = p.unknown || p.key === "battery" ? null : of(r);
    scene.heat.set(p.key, Math.max(scene.heat.get(p.key) ?? 0, k ?? 0));
    if (p.spins) p.turns = (p.unknown ? 0 : r.rpm ?? 0) / 60 / SLOWED;
    p.goal = real ? UNPAINTED : heatOf(k);
    if (p.core != null && !real) {
      const each = threads.length / Math.max(s.cores.length || threads.length, 1), own = threads.slice(p.core * each, (p.core + 1) * each).map((x) => x[0]), temp = detail?.cpu.core_temps[p.core];
      p.goal = heatOf(paint === "watts" ? (s.cores.length ? s.cores[p.core] / topCore : null) : paint === "temp" ? (temp == null ? null : (temp - 20) / 80) : Math.max(0, ...own) / 100);
    }
    if (scene.fresh) p.heat = p.goal;
  }
  scene.fresh = false;
  const build = L("«Armar»", "“Build”");
  setText($("plan-note"), !pc3d ? L("Este navegador no puede dibujar la PC en tres dimensiones. Los datos de cada parte están igual.", "This browser cannot draw the PC in three dimensions. The figures of each part are here all the same.")
    : `${L("Arrastrá para girarla y elegí una parte para ver su detalle.", "Drag to turn it and choose a part to see its details.")} ${meta.portable
    ? L("Las partes son las tuyas; dónde está cada una, de ejemplo.", "The parts are yours; where each one is, an example.")
    : remote ? L("El gabinete y los ventiladores se eligen en la PC.", "The case and the fans are chosen on the PC.")
    : L(`Las partes son las que tiene tu PC. El gabinete, el cooler, las luces y los ventiladores los elegís en ${build}.`, `The parts are the ones in your PC. You choose the case, the cooler, the lights and the fans in ${build}.`)}`);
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
  planTip.style.display = p && s ? "block" : "none";
  if (!p || !s) return;
  const r = READINGS[signOf(p.key)](p.i ?? 0, s);
  const rows = [[L("Consumo", "Power"), r.said ?? (r.watts == null ? null : fmtW(r.watts))], [L("Uso", "Usage"), r.use == null ? null : pct(r.use)],
    [L("Temperatura", "Temperature"), r.temp == null ? null : celsius(r.temp)], [L("Velocidad", "Speed"), r.rpm ? `${nf0.format(r.rpm)} RPM` : null]].filter((x) => x[1]);
  planTip.replaceChildren(el("b", {}, r.name), ...rows.map(([k, v]) => el("div", {}, el("span", {}, k), el("span", {}, v))), ...(r.hint ? [r.hint] : []));
  const [x, y] = scene.pointer, room = view.clientWidth - planTip.offsetWidth - 8;
  planTip.style.left = `${Math.max(8, x + 18 > room ? x - planTip.offsetWidth - 18 : x + 18)}px`;
  planTip.style.top = `${Math.min(y + 14, view.clientHeight - planTip.offsetHeight - 8)}px`;
}

function turn(yaw, pitch, zoom = scene.zoom) {
  scene.yaw = yaw;
  scene.pitch = Math.min(Math.max(pitch, TILT[0]), TILT[1]);
  scene.zoom = Math.min(Math.max(zoom, ZOOM[0]), ZOOM[1]);
  const [y, p] = scene.layout.home;
  $("plan-home").disabled = scene.yaw === y && scene.pitch === p && scene.zoom === 1;
  animate();
}
/** Moves the pieces (`apart`) or the point of view (`yaw`, `pitch`, `zoom`) little by little. */
function settle(goal, ms = 700) {
  const start = performance.now(), keys = Object.keys(goal), from = Object.fromEntries(keys.map((k) => [k, scene[k]]));
  for (const key of keys) scene.moving[key] = goal;
  scene.settling = true;
  const step = () => {
    const mine = keys.filter((key) => scene.moving[key] === goal); // the rest, another movement took over
    const k = reducedMotion.matches ? 1 : Math.min((performance.now() - start) / ms, 1), e = "apart" in goal ? k : Pc3d.eased(k); // the pieces ease by themselves
    for (const key of mine) { scene[key] = from[key] + (goal[key] - from[key]) * e; if (k === 1) delete scene.moving[key]; }
    scene.settling = Object.values(scene.moving).some(Boolean);
    turn(scene.yaw, scene.pitch, scene.zoom);
    if (mine.length && k < 1) requestAnimationFrame(step);
  };
  step();
}
/** The hand takes over from any movement of the point of view. */
const hold = () => { for (const key of ["yaw", "pitch", "zoom"]) delete scene.moving[key]; };

let drag = null, pinch = null;
const fingers = new Map();
/** What is under the pointer, or null. `pieces` narrows where to look. */
function pieceAt(e, pieces) {
  if (!scene.layout) return null;
  const r = plan.getBoundingClientRect(), way = pc3d.ray((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  const p = pc3d.hit(pc3d.eye(), way, scene.apart, pieces);
  return p?.key || p?.place ? p : null;
}
const reach = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]); };
plan.addEventListener("pointerdown", (e) => {
  if (e.button || !scene.layout) return;
  fingers.set(e.pointerId, [e.clientX, e.clientY]);
  if (fingers.size === 2) { pinch = { reach: reach(), zoom: scene.zoom }; hold(); }
  if (!drag) drag = { id: e.pointerId, x: e.clientX, y: e.clientY, yaw: scene.yaw, pitch: scene.pitch, moved: false };
});
plan.addEventListener("pointermove", (e) => {
  if (!drag) {
    if (e.pointerType !== "mouse") return;
    const origin = view.getBoundingClientRect(), was = scene.hover;
    scene.pointer = [e.clientX - origin.left, e.clientY - origin.top];
    scene.hover = scene.building ? null : pieceAt(e);
    if (scene.building) plan.style.cursor = pieceAt(e, builderSpots()) ? "pointer" : "";
    else plan.style.cursor = scene.hover ? "pointer" : "";
    point(scene.hover?.key ?? null);
    return scene.hover || was ? renderTip() : undefined;
  }
  if (!fingers.has(e.pointerId)) return;
  fingers.set(e.pointerId, [e.clientX, e.clientY]);
  if (pinch && fingers.size === 2) { drag.moved = true; return turn(scene.yaw, scene.pitch, pinch.zoom * reach() / pinch.reach); }
  if (e.pointerId !== drag.id || pinch) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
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
    else { const p = pieceAt(e); if (tabs.has(p?.key)) openPanel(p.key, true); }
  }
  drag = null;
  view.classList.remove("turning");
};
plan.addEventListener("pointerup", release);
plan.addEventListener("pointercancel", release);
plan.addEventListener("pointerleave", () => { if (!drag) { scene.hover = null; point(null); renderTip(); } });
// The wheel moves the page, as everywhere. With Ctrl, or pinching a touchpad, it zooms.
plan.addEventListener("wheel", (e) => {
  if (!e.ctrlKey || !scene.layout) return;
  e.preventDefault();
  hold();
  turn(scene.yaw, scene.pitch, scene.zoom * Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.002)));
}, { passive: false });
plan.addEventListener("keydown", (e) => {
  const [dx = 0, dy = 0, zoom = 1] = { ArrowLeft: [1], ArrowRight: [-1], ArrowUp: [0, -1], ArrowDown: [0, 1], "+": [0, 0, 1.15], "-": [0, 0, 1 / 1.15] }[e.key] ?? [];
  if ((!dx && !dy && zoom === 1) || !scene.layout) return;
  e.preventDefault();
  hold();
  turn(scene.yaw + dx * 0.12, scene.pitch + dy * 0.12, scene.zoom * zoom);
});
for (const [id, factor] of [["plan-near", 1.3], ["plan-far", 1 / 1.3]]) $(id).addEventListener("click", () => { if (scene.layout) settle({ zoom: Math.min(Math.max(scene.zoom * factor, ZOOM[0]), ZOOM[1]) }, 250); });
$("plan-home").addEventListener("click", () => {
  const [yaw, pitch] = scene.layout.home, whole = 2 * Math.PI;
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
  if (meta && samples.length) renderScene(samples.at(-1));
});
new ResizeObserver(animate).observe(view);

// The pieces come together the first time the drawing shows.
const assemble = () => {
  if (!scene.layout || !scene.seen || scene.whole) return;
  scene.whole = true;
  settle({ apart: 0 }, 1500);
};
new IntersectionObserver(([entry]) => { scene.seen ||= entry.isIntersecting; assemble(); animate(); }, { threshold: 0.3 }).observe(view);

/* ---------- building it ---------- */
// What Windows cannot see is chosen on the drawing: it shows right away and is saved a moment later.
const builder = $("builder");
let unsaved = null, unsavedTimer = 0, builderSay = "", builderDrawn = "";
function choose(values) {
  unsaved = { ...unsaved, ...values };
  Object.assign(meta.config, values);
  clearTimeout(unsavedTimer);
  unsavedTimer = setTimeout(async () => {
    const sent = unsaved, failed = await saveConfig(meta.config).then(() => "", reasonOf);
    if (failed) builderSay = failed;
    else if (unsaved === sent) unsaved = null;
    if (samples.length) renderBuilder(samples.at(-1));
  }, 500);
  render();
}
/** Where a group hangs in the case that is chosen now. */
function wallOf(g) {
  const { cooler, radiator } = meta.config, box = meta.config.case || "mid";
  return g.place !== "cooler" ? Pc3d.placeIn(box, g.place) : cooler === "water" ? Pc3d.placeIn(box, radiator || "top") : "cooler";
}
/** Changes the fans of a header, `change` gets its groups and returns the new ones. The ones that nobody touched stay as they were. */
function setFans(header, change) {
  const all = fanGroups(samples.at(-1)), own = all.filter((g) => g.header === header).map((g) => ({ ...g, lights: isLit(g) }));
  const kept = all.filter((g) => g.header !== header && g.said);
  choose({ fans: [...kept, ...change(own)].map((g) => `${g.header}|${g.count}|${g.place}|${g.lights ? 1 : 0}`).join(";") });
}
function addFan(header, place, step) {
  const s = samples.at(-1), all = fanGroups(s), own = all.filter((g) => g.header === header), here = own.find((g) => wallOf(g) === place);
  const there = all.reduce((sum, g) => sum + (g.place !== "pump" && wallOf(g) === place ? g.count : 0), 0);
  builderSay = "";
  if (step > 0 && there >= (scene.layout.room[place] ?? 0)) builderSay = L("Ahí no entra otro.", "There is no room for another one there.");
  else if (step > 0 && own.some((g) => g.place === "pump")) builderSay = L("Ese conector es el de la bomba.", "That header is the one of the pump.");
  else if (step < 0 && !here) return;
  else if (step < 0 && here.rpm && countFans(own) === 1) builderSay = L(`${header} hace girar al menos uno. Ponelo primero en otro lugar.`, `${header} spins at least one. Put it somewhere else first.`);
  if (builderSay) return renderBuilder(s);
  setFans(header, (groups) => {
    const g = groups.find((x) => wallOf(x) === place);
    if (g) g.count = Math.min(g.count + step, 12);
    else groups.push({ header, place, count: 1, lights: groups[0]?.lights ?? meta.config.lights !== "off" });
    return groups.filter((x) => x.count > 0);
  });
}
/** Only the fans and the free places, so that a click goes through the rest. */
const builderSpots = () => [...scene.layout.free, ...scene.layout.pieces.filter((p) => p.key === "fans" && !p.unknown)];
function toggleFan(p) {
  if (p?.key) { scene.header = scene.groups[p.i].header; addFan(scene.header, p.place, -1); }
  else if (p) addFan(scene.header, p.place, 1);
}
function renderBuilder(s) {
  const { config } = meta, box = config.case || "mid", water = config.cooler === "water", groups = fanGroups(s), room = scene.layout.room;
  const headers = [...new Set([...groups.map((g) => g.header), ""])];
  if (!headers.includes(scene.header)) scene.header = groups.find((g) => g.place !== "pump")?.header ?? "";
  const own = groups.filter((g) => g.header === scene.header), pump = own.some((g) => g.place === "pump"), count = countFans(own);
  const lights = config.lights === "off" ? "off" : config.lights ? "#" : "";
  // While a colour is being chosen nothing here changes, or its window would close.
  const now = JSON.stringify([{ ...config, lights }, scene.header, headers, own.map((g) => g.count), room, builderSay]);
  if (now === builderDrawn) return;
  builderDrawn = now;
  const focused = document.activeElement?.closest?.("#builder") && document.activeElement.dataset.act, top = builder.scrollTop;
  const act = (node, name) => { node.dataset.act = name; return node; };
  const pick = (key, title, options, chosen) => el("fieldset", { className: "pick" }, el("legend", {}, title), el("div", { className: "choice" }, ...options.map(([value, name]) => {
    const input = act(el("input", { type: "radio", name: `build-${key}`, checked: value === chosen }), `${key}-${value}`);
    input.addEventListener("change", () => { builderSay = ""; choose({ [key]: value === "#" ? "#2fa8ff" : value }); });
    return el("label", {}, input, el("span", {}, name));
  })));
  const button = (name, label, text, disabled, run) => { const b = act(el("button", { type: "button", ariaLabel: label, disabled }, text), name); b.addEventListener("click", run); return b; };
  const check = (name, text, checked, run) => { const input = act(el("input", { type: "checkbox", checked }), name); input.addEventListener("change", () => run(input.checked)); return el("label", { className: "check" }, input, text); };

  const select = act(el("select", {}, ...headers.map((header) => {
    const g = groups.filter((x) => x.header === header), rpm = g[0]?.rpm, n = countFans(g);
    return el("option", { value: header, selected: header === scene.header }, `${header || L("Sin conector", "No header")}${rpm ? `, ${nf0.format(rpm)} RPM` : ""}${g.some((x) => x.place === "pump") ? L(", la bomba", ", the pump") : n ? ` (${n})` : ""}`);
  })), "header");
  select.addEventListener("change", () => { scene.header = select.value; builderSay = ""; renderBuilder(samples.at(-1)); animate(); });
  const places = Object.keys(room).map((place) => {
    const mine = own.filter((g) => g.place !== "pump" && wallOf(g) === place).reduce((sum, g) => sum + g.count, 0), name = capital(WHERE[place]);
    const total = groups.reduce((sum, g) => sum + (g.place !== "pump" && wallOf(g) === place ? g.count : 0), 0);
    return el("div", { className: "step" }, el("span", {}, name, el("small", {}, L(`${Math.min(total, room[place])} de ${room[place]}`, `${Math.min(total, room[place])} of ${room[place]}`))),
      button(`less-${place}`, `${L("Quitar", "Remove")}, ${name}`, "−", !mine, () => addFan(scene.header, place, -1)), el("b", {}, String(mine)),
      button(`more-${place}`, `${L("Agregar", "Add")}, ${name}`, "+", total >= room[place], () => addFan(scene.header, place, 1)));
  });
  const colour = act(el("input", { type: "color", value: lights === "#" ? config.lights : "#2fa8ff", ariaLabel: L("Color de las luces", "Colour of the lights") }), "colour");
  colour.addEventListener("input", () => choose({ lights: colour.value }));
  builder.replaceChildren(
    pick("case", L("Gabinete", "Case"), [["", "Mid tower"], ["full", "Full tower"], ["dual", L("Pecera", "Fish tank")]], config.case),
    pick("board", L("Placa madre", "Motherboard"), [["itx", "Mini-ITX"], ["matx", "Micro-ATX"], ["atx", "ATX"]], boardSize()),
    pick("cooler", L("Cooler del procesador", "Processor cooler"), [["", L("De aire", "Air")], ["water", L("Líquida", "Liquid")]], config.cooler),
    ...(water ? [pick("radiator", L("Su radiador", "Its radiator"), Pc3d.places(box).map((place) => [place, place === "side" ? L("Costado", "Side") : capital(WHERE[place])]), Pc3d.placeIn(box, config.radiator || "top"))] : []),
    el("fieldset", { className: "pick" }, el("legend", {}, L("Ventiladores", "Fans")),
      el("label", { className: "field" }, el("span", {}, L("Conector de la placa madre", "Header of the motherboard")), select),
      ...(water || pump ? [check("pump", L("Ahí va la bomba, no ventiladores", "The pump is there, not fans"), pump, (on) => setFans(scene.header, () => [{ header: scene.header, count: 1, place: on ? "pump" : "front", lights: false }]))] : []),
      ...(pump ? [] : places), ...(count ? [check("lit", L("Tienen luces", "They have lights"), own.some(isLit), (on) => setFans(scene.header, (list) => list.map((g) => ({ ...g, lights: on }))))] : [])),
    pick("skin", L("Color del gabinete", "Colour of the case"), [["", L("Negro", "Black")], ["white", L("Blanco", "White")]], config.skin),
    pick("lights", L("Luces", "Lights"), [["", L("Arcoíris", "Rainbow")], ["#", L("Un color", "One colour")], ["off", L("Apagadas", "Off")]], lights),
    ...(lights === "#" ? [el("label", { className: "check" }, colour, L("Elegir el color", "Choose the colour"))] : []),
  );
  const { missing } = scene.layout;
  setText($("builder-say"), builderSay || (missing ? L(`${missing} no entran en este gabinete: no se dibujan, pero se cuentan.`, `${missing} do not fit in this case: they are not drawn, but they count.`)
    : pc3d ? L("Tocá un lugar libre para poner un ventilador de ese conector, o uno puesto para sacarlo.", "Click a free place to put a fan of that header, or one that is there to take it out.") : ""));
  builder.scrollTop = top;
  if (focused) builder.querySelector(`[data-act="${focused}"]`)?.focus({ preventScroll: true });
}
function openBuilder(open) {
  if (!scene.layout || !samples.length) return;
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
