/* ---------- a day up close ---------- */
// The bars say how much each hour used; this says how it went: the watts and the degrees every few
// minutes, and the whiles without them. They are in the file of the history and not in the memory
// of the page, so each day is asked for when it is opened.
const DAY_EVERY = 300_000,
  HOLE = 600; // the file gets a line every 5 minutes; in seconds, a while without lines that is worth showing
let dayKept = { from: 0, at: 0, rows: [], state: "" },
  dayDrawn = "",
  dayFrame = null,
  dayAt = null,
  dayPressed = null,
  dayPart = null; // `dayFrame`: how it was drawn; `dayAt`: the moment in sight; `dayPart`: the stretch that was chosen
const dayBox = $("day-plot"),
  dayPaper = $("day-chart");
async function loadDay(from, to) {
  const same = dayKept.from === from;
  if (!same) {
    dayKept = { from, at: 0, rows: [], state: "loading" };
    dayAt = dayPart = null;
  }
  dayKept.at = Date.now();
  let rows = null;
  try {
    const res = await fetch(`/detail?${from}-${to}`);
    if (res.ok) rows = await res.json();
  } catch {
    /* the status at the top already says that wattscope is closed */
  }
  if (dayKept.from !== from) return; // another one was opened meanwhile
  if (rows) Object.assign(dayKept, { rows, state: "ready" });
  else if (dayKept.state !== "ready") dayKept.state = "failed"; // otherwise what is there is still true
  dayDrawn = "";
  redrawDay();
}
/** Each line with its average watts. Without the estimate of the outlet, what was measured. */
const dayPoints = () =>
  dayKept.rows
    .filter((row) => row[9] > 0)
    .map((row) => {
      const all = Ledger.sum([row], rates),
        pace = 3600 / row[9];
      return {
        from: row[0],
        to: row[0] + row[9],
        row,
        all,
        watts: all.total * pace,
        parts: all.parts.map((wh) => wh * pace),
        heat: [row[12], row[15]],
        tops: [row[14], row[17]],
      };
    });
/** The whiles without a line, each one with what the PC was doing: `on` is that nobody was measuring. */
function holesOf(points, from, to, least = HOLE) {
  const end = Math.min(to, Date.now() / 1000),
    edges = [from, ...points.flatMap((p) => [p.from, p.to]), end],
    found = [];
  for (let i = 0; i < edges.length; i += 2) {
    const [a, b] = [edges[i], edges[i + 1]];
    if (b - a < least) continue;
    if (uptime) found.push(...stretchesOf(a, b).filter(([c, d]) => d - c >= least));
    else found.push([a, b, "unknown"]);
  }
  // Windows does not know what the PC did so long ago, but nobody was measuring either.
  return found.map(([a, b, how]) => [a, b, how === "unknown" ? "on" : how]);
}
const HOLES = { on: L("Sin medir", "Not measured"), asleep: HOW.asleep, off: HOW.off, cut: HOW.off };

function redrawDay() {
  if (page !== "history" || kind !== "day") return;
  const marks = sightMarks();
  drawDay(marks[0], marks.at(-1), Date.now() / 1000 < marks.at(-1));
}
function renderDay(marks, current) {
  const shows = kind === "day";
  $("day").hidden = !shows;
  if (!shows) return;
  const [from, to] = [marks[0], marks.at(-1)],
    old = Date.now() - dayKept.at;
  if (dayKept.from !== from || (dayKept.state === "failed" && old > 60_000) || (current && old > DAY_EVERY))
    loadDay(from, to);
  drawDay(from, to, current);
}
function drawDay(from, to, current) {
  const { w: W, h: H } = rectOf(dayBox),
    now = JSON.stringify([
      from,
      dayKept.at,
      dayKept.state,
      dayKept.rows.length,
      W,
      H,
      rates,
      flags,
      uptimeAt,
      uptime?.since,
      TEXT,
      current && Math.floor(Date.now() / 60_000),
    ]);
  if (!W || now === dayDrawn) return;
  dayDrawn = now;
  const points = dayPoints(),
    none = !points.length,
    wait = $("day-wait");
  setText(
    wait,
    !none
      ? ""
      : dayKept.state === "loading"
        ? L("Cargando", "Loading")
        : dayKept.state === "failed"
          ? L(
              "No se pudo leer este día. Se vuelve a intentar en un minuto.",
              "This day could not be read. It will be tried again in a minute.",
            )
          : L("No hay nada guardado de este día", "There is nothing saved from this day"),
  );
  dayBox.classList.toggle("empty", none);
  $("day-foot").hidden = none;
  sayDay(points);
  if (none) {
    dayPaper.replaceChildren();
    dayFrame = null;
    pointDay(null);
    return;
  }

  // The power above and, if something measured them, the degrees below, on the same hours.
  const degrees = points.flatMap((p) => [...p.heat, ...p.tops]).filter((c) => c != null),
    warm = degrees.length > 0;
  const pad = { l: 58, r: 12, t: 24, b: 26 },
    low = warm ? Math.round(H * 0.24) : 0,
    gap = low && 22,
    width = W - pad.l - pad.r,
    base = H - pad.b - low - gap;
  const top = niceMax(Math.max(90, ...points.map((p) => p.watts))),
    x = (t) => pad.l + ((t - from) / (to - from)) * width,
    y = (w) => base - (w / top) * (base - pad.t);
  const line = (list) => `M${list.map(([a, b]) => `${a.toFixed(1)} ${b.toFixed(1)}`).join("L")}`;
  const grid = svg("g", { class: "grid" }),
    hours24 = svg("g", {}),
    every = width < 420 ? 6 : 3;
  const rise = [10, 20, 25, 50, 100, 200, 250, 500].find((step) => top / step <= 5) ?? top / 4;
  for (let w = 0; w <= top + 0.001; w += rise)
    grid.append(
      svg("line", { x1: pad.l, x2: W - pad.r, y1: y(w), y2: y(w), class: w ? "" : "base" }),
      svg("text", { x: pad.l - 8, y: y(w) + 4 }, `${nf0.format(w)} W`),
    );
  for (let t = from; t <= to; t += 3600) {
    const h = t === to ? 24 : new Date(t * 1000).getHours();
    if (h % every) continue;
    for (const [a, b] of [[pad.t, base], ...(low ? [[H - pad.b - low, H - pad.b]] : [])])
      grid.append(svg("line", { x1: x(t), x2: x(t), y1: a, y2: b }));
    hours24.append(
      svg(
        "text",
        { x: x(t), y: H - 8, style: `text-anchor: ${t === from ? "start" : t === to ? "end" : "middle"}` },
        `${h} h`,
      ),
    );
  }
  // The whiles without a figure: hatched if the PC was on and nobody was measuring, and only its name if it was off.
  const letter = 7 * TEXT,
    holes = holesOf(points, from, to).map(([a, b, how]) =>
      svg(
        "g",
        { class: how === "on" ? "hole blind" : "hole" },
        svg("rect", { x: x(a), width: x(b) - x(a), y: pad.t, height: H - pad.b - pad.t }),
        ...(x(b) - x(a) > HOLES[how].length * letter + 8
          ? [svg("text", { x: (x(a) + x(b)) / 2, y: (pad.t + base) / 2 }, HOLES[how])]
          : []),
      ),
    );
  // Each stretch goes on its own, from its first moment to its last one.
  const stretches = [];
  points.forEach((p, i) => {
    if (!i || p.from - points[i - 1].to >= HOLE) stretches.push([]);
    stretches.at(-1).push(p);
  });
  const spread = (list, value) => {
    const at = (p) => (p.from + p.to) / 2,
      [a, b] = [list[0], list.at(-1)];
    return [[x(a.from), value(a)], ...list.map((p) => [x(at(p)), value(p)]), [x(b.to), value(b)]];
  };
  const below = (p, k) => p.parts.slice(0, k).reduce((sum, w) => sum + w, 0),
    exact = points.every((p) => p.all.exact);
  const bands = GROUPS.map(
    (_, k) =>
      points.some((p) => p.parts[k] > 0.05) &&
      svg("path", {
        class: `part-${k}${k === 3 && exact ? " sure" : ""}`,
        d: stretches
          .map((list) => {
            const floor = (p) => {
              const [high, under] = [y(below(p, k + 1)), y(below(p, k))];
              return under - (k && below(p, k) ? Math.min(2, (under - high) / 3) : 0);
            }; // a line of paper between two parts
            return `${line([...spread(list, (p) => y(below(p, k + 1))), ...spread(list, floor).reverse()])}Z`;
          })
          .join(""),
      }),
  ).filter(Boolean);
  // The highest one has its name on the chart: it is what one looks for first.
  const best = highestOf(points),
    peak = [],
    bx = x((best.from + best.to) / 2),
    by = y(best.watts),
    side = bx > W - 150 ? "end" : bx < 150 ? "start" : "middle";
  peak.push(
    svg("circle", { class: "peak", cx: bx, cy: by, r: 4 }),
    svg(
      "text",
      { class: "peak-say", x: bx, y: Math.max(by - 9, 14), style: `text-anchor: ${side}` },
      `${aboutOf(best.all)}${nf0.format(best.watts)} W, ${clock(best.from * 1000)}`,
    ),
  );
  const heat = [];
  if (low) {
    const [c0, c1] = [
        Math.floor((Math.min(...degrees) - 2) / 10) * 10,
        Math.ceil((Math.max(...degrees) + 2) / 10) * 10,
      ],
      hot = Math.max(c1, c0 + 20),
      at = (c) => H - pad.b - ((c - c0) / (hot - c0)) * low;
    for (let c = c0; c <= hot; c += hot - c0 > 40 ? 20 : 10)
      grid.append(
        svg("line", { x1: pad.l, x2: W - pad.r, y1: at(c), y2: at(c), class: c === c0 ? "base" : "" }),
        svg("text", { x: pad.l - 8, y: at(c) + 4 }, `${c} °C`),
      );
    [0, 1].forEach((k) => {
      const known = stretches.flatMap((list) => {
        const parts = [[]];
        for (const p of list)
          if (p.heat[k] == null) parts.push([]);
          else parts.at(-1).push(p);
        return parts.filter((part) => part.length);
      });
      if (known.length)
        heat.push(
          svg("path", {
            class: `warmth warmth-${k}`,
            d: known.map((list) => line(spread(list, (p) => at(p.heat[k])))).join(""),
          }),
        );
    });
  }
  const poles = flags
    .filter(([t]) => t >= from && t < to)
    .map(([t, text]) =>
      svg(
        "g",
        { class: "flag still" },
        svg("path", { class: "pole", d: `M${x(t)} ${pad.t}V${H - pad.b}` }),
        svg("path", { class: "cloth", d: `M${x(t)} ${pad.t}l15 5.5-15 5.5z` }),
        svg("title", {}, text),
      ),
    );
  const cursor = svg("path", { class: "cursor" }),
    chosen = svg("rect", { class: "chosen", y: pad.t, height: H - pad.b - pad.t });
  dayPaper.setAttribute("viewBox", `0 0 ${W} ${H}`);
  dayPaper.replaceChildren(
    svg("defs", {}, stripes("hatch-day", 5, 2), stripes("blind", 6, 1.5)),
    grid,
    ...holes,
    ...bands,
    ...heat,
    chosen,
    hours24,
    ...poles,
    ...peak,
    cursor,
  );
  dayFrame = { from, to, x, points, pad, W, H, width, cursor, chosen };
  const shown = GROUPS.map((group, k) => [group, k]).filter(([, k]) => points.some((p) => p.parts[k] > 0.05));
  $("day-legend").replaceChildren(
    ...shown.map(([{ name }, k]) => el("li", {}, swatchOf(k, { exact }), name)),
    ...(heat.length
      ? [el("li", {}, el("i", { className: "sw line" }), L("Debajo, la temperatura", "Below, the temperature"))]
      : []),
    ...(holes.some((hole) => hole.classList.contains("blind"))
      ? [el("li", {}, el("i", { className: "sw blind" }), HOLES.on)]
      : []),
  );
  showDayPart();
  pointDay(dayAt);
}
/** A moment of a few seconds says nothing about how much the PC uses. */
const highestOf = (points) => {
  const long = points.filter((p) => p.to - p.from >= 60);
  return (long.length ? long : points).reduce((a, b) => (b.watts > a.watts ? b : a));
};
const aboutOf = (all) => (all.estimated && !all.exact ? "≈ " : "");
/** What the chart says, in a sentence with its own figures. */
function sayDay(points) {
  const node = $("day-say");
  if (!points.length) return setText(node, "");
  const all = Ledger.sum(dayKept.rows, rates),
    best = highestOf(points),
    about = aboutOf(all),
    hottest = [0, 1].map((k) =>
      points.filter((p) => p.tops[k] != null).reduce((a, b) => (!a || b.tops[k] > a.tops[k] ? b : a), null),
    );
  const names = [L("el procesador", "the processor"), L("la placa de video", "the video card")],
    heat = hottest
      .map((p, k) => p && [names[k], `${celsius(p.tops[k])} (${clock(p.from * 1000)})`])
      .filter(Boolean)
      .map(([name, most], i) =>
        i ? L(`${name}, a ${most}`, `${name} to ${most}`) : L(`${name} llegó a ${most}`, `${name} got to ${most}`),
      );
  const text = [
    L(
      `Promedio de ${about}${nf0.format((all.total / all.on) * 3600)} W mientras estuvo prendida. Lo más alto fue a las ${clock(best.from * 1000)}, con ${about}${nf0.format(best.watts)} W.`,
      `Average of ${about}${nf0.format((all.total / all.on) * 3600)} W while it was on. The highest was at ${clock(best.from * 1000)}, with ${about}${nf0.format(best.watts)} W.`,
    ),
    heat.length && `${upper(heat.join(L(" y ", " and ")))}.`,
  ]
    .filter(Boolean)
    .join(" ");
  setText(node, text);
  dayBox.setAttribute(
    "aria-label",
    `${L("Potencia y temperatura del día.", "Power and temperature of the day.")} ${text}`,
  );
}

/* What it was like at a moment, and what a while of it used. */
const dayTime = (e) => {
  const { from, to, pad, width } = dayFrame;
  return Math.min(Math.max(from + ((e.clientX / U - rectOf(dayBox).l - pad.l) / width) * (to - from), from), to);
};
function pointDay(t) {
  dayAt = t;
  const tip = $("day-tip"),
    p =
      t == null || !dayFrame
        ? null
        : dayFrame.points.reduce((a, b) => {
            const far = (one) => Math.max(one.from - t, t - one.to, 0);
            return far(b) < far(a) ? b : a;
          });
  const near = p && Math.max(p.from - t, t - p.to) < HOLE;
  tip.style.display = near ? "block" : "none";
  dayFrame?.cursor.setAttribute(
    "d",
    near ? `M${dayFrame.x((p.from + p.to) / 2)} ${dayFrame.pad.t}V${dayFrame.H - dayFrame.pad.b}` : "",
  );
  if (!near) return;
  const { all } = p,
    about = aboutOf(all),
    hour = hourOf(p.from),
    [first] = programsOn() ? frontBetween(hour, hour + 3600) : [];
  tip.replaceChildren(
    el("div", {}, `${clock(p.from * 1000)} ${L("a", "to")} ${clock(p.to * 1000)}`),
    ...GROUPS.map(
      (group, k) =>
        p.parts[k] >= 0.05 &&
        tipRow(
          [swatchOf(k, all), group.name],
          [`${k === 3 ? about : ""}${fmtW(p.parts[k])}`, p.heat[k] != null && k < 2 && celsius(p.heat[k])]
            .filter(Boolean)
            .join(", "),
        ),
    )
      .filter(Boolean)
      .toReversed(),
    tipRow(
      all.estimated ? L("En el enchufe", "At the outlet") : L("Medido", "Measured"),
      `${about}${nf0.format(p.watts)} W`,
      "total",
    ),
    ...(first ? [tipRow(L("Más en uso esa hora", "Most in use that hour"), first[0][1] || first[0][0])] : []),
  );
  const at = dayFrame.x((p.from + p.to) / 2) * U,
    room = dayBox.clientWidth,
    wide = tip.offsetWidth;
  tip.style.left = `${at + 14 + wide > room ? Math.max(at - 14 - wide, 0) : at + 14}px`;
}
function showDayPart() {
  const box = $("day-part"),
    inside = dayPart && dayFrame ? dayFrame.points.filter((p) => p.to > dayPart[0] && p.from < dayPart[1]) : [];
  box.hidden = !inside.length;
  $("day-hint").hidden = !!inside.length;
  if (!inside.length) {
    dayFrame?.chosen.setAttribute("width", 0);
    return;
  }
  const [from, to] = [inside[0].from, inside.at(-1).to],
    all = Ledger.sum(
      inside.map((p) => p.row),
      rates,
    ),
    rough = (k) => (k === 3 ? aboutOf(all) : "");
  dayFrame.chosen.setAttribute("x", dayFrame.x(from));
  dayFrame.chosen.setAttribute("width", dayFrame.x(to) - dayFrame.x(from));
  setText(
    $("day-part-when"),
    L(
      `De ${clock(from * 1000)} a ${clock(to * 1000)}, ${duration((to - from) * 1000)}`,
      `From ${clock(from * 1000)} to ${clock(to * 1000)}, ${duration((to - from) * 1000)}`,
    ),
  );
  setText(
    $("day-part-say"),
    `${amountOf(all).filter(Boolean).join(", ")}, ${L(`con ${aboutOf(all)}${nf0.format((all.total / all.on) * 3600)} W de promedio`, `with an average of ${aboutOf(all)}${nf0.format((all.total / all.on) * 3600)} W`)}. ${GROUPS.map(
      ({ name }, k) => all.parts[k] >= 0.05 && `${name} ${rough(k)}${fmtWh(all.parts[k])}`,
    )
      .filter(Boolean)
      .join(", ")}.`,
  );
}
dayBox.addEventListener("pointerdown", (e) => {
  if (e.button === 0 && dayFrame) dayPressed = dayTime(e);
});
dayBox.addEventListener("pointermove", (e) => {
  if (!dayFrame) return;
  const t = dayTime(e);
  if (dayPressed != null && Math.abs(t - dayPressed) > HOLE / 2) {
    if (!dayBox.hasPointerCapture(e.pointerId)) dayBox.setPointerCapture(e.pointerId);
    dayPart = [Math.min(t, dayPressed), Math.max(t, dayPressed)];
    showDayPart();
  }
  pointDay(t);
});
dayBox.addEventListener("pointerup", (e) => {
  if (dayPressed != null && dayFrame && Math.abs(dayTime(e) - dayPressed) <= HOLE / 2) {
    dayPart = null;
    showDayPart();
  } // a click takes it out
  dayPressed = null;
});
dayBox.addEventListener("pointercancel", () => {
  dayPressed = null;
});
dayBox.addEventListener("pointerleave", () => pointDay(null));
dayBox.addEventListener("blur", () => pointDay(null));
dayBox.addEventListener("keydown", (e) => {
  const way = { ArrowLeft: -1, ArrowRight: 1 }[e.key],
    points = dayFrame?.points;
  if (e.key === "Escape") {
    dayPart = null;
    showDayPart();
    return;
  }
  if (!way || !points) return;
  e.preventDefault();
  const i = dayAt == null ? (way > 0 ? -1 : points.length) : points.findIndex((p) => p.to >= dayAt),
    next = points[Math.min(Math.max(i + way, 0), points.length - 1)],
    t = (next.from + next.to) / 2;
  if (e.shiftKey) {
    const edge = dayPart
      ? Math.abs(dayPart[0] - (dayAt ?? t)) < Math.abs(dayPart[1] - (dayAt ?? t))
        ? dayPart[1]
        : dayPart[0]
      : (dayAt ?? t);
    dayPart = [Math.min(edge, t), Math.max(edge, t)];
    showDayPart();
  }
  pointDay(t);
});
$("day-part-out").addEventListener("click", () => {
  dayPart = null;
  showDayPart();
});
new ResizeObserver(() => {
  if (dayKept.from) redrawDay();
}).observe(dayBox);
