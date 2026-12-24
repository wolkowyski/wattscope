/* ---------- programs ---------- */
// What the PC uses with each program, only if the user turned it on. Two answers that never mix: the
// whole PC while a program was the window in use, which is measured, and an estimate of its own part.
const programsOn = () => !remote && meta?.config.programs === "on";
let programs = { key: "", at: 0, state: "loading", names: [], quietest: [], rows: [] },
  asked = "",
  picked = null,
  wholeList = false;
let countBy = localStorage.getItem("wattscope.programs") === "whole" ? "front" : "own";
$("programs-by").querySelector(`[value="${countBy}"]`).checked = true;
/** Asks for the ones of a period, and again from time to time while it goes on. */
async function takePrograms(from, to, current) {
  const key = `${from}-${to}`,
    fresh = programs.key === key && (Date.now() - programs.at < 15_000 || (programs.state === "ready" && !current));
  if (!programsOn() || asked === key || fresh) return;
  if (programs.key !== key) programs = { ...programs, key, at: 0, state: "loading", rows: [] };
  asked = key;
  try {
    const res = await fetch(`/programs?${key}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const answer = await res.json();
    if (programs.key === key) programs = { key, at: Date.now(), state: "ready", ...answer };
  } catch {
    if (programs.key === key && !programs.rows.length) programs = { ...programs, at: Date.now(), state: "failed" };
  }
  if (asked === key) asked = "";
  drawHistoryAgain();
  render();
}
/** The ones in front between two moments, from the one that was there the longest: `[name, seconds]`. */
function frontBetween(from, to) {
  const all = new Map();
  for (const [t, place, front] of programs.rows)
    if (front && t >= from && t < to) all.set(place, (all.get(place) ?? 0) + front);
  return [...all].sort(([, a], [, b]) => b - a).map(([place, seconds]) => [programs.names[place], seconds]);
}
const programName = (names, place) =>
  names[place][0] === "windows"
    ? L("Windows y su escritorio", "Windows and its desktop")
    : names[place][1] || names[place][0];

const PROGRAM_ROWS = 8;
const PROGRAM_HEADS = {
  front: [
    L("En uso", "In use"),
    L("Promedio de la PC", "Average of the PC"),
    L("Máximo de la PC", "Highest of the PC"),
    L("Energía", "Energy"),
    L("Costo", "Cost"),
  ],
  own: [
    L("Trabajó", "It worked"),
    L("Promedio", "Average"),
    L("Máximo", "Highest"),
    L("Energía", "Energy"),
    L("Costo", "Cost"),
  ],
};
function programRows() {
  const found = [...Ledger.byProgram(programs.rows, rates)].map(([place, one]) => ({
    ...one,
    exe: programs.names[place][0],
    name: programs.names[place][0] && programName(programs.names, place),
  }));
  const own = ({ own: [cpu, gpu] }) => cpu + gpu,
    priced = (cells) => (rates.price ? cells : cells.slice(0, -1));
  if (countBy === "front") {
    const list = found.filter(({ front }) => front >= 1).sort((a, b) => b.all.measured - a.all.measured);
    return list.map(({ exe, name, front, top, all }) => {
      const [energy, cost] = amountOf(all);
      return {
        exe,
        name,
        bars: [all.measured / list[0].all.measured],
        cells: priced([duration(front * 1000), averageOf(all, front * 1000), `${nf0.format(top)} W`, energy, cost]),
      };
    });
  }
  const list = found.filter((one) => one.exe && own(one) >= 0.05).sort((a, b) => own(b) - own(a)),
    rest = found.find(({ exe }) => !exe);
  const about = (w) => `≈ ${(w < 9.95 ? nf1 : nf0).format(w)} W`,
    timed = (one, text) => (one.exe && one.worked ? text() : "—"); // the first versions did not write down for how long
  const row = (one, bars) => ({
    exe: one.exe,
    name:
      one.name ||
      L(
        "Sin repartir: la PC en reposo y lo que casi no trabajó",
        "Not shared out: the PC at rest and what hardly worked",
      ),
    bars,
    about: `CPU ≈ ${fmtWh(one.own[0])}, GPU ≈ ${fmtWh(one.own[1])}`,
    cells: priced([
      timed(one, () => duration(one.worked * 1000)),
      timed(one, () => about((one.workedWh / one.worked) * 3600)),
      timed(one, () => about(one.ownTop)),
      `≈ ${fmtWh(own(one))}`,
      `≈ ${fmtCost(one.ownCost, true)}`,
    ]),
  });
  return [
    ...list.map((one) =>
      row(
        one,
        one.own.map((wh) => wh / own(list[0])),
      ),
    ),
    ...(rest && own(rest) >= 0.05 ? [row(rest, [])] : []),
  ];
}
function renderPrograms() {
  if (remote) return;
  const on = programsOn(),
    rows = on && programs.state === "ready" ? programRows() : [],
    box = $("programs-box");
  $("programs-off").hidden = on;
  $("programs-by").hidden = !on;
  box.hidden = !rows.length;
  $("programs-note").hidden = !rows.length;
  setText(
    $("programs-say"),
    !on || rows.length
      ? ""
      : programs.state === "loading"
        ? L("Cargando", "Loading")
        : programs.state === "failed"
          ? L(
              "No se pudo leer lo de los programas. Se vuelve a intentar solo.",
              "The programs could not be read. It will be tried again by itself.",
            )
          : countBy === "own" && programs.rows.length
            ? L(
                "Todavía no hay nada para repartir en este período.",
                "There is nothing to share out in this period yet.",
              )
            : L(
                "No hay programas guardados en este período. Se anotan desde que lo activaste, mientras los usás.",
                "There are no programs saved in this period. They are written down since you turned it on, while you use them.",
              ),
  );
  if (!rows.length) {
    $("programs-all").hidden = true;
    return;
  }
  const [cpu, gpu] = programs.quietest,
    floor = [cpu != null && `${cpu} W ${L("de CPU", "of CPU")}`, gpu != null && `${gpu} W ${L("de GPU", "of GPU")}`]
      .filter(Boolean)
      .join(L(" y ", " and "));
  setText(
    $("programs-note"),
    countBy === "front"
      ? L(
          "Es lo que gastó toda la PC mientras ese programa era la ventana en uso, con todo lo que trabajaba detrás: si un juego está cargando y vos estás en Paint, a Paint le tocan los watts del juego. Para los de cada programa, elegí «Lo de cada uno».",
          "It is what the whole PC used while that program was the window in use, with everything that worked behind: if a game renders and you are in Paint, Paint gets the watts of the game. For the ones of each program, choose “Of each one”.",
        )
      : L(
          `Es una estimación: ningún sensor mide los watts de un programa. Reparte lo que la CPU y la GPU gastaron por encima de tu hora más tranquila del último mes${floor ? ` (${floor})` : ""}, según cuánto las hizo trabajar cada uno, estuviera adelante o detrás. En azul la CPU y en naranja la GPU. No incluye la fuente ni el resto de las partes.`,
          `It is an estimate: no sensor measures the watts of a program. It shares out what the CPU and the GPU used over your quietest hour of the last month${floor ? ` (${floor})` : ""}, by how much each one made them work, in front or behind. The CPU is in blue and the GPU in orange. The supply and the other parts are not in it.`,
        ),
  );
  const heads = PROGRAM_HEADS[countBy].slice(0, rows[0].cells.length);
  $("programs-head").replaceChildren(el("td"), ...heads.map((head) => el("th", { scope: "col" }, head)));
  const body = $("programs-rows"),
    shown = rows.length > PROGRAM_ROWS + 1 && !wholeList ? rows.slice(0, PROGRAM_ROWS) : rows,
    key = shown.map(({ exe, cells }) => [exe, cells.length]).join();
  if (body.dataset.key !== key) {
    body.dataset.key = key;
    const again = body.contains(document.activeElement) && document.activeElement.dataset.exe;
    body.replaceChildren(
      ...shown.map(({ exe, bars, cells }) => {
        const name = exe ? el("button", { type: "button" }) : el("span");
        if (exe) {
          name.dataset.exe = exe;
          name.addEventListener("click", () => {
            picked = picked === exe ? null : exe;
            showPicked();
            renderPrograms();
          });
        }
        return el(
          "tr",
          { className: exe ? "" : "rest" },
          el(
            "th",
            { scope: "row" },
            name,
            el(
              "i",
              { className: "bar-line" },
              ...bars.map((_, k) => el("i", { className: countBy === "own" ? `part-${k}` : "" })),
            ),
          ),
          ...cells.map(() => el("td")),
        );
      }),
    );
    if (again) body.querySelector(`[data-exe="${CSS.escape(again)}"]`)?.focus();
  }
  shown.forEach(({ exe, name, bars, cells, about = "" }, i) => {
    const row = body.children[i],
      [button, line] = row.firstChild.children;
    setText(button, name);
    row.firstChild.title = about;
    if (exe) button.setAttribute("aria-pressed", picked === exe);
    bars.forEach((share, k) => {
      line.children[k].style.width = `${(share * 100).toFixed(1)}%`;
    });
    cells.forEach((cell, k) => setText(row.children[k + 1], cell));
  });
  $("programs-all").hidden = shown.length === rows.length;
  setText($("programs-all"), L(`Ver los ${rows.length}`, `See all ${rows.length}`));
}
/** Leaves in sight only the bars of the times when the chosen program was in front. */
function showPicked() {
  const place = programs.names.findIndex(([exe]) => exe === picked),
    used = programsOn() && picked ? programs.rows.filter(([, one, front]) => one === place && front) : [];
  for (const bar of drawn.bars)
    bar.node.classList.toggle("dim", used.length > 0 && !used.some(([t]) => t >= bar.t && t < bar.to));
}
$("programs-by").addEventListener("change", (e) => {
  countBy = e.target.value;
  localStorage.setItem("wattscope.programs", countBy === "front" ? "whole" : "");
  renderPrograms();
});
$("programs-all").addEventListener("click", () => {
  wholeList = true;
  renderPrograms();
});
$("programs-on").addEventListener("click", async () => {
  const error = await saveConfig({ programs: "on" }).then(() => "", reasonOf);
  if (error) setText($("programs-say"), error);
});

/* ---------- who makes it work right now ---------- */
// The same estimate as in the history, of the last few seconds.
const WORKING_ROWS = 4; // the style keeps their room, so that nothing below moves
let workers = null,
  workersAt = 0;
async function takeWorkers() {
  if (!programsOn() || document.hidden || page !== "now" || !onScreen.has("working") || Date.now() - workersAt < 4500)
    return;
  workersAt = Date.now();
  try {
    const res = await fetch("/programs?now");
    if (res.ok) workers = await res.json();
  } catch {
    return; /* the status at the top already says that wattscope is closed */
  }
  renderWorkers();
}
function renderWorkers() {
  const list = $("workers"),
    found = (workers ?? []).filter(([, , cpu, gpu]) => cpu + gpu >= 0.5).slice(0, WORKING_ROWS),
    top = Math.max(20, ...found.map(([, , cpu, gpu]) => cpu + gpu));
  setText(
    $("workers-say"),
    !workers
      ? L("Mirando qué trabaja. Tarda unos segundos.", "Looking at what works. It takes a few seconds.")
      : found.length
        ? ""
        : L("Nada la hace trabajar más que en reposo.", "Nothing makes it work more than at rest."),
  );
  while (list.children.length > found.length) list.lastChild.remove();
  while (list.children.length < found.length)
    list.append(
      el(
        "li",
        {},
        el("b"),
        el("i", { className: "bar-line" }, el("i", { className: "part-0" }), el("i", { className: "part-1" })),
        el("span"),
      ),
    );
  found.forEach(([exe, name, cpu, gpu], i) => {
    const [title, bar, text] = list.children[i].children;
    setText(title, exe === "windows" ? L("Windows y su escritorio", "Windows and its desktop") : name || exe);
    [cpu, gpu].forEach((w, k) => {
      bar.children[k].style.width = `${((w / top) * 100).toFixed(1)}%`;
    });
    setText(text, `≈ ${nf0.format(cpu + gpu)} W`);
    list.children[i].title = `CPU ≈ ${nf1.format(cpu)} W, GPU ≈ ${nf1.format(gpu)} W`;
  });
}

/* ---------- which one was in front ---------- */
// The chart says it below the power. The samples only tell that it changed: the names never go to a phone.
let fronts = { names: [], spans: [] },
  frontsSeen = null;
async function loadFronts() {
  if (!programsOn()) {
    fronts = { names: [], spans: [] };
    return;
  }
  try {
    const res = await fetch(`/programs?front-${span}`);
    if (!res.ok) return;
    fronts = await res.json();
    if (page === "now" && unrolled === 1) drawChart();
  } catch {
    /* the status at the top already says that wattscope is closed */
  }
}
/** From `from` to `to`, in milliseconds, the longest first: `[name, how long]`. The last one goes on until now. */
function namesBetween(from, to) {
  const all = new Map(),
    last = fronts.spans.at(-1),
    now = samples.at(-1)?.t ?? 0;
  for (const one of fronts.spans) {
    const until = one === last && now - one[1] * 1000 < 20_000 ? now : one[1] * 1000,
      ms = Math.min(until, to) - Math.max(one[0] * 1000, from);
    if (ms > 0) all.set(one[2], (all.get(one[2]) ?? 0) + ms);
  }
  return [...all].sort(([, a], [, b]) => b - a).map(([place, ms]) => [programName(fronts.names, place), ms, place]);
}
/** As much of a text as fits, or nothing if it would not say anything. */
function shorten(text, room) {
  const fits = (some) => ctx.measureText(some).width <= room;
  if (fits(text)) return text;
  let length = text.length - 1;
  while (length > 2 && !fits(`${text.slice(0, length)}…`)) length--;
  return length > 2 ? `${text.slice(0, length).trimEnd()}…` : "";
}
/** The strip of the programs. The ones that were in front the longest have more ink. */
function drawFronts({ top, height, from, to, x, tone, font }) {
  const shades = new Map(namesBetween(from, to).map(([, , place], i) => [place, [0.3, 0.2, 0.12][i] ?? 0.06])),
    last = fronts.spans.at(-1);
  // A few pixels show one program, the one that was there the longest: more would only be noise.
  const cell = (to - from) / Math.max(Math.round((x(to) - x(from)) / 5), 1),
    cells = new Map();
  for (const [start, until, place] of fronts.spans) {
    const end = place === last[2] && until === last[1] && to - until * 1000 < 20_000 ? to : Math.min(until * 1000, to);
    for (let at = Math.max(start * 1000, from); at < end;) {
      const i = Math.floor((at - from) / cell + 1e-6),
        next = Math.min(from + (i + 1) * cell, end);
      if (!cells.has(i)) cells.set(i, new Map());
      cells.get(i).set(place, (cells.get(i).get(place) ?? 0) + next - at);
      at = Math.max(next, at + 1);
    }
  }
  const runs = [];
  for (const [i, places] of [...cells].sort(([a], [b]) => a - b)) {
    const [place] = [...places].reduce((a, b) => (b[1] > a[1] ? b : a)),
      run = runs.at(-1);
    if (run?.place === place && run.to === i) run.to++;
    else runs.push({ place, from: i, to: i + 1 });
  }
  ctx.save();
  ctx.font = `${12 * TEXT}px ${font}`;
  ctx.textAlign = "left";
  ctx.fillStyle = tone("--ink");
  for (const run of runs) {
    const a = x(from + run.from * cell),
      wide = x(from + run.to * cell) - a;
    ctx.globalAlpha = shades.get(run.place) ?? 0.06;
    ctx.fillRect(a, top, Math.max(wide - 1, 0.5), height);
    ctx.globalAlpha = 1;
    ctx.fillText(shorten(programName(fronts.names, run.place), wide - 11), a + 5, top + height / 2 + 0.5);
  }
  ctx.restore();
}
