/* ---------- the history ---------- */
// One period at a time: its bars, its bill, what it is equal to and its table. All of it comes from
// the hours that the page already has, so going from one to another asks for nothing.
const KINDS = ["day", "week", "month", "year"],
  INSIDE = { week: "day", month: "day", year: "month" }; // what a bar opens
let kind = localStorage.getItem("wattscope.period"),
  sight = null; // `sight`: a day of the period in sight, or null for the current one
if (!KINDS.includes(kind)) kind = "day";
$("kind").querySelector(`[value="${kind}"]`).checked = true;
/** What each group of `Ledger` is called and painted with. */
const BEFORE = {
  day: L("el día anterior", "the day before"),
  week: L("la semana anterior", "the week before"),
  month: L("el mes anterior", "the month before"),
  year: L("el año anterior", "the year before"),
};
const GROUPS = [
  { name: "CPU", color: "--cpu" },
  { name: "GPU", color: "--gpu" },
  { name: "RAM", color: "--ram" },
  {
    get name() {
      return meta?.config.monitors
        ? L("Resto, fuente y monitor", "Rest, supply and monitor")
        : L("Resto y fuente", "Rest and supply");
    },
    color: "--others",
  },
  { name: L("Sin separar", "Not told apart"), color: "--ink-2" },
];
const MARGIN = { l: 66, r: 8, t: 12, b: 26 };
let drawn = { key: "", at: 0, bars: [] };
/** The next time it is seen, with everything new. */
function drawHistoryAgain() {
  drawn.at = 0;
}

const dateText = (t, options) => new Date(t * 1000).toLocaleDateString(LOCALE, options);
/** "miércoles 23", for the middle of a sentence. */
const dayNamed = (t) =>
  L(
    dateText(t, { weekday: "long", day: "numeric" }).replace(",", ""),
    dateText(t, { weekday: "long", month: "long", day: "numeric" }),
  );
const otherYear = (t) => (new Date(t * 1000).getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" });
/** "Martes 22 de diciembre", "Diciembre de 2026" or "Del 21 al 27 de diciembre". */
function periodName(which, marks) {
  const [from, to] = [marks[0], marks.at(-1) - 1];
  if (which === "year") return dateText(from, { year: "numeric" });
  if (which === "month") return upper(dateText(from, { month: "long", year: "numeric" }));
  if (which === "day")
    return upper(dateText(from, { weekday: "long", day: "numeric", month: "long", ...otherYear(from) }));
  const [first, last] = [from, to].map((t) => new Date(t * 1000)),
    long = { day: "numeric", month: "long" };
  if (lang === "en") return new Intl.DateTimeFormat(LOCALE, { ...long, ...otherYear(from) }).formatRange(first, last);
  return `Del ${first.toLocaleDateString(LOCALE, first.getMonth() === last.getMonth() ? { day: "numeric" } : long)} al ${last.toLocaleDateString(LOCALE, { ...long, ...otherYear(from) })}`;
}
/** What goes under a bar, `each` wide, and its whole name for the ones that point at it. */
function barName(t, i, each) {
  if (kind === "day") {
    const h = `${new Date(t * 1000).getHours()} h`;
    return [i % 3 ? "" : h, `${clock(t * 1000)} ${L("a", "to")} ${clock((t + 3600) * 1000)}`];
  }
  if (kind === "week")
    return [
      dateText(t, { weekday: "short", ...(each > 52 && { day: "numeric" }) }),
      upper(dateText(t, { weekday: "long", day: "numeric", month: "long" })),
    ];
  if (kind === "month") return [String(i + 1), upper(dateText(t, { weekday: "long", day: "numeric", month: "long" }))];
  return [dateText(t, { month: "short" }).replace(".", ""), upper(dateText(t, { month: "long", year: "numeric" }))];
}

/** Where the bars of the period in sight begin, and where the last one ends. */
const sightMarks = () => Ledger.marks(kind, sight ?? new Date());

/* The bars. */
function buildBars(marks, W, H) {
  const box = $("bars"),
    each = (W - MARGIN.l - MARGIN.r) / (marks.length - 1),
    width = Math.min(each * 0.72, 46),
    opens = INSIDE[kind],
    every = kind === "month" && each < 22 ? 5 : 1;
  box.setAttribute("viewBox", `0 0 ${W} ${H}`);
  const grid = svg("g", { class: "grid" });
  const bars = marks.slice(0, -1).map((t, i) => {
    const [label, name] = barName(t, i, each),
      x = MARGIN.l + each * i,
      bar = { t, to: marks[i + 1], name, x: x + each / 2 };
    bar.parts = GROUPS.map((_, k) => svg("rect", { x: x + (each - width) / 2, width, class: `part-${k}` }));
    bar.reach = svg("path", { class: "reach" });
    bar.say = svg("text", { x: x + each / 2, y: H - 8 }, every > 1 && i % every ? "" : label);
    bar.node = svg(
      "g",
      { class: "bar", tabindex: i ? -1 : 0, role: opens ? "button" : "img" },
      svg("rect", { class: "back", x, y: MARGIN.t, width: each, height: H - MARGIN.t - MARGIN.b }),
      svg("g", { class: "stack", style: `--i:${i}` }, ...bar.parts, bar.reach),
      bar.say,
    );
    bar.node.addEventListener("pointerenter", () => pointBar(bar));
    bar.node.addEventListener("focus", () => pointBar(bar));
    for (const type of ["pointerleave", "blur"]) bar.node.addEventListener(type, () => pointBar(null));
    const open = () => {
      if (opens && bar.all?.total) look(opens, new Date(t * 1000));
    };
    bar.node.addEventListener("click", open);
    bar.node.addEventListener("keydown", (e) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        open();
      } else if (step && bars[i + step]) {
        bar.node.setAttribute("tabindex", -1);
        bars[i + step].node.setAttribute("tabindex", 0);
        bars[i + step].node.focus();
      }
    });
    return bar;
  });
  // A flag where something changed. It is over the bars, and a click compares before and after.
  const poles = flagsBetween(marks, MARGIN.l, each).map(([x, t, text]) => {
    const pole = svg(
      "g",
      { class: "flag", tabindex: 0, role: "button", "aria-label": `${text}, ${momentSince(t * 1000)}` },
      svg("path", { class: "pole", d: `M${x} ${MARGIN.t}V${H - MARGIN.b}` }),
      svg("path", { class: "cloth", d: `M${x} ${MARGIN.t}l15 5.5-15 5.5z` }),
      svg("rect", { class: "back", x: x - 5, y: MARGIN.t - 4, width: 24, height: 20 }),
    );
    const show = (on) => pointFlag(on && { x, t, text });
    pole.addEventListener("pointerenter", () => show(true));
    pole.addEventListener("focus", () => show(true));
    for (const type of ["pointerleave", "blur"]) pole.addEventListener(type, () => show(false));
    pole.addEventListener("click", () => pickFlag(t, true));
    pole.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        pickFlag(t, true);
      }
    });
    return pole;
  });
  box.replaceChildren(
    svg("defs", {}, stripes("hatch", 5, 2), stripes("blind-bars", 6, 1.5)),
    grid,
    ...bars.map((bar) => bar.node),
    ...poles,
  );
  return { bars, grid, width };
}
function fillBars({ bars, grid, width }, W, H) {
  const topOf = ({ total, most }) => Math.max(total, most ?? 0),
    top = Math.max(...bars.map((bar) => topOf(bar.all)), 1) * 1.06;
  const rough = top / 4,
    power = 10 ** Math.floor(Math.log10(rough)),
    step = [1, 2, 5, 10].find((n) => n * power >= rough) * power;
  const base = H - MARGIN.b,
    y = (wh) => base - (wh / top) * (base - MARGIN.t),
    kilo = top >= 1000,
    now = Date.now() / 1000;
  const lines = [],
    empty = !bars.some((bar) => bar.all.total);
  for (let wh = 0; wh <= (empty ? 0 : top); wh += step) {
    lines.push(
      svg("line", { x1: MARGIN.l, x2: W - MARGIN.r, y1: y(wh), y2: y(wh), class: wh ? "" : "base" }),
      svg(
        "text",
        { x: MARGIN.l - 8, y: y(wh) + 4 },
        `${(kilo ? wh / 1000 : wh).toLocaleString(LOCALE)} ${kilo ? "kWh" : "Wh"}`,
      ),
    );
  }
  grid.replaceChildren(...lines);
  for (const { all, t, to, name, node, parts: rects, reach, x } of bars) {
    let sum = 0;
    rects.forEach((rect, k) => {
      const low = y(sum),
        high = y((sum += all.parts[k])),
        gap = k && sum > all.parts[k] ? Math.min(2, (low - high) / 3) : 0; // a line of paper between two parts
      rect.setAttribute("y", high);
      rect.setAttribute("height", Math.max(low - high - gap, 0));
    });
    rects[3].classList.toggle("sure", all.exact);
    // From the least to the most that the outlet can have given.
    const wide = Math.min(width / 4, 5),
      open = all.most != null && all.most - all.least > top / 100;
    reach.setAttribute(
      "d",
      open
        ? `M${x} ${y(all.least)}V${y(all.most)}M${x - wide} ${y(all.least)}h${2 * wide}M${x - wide} ${y(all.most)}h${2 * wide}`
        : "",
    );
    node.classList.toggle("now", t <= now && now < to);
    node.classList.toggle("empty", !all.total);
    const why = all.total ? "" : whyEmpty(t, to);
    node.classList.toggle("blind", why === HOLES.on);
    node.setAttribute("aria-label", `${name}: ${all.total ? amountOf(all).filter(Boolean).join(", ") : why}`);
  }
}
/** Why there is nothing in a while: it has not come, the PC was off or nobody was measuring. */
function whyEmpty(from, to) {
  if (from > Date.now() / 1000) return L("Todavía no llegó", "It has not come yet");
  if (!uptime) return L("Sin datos", "No data");
  const on = stretchesOf(from, to)
    .filter(([, , how]) => how === "on" || how === "unknown")
    .reduce((sum, [a, b]) => sum + b - a, 0);
  return on >= HOLE ? HOLES.on : HOLES.off;
}
/** What the bars say, in a sentence with their own figures: how much, how it is spread and which one stands out. */
function sayBars(all, marks) {
  if (!all.total) return "";
  const spent = drawn.bars.filter((bar) => bar.all.total),
    best = spent.reduce((a, b) => (b.all.total > a.all.total ? b : a)),
    about = aboutOf(all),
    much = (one) => `${about}${rates.price ? fmtCost(one.cost.total, true) : fmtWh(one.total)}`;
  const each = {
      day: L("por hora prendida", "for each hour that it was on"),
      week: L("por día de uso", "for each day of use"),
      month: L("por día de uso", "for each day of use"),
      year: L("por mes", "per month"),
    }[kind],
    share = (value) => value / (kind === "day" ? all.on / 3600 || 1 : spent.length);
  const say = [
    L(
      `${about}${fmtWh(all.total)}: unos ${rates.price ? fmtCost(share(all.cost.total), true) : fmtWh(share(all.total))} ${each}.`,
      `${about}${fmtWh(all.total)}: some ${rates.price ? fmtCost(share(all.cost.total), true) : fmtWh(share(all.total))} ${each}.`,
    ),
  ];
  if (spent.length > 1)
    say.push(
      kind === "day"
        ? L(
            `La hora que más usó fue de ${clock(best.t * 1000)} a ${clock(best.to * 1000)}, con ${much(best.all)}.`,
            `The hour that used the most was from ${clock(best.t * 1000)} to ${clock(best.to * 1000)}, with ${much(best.all)}.`,
          )
        : L(
            `${kind === "year" ? `El mes que más usó fue ${best.name.toLowerCase()}` : `El día que más usó fue el ${dayNamed(best.t)}`}, con ${much(best.all)}.`,
            `The ${kind === "year" ? "month" : "day"} that used the most was ${kind === "year" ? best.name : dayNamed(best.t)}, with ${much(best.all)}.`,
          ),
    );
  return say.join(" ");
}
let pointed = null;
function pointBar(bar) {
  pointed = bar;
  const tip = $("bar-tip");
  for (const each of drawn.bars) each.node.classList.toggle("on", each === bar);
  tip.style.display = bar ? "block" : "none";
  if (!bar) return;
  const { all } = bar,
    [energy, cost] = amountOf(all);
  tip.replaceChildren(
    el("div", {}, bar.name),
    ...(!all.total
      ? [tipRow(whyEmpty(bar.t, bar.to), "")]
      : [
          ...GROUPS.map(
            (group, k) => all.parts[k] >= 0.05 && tipRow([swatchOf(k, all), group.name], fmtWh(all.parts[k])),
          )
            .filter(Boolean)
            .toReversed(),
          tipRow(all.estimated ? L("En el enchufe", "At the outlet") : L("Medido", "Measured"), energy, "total"),
          ...(cost ? [tipRow(L("Costo", "Cost"), cost)] : []),
          ...(programsOn()
            ? frontBetween(bar.t, bar.to)
                .slice(0, 1)
                .map(([[, name], seconds]) =>
                  tipRow(L(`Más en uso: ${name}`, `Most in use: ${name}`), duration(seconds * 1000)),
                )
            : []),
        ]),
  );
  placeTip(bar.x);
}
function placeTip(at) {
  const tip = $("bar-tip"),
    room = $("plot").clientWidth,
    wide = tip.offsetWidth,
    x = at * U;
  tip.style.left = `${x + 16 + wide > room ? Math.max(x - 16 - wide, 0) : x + 16}px`;
}
function pointFlag(flag) {
  const tip = $("bar-tip");
  if (flag) pointBar(null);
  tip.style.display = flag ? "block" : "none";
  if (!flag) return;
  tip.replaceChildren(
    el("div", {}, flag.text),
    el("div", {}, el("span", {}, upper(momentSince(flag.t * 1000)))),
    L("Tocala para ver el antes y el después.", "Click it to see before and after."),
  );
  placeTip(flag.x);
}
/** The fourth group is estimated, unless a smart plug saw it. */
const swatchClass = (k, all) => (k === 3 && !all.exact ? "sw hatched" : "sw");
function swatchOf(k, all) {
  const i = el("i", { className: swatchClass(k, all) });
  i.style.setProperty("--c", `var(${GROUPS[k].color})`);
  return i;
}

/* The bill of the period. */
function fillBill(all, marks, current) {
  const [energy, cost] = amountOf(all),
    empty = !all.total;
  setText($("bill-main"), empty ? "—" : upper(cost || energy));
  setText(
    $("bill-second"),
    empty
      ? L("Sin consumo guardado", "Nothing was saved")
      : cost
        ? `${energy} ${all.estimated ? L("en el enchufe", "at the outlet") : L("medidos", "measured")}`
        : all.estimated
          ? L("En el enchufe", "At the outlet")
          : L("Medidos por los sensores", "Measured by the sensors"),
  );
  fillTable(
    $("bill"),
    GROUPS.map((group, k) => [group, k])
      .filter(([, k]) => all.parts[k] >= 0.05)
      .map(([{ name, color }, k]) => {
        const rough = k === 3 && !all.exact ? "≈ " : "";
        return [
          [name, `${nf0.format((all.parts[k] / all.total) * 100)} %`],
          { swatch: swatchClass(k, all), color },
          `${rough}${fmtWh(all.parts[k])}`,
          ...(rates.price ? [`${rough}${fmtCost(all.cost.parts[k], true)}`] : []),
        ];
      }),
  );
  const than = {
    day: L("ayer a esta hora", "yesterday at this time"),
    week: L("la semana pasada a esta altura", "last week by now"),
    month: L("el mes pasado a esta altura", "last month by now"),
    year: L("el año pasado a esta altura", "last year by now"),
  };
  const end =
    kind === "month" && current ? Ledger.project(hours, rates, marks[0], marks.at(-1), Date.now() / 1000) : null;
  const facts = empty
    ? []
    : [
        all.estimated &&
          !all.exact && [
            L("Medido por los sensores", "Measured by the sensors"),
            [fmtWh(all.measured), rates.price && fmtCost(all.cost.measured)].filter(Boolean).join(", "),
          ],
        all.on >= 60 && [L("Prendida", "On"), duration(all.on * 1000)],
        all.alone >= 60 && [
          L("Prendida sin usar", "On, but not in use"),
          [
            duration(all.alone * 1000),
            rates.price && L(`${fmtCost(all.cost.wasted, true)} o más`, `${fmtCost(all.cost.wasted, true)} or more`),
          ]
            .filter(Boolean)
            .join(", "),
        ],
        ...all.heat.map(
          (heat, i) =>
            heat && [
              `${GROUPS[i].name}, ${L("temperatura", "temperature")}`,
              L(
                `${celsius(heat.average)}, hasta ${celsius(heat.highest)}`,
                `${celsius(heat.average)}, up to ${celsius(heat.highest)}`,
              ),
            ],
        ),
        kind === "month" &&
          budgetShare(all) != null && [
            L("De tu presupuesto", "Of your budget"),
            `${nf0.format(budgetShare(all) * 100)} %`,
          ],
        end && [
          L("A este paso, el mes cierra en", "At this pace, the month will end at"),
          amountOf(end)[1] || amountOf(end)[0],
        ],
      ].filter(Boolean);
  const list = $("bill-facts"),
    versus = empty ? "" : against(kind, new Date(marks[0] * 1000 + 3.6e6), (current ? than : BEFORE)[kind]);
  list.replaceChildren(
    ...facts.map(([name, value]) => el("div", {}, el("dt", {}, name), el("dd", {}, value))),
    ...(versus ? [el("div", { className: "versus" }, el("dd", {}, versus))] : []),
  );
  if (!rates.price) askPrice($("bill-note"));
  else
    setLinked(
      $("bill-note"),
      empty
        ? ""
        : [
            all.estimated &&
              all.most == null &&
              L(
                "El estimado del enchufe se guarda desde la versión 0.7: de lo anterior solo se sabe el mínimo.",
                "The estimate of the outlet is kept since version 0.7: only the least is known of what came before.",
              ),
            all.alone >= 60 &&
              L(
                "«Sin usar» es más de 10 minutos sin tocar el teclado ni el mouse, sin que ningún programa le pida a Windows que no se duerma.",
                "“Not in use” is more than 10 minutes without a key or the mouse, and with no program asking Windows to stay awake.",
              ),
          ]
            .filter(Boolean)
            .map((text) => `${text} `)
            .join("") + (remote ? "" : L("Precio: ", "Price: ")),
      remote ? null : [L(`${money.format(rates.price)} el kWh`, `${money.format(rates.price)} per kWh`), "#price"],
    );
}

/* What it is equal to. */
const APPLIANCES = "https://www.argentina.gob.ar/enre/uso-eficiente-y-seguro/consumo-basico-electrodomesticos";
const CARBON = "https://ourworldindata.org/grapher/carbon-intensity-electricity";
/** Watt-hours in an hour of use, as published by the ENRE, the regulator of electricity in Argentina. */
const THINGS = [
  { sign: "lamp", wh: 9, name: L("una lámpara LED de 9 W prendida", "a 9 W LED lamp") },
  { sign: "fridge", wh: 90, name: L("una heladera con freezer", "a fridge with a freezer") },
  {
    sign: "air",
    wh: 1048,
    name: L("un aire acondicionado inverter de 3500 frigorías", "an inverter air conditioner of 14,000 BTU"),
  },
];
/** Grams of CO2, with the other gases counted as CO2, of a kWh in each country during 2025. From Ember, by way of Our World in Data. */
const GRID = {
  AR: 346,
  UY: 80,
  CL: 289,
  BR: 110,
  PY: 25,
  BO: 481,
  PE: 238,
  CO: 187,
  EC: 159,
  VE: 86,
  MX: 474,
  CR: 24,
  PA: 221,
  GT: 301,
  HN: 322,
  SV: 139,
  NI: 301,
  DO: 537,
  CU: 643,
  PR: 655,
  ES: 154,
  US: 384,
  CA: 191,
  GB: 217,
  IE: 257,
  AU: 525,
  NZ: 93,
  IN: 670,
  ZA: 699,
  PH: 588,
  DE: 330,
  FR: 41,
  IT: 285,
  PT: 128,
  NL: 254,
  BE: 150,
  CH: 39,
  AT: 117,
  PL: 589,
  SE: 35,
  NO: 28,
  DK: 114,
  FI: 57,
  JP: 477,
  KR: 417,
  CN: 525,
  TR: 475,
  ID: 680,
};
const WORLD = 458;
const longTime = (h) =>
  h < 1
    ? `${nf0.format(h * 60)} min`
    : h < 48
      ? `${nf0.format(h)} h`
      : L(`${nf0.format(h / 24)} días`, `${nf0.format(h / 24)} days`);
function fillEquals(all) {
  const grams = GRID[meta.country] ?? WORLD,
    wh = all.estimated ? all.total : all.measured,
    kg = ((wh / 1000) * grams) / 1000;
  const items = [
    ...THINGS.map(({ sign, wh: each, name }) => [sign, longTime(wh / each), L(`de ${name}`, `of ${name}`)]),
    [
      "cloud",
      kg < 1 ? `${nf0.format(kg * 1000)} g` : `${(kg < 100 ? nf1 : nf0).format(kg)} kg`,
      L("de CO₂ para generar esa electricidad", "of CO₂ to make that electricity"),
    ],
  ];
  const list = $("equals-list");
  if (list.children.length !== items.length)
    list.replaceChildren(...items.map(([sign]) => el("li", {}, icon(sign), el("p", {}, el("b"), el("span")))));
  items.forEach(([, amount, name], i) => {
    const [b, span] = list.children[i].lastChild.children;
    setText(b, wh ? `≈ ${amount}` : "—");
    setText(span, name);
  });
  const place = GRID[meta.country]
      ? new Intl.DisplayNames(LOCALE, { type: "region" }).of(meta.country)
      : L("el mundo", "the world"),
    note = $("equals-note");
  const link = (href, text) => el("a", { href, target: "_blank", rel: "noopener noreferrer" }, text);
  if (!note.firstChild)
    note.append(
      L("Con los consumos que publica el ", "With the consumption published by "),
      link(APPLIANCES, L("ENRE", "ENRE, the regulator of Argentina")),
      L(
        ` y lo que emite la electricidad en ${place}, ${grams} g por kWh en 2025, según `,
        `, and what electricity emits in ${place}, ${grams} g per kWh in 2025, according to `,
      ),
      link(CARBON, "Ember"),
      ".",
    );
}

/* The same as a table, which is also how it goes to paper. */
function fillRows() {
  const spent = drawn.bars.filter((bar) => bar.all.total),
    rows = spent.map(({ name, all }) => [
      name,
      null,
      fmtWh(all.measured),
      all.estimated ? amountOf(all)[0] : "—",
      rates.price ? amountOf(all)[1] : "—",
      all.on >= 60 ? duration(all.on * 1000) : "—",
    ]);
  fillTable($("rows"), rows);
}
$("as-table").addEventListener("toggle", fillRows);

function renderHistory() {
  const size = rectOf($("plot"));
  if (!size.w || !money) return;
  const marks = sightMarks(),
    now = Date.now() / 1000,
    current = now < marks.at(-1);
  const key = JSON.stringify([kind, marks[0], Math.round(size.w), Math.round(size.h), flagsBetween(marks, 0, 1)]),
    fresh = key !== drawn.key;
  takePrograms(marks[0], marks.at(-1), current);
  if (!fresh && performance.now() - drawn.at < 5000 && drawn.at) return;
  if (fresh) {
    pointBar(null);
    drawn = { key, ...buildBars(marks, size.w, size.h) };
  }
  drawn.at = performance.now();
  for (const bar of drawn.bars) bar.all = used(bar.t, bar.to);
  fillBars(drawn, size.w, size.h);
  if (pointed) pointBar(pointed);
  const all = used(marks[0], marks.at(-1)),
    name = periodName(kind, marks);
  setText($("when"), name);
  setText($("bill-title"), kind === "day" && current ? L("Hoy", "Today") : name);
  $("earlier").disabled = !hours.length || hours[0][0] >= marks[0];
  $("later").disabled = current;
  setText(
    $("plot-say"),
    all.total
      ? ""
      : hoursState === "loading"
        ? L("Cargando", "Loading")
        : hoursState === "failed"
          ? L(
              "No se pudo leer el historial. Se vuelve a intentar en un minuto.",
              "The history could not be read. It will be tried again in a minute.",
            )
          : hours.length
            ? L("No hay nada guardado de este período", "There is nothing saved from this period")
            : L(
                "El historial empieza a llenarse a los pocos minutos de abrir wattscope",
                "The history starts to fill up a few minutes after opening wattscope",
              ),
  );
  setText($("bars-say"), sayBars(all, marks));
  setText(
    $("plot-note"),
    all.total && INSIDE[kind]
      ? L(
          `Tocá una barra para ver ese ${kind === "year" ? "mes" : "día"}.`,
          `Click a bar to see that ${kind === "year" ? "month" : "day"}.`,
        )
      : "",
  );
  const names = GROUPS.map(({ name }, k) => all.parts[k] >= 0.05 && [swatchOf(k, all), name]).filter(Boolean);
  if (all.total && all.most != null && !all.exact)
    names.push([
      el("i", { className: "sw bracket" }),
      L("Entre el mínimo y el máximo del enchufe", "Between the least and the most of the outlet"),
    ]);
  if (drawn.bars.some(({ node }) => node.classList.contains("blind")))
    names.push([el("i", { className: "sw blind" }), HOLES.on]);
  if (flagsBetween(marks, 0, 1).length)
    names.push([icon("flag"), L("Algo que cambiaste", "Something that you changed")]);
  $("bars-legend").replaceChildren(...names.map((each) => el("li", {}, ...each)));
  fillBill(all, marks, current);
  renderPrograms();
  showPicked();
  fillEquals(all);
  if ($("as-table").open) fillRows();
  renderAwake();
  renderChanges();
  renderBeside();
  renderHabits();
  renderDay(marks, current);
  renderLess();
  renderLeft();
  renderHouse();
}
/** Goes to the period of that kind where `date` is. */
function look(next, date) {
  kind = next;
  localStorage.setItem("wattscope.period", kind);
  $("kind").querySelector(`[value="${kind}"]`).checked = true;
  sight = date && date.getTime() / 1000 < Ledger.marks(kind, new Date())[0] ? date : null; // the current one goes on with the clock
  renderHistory();
  renderLog(true);
}
$("kind").addEventListener("change", (e) => look(e.target.value, sight));
$("earlier").addEventListener("click", () => look(kind, Ledger.move(kind, sight ?? new Date(), -1)));
$("later").addEventListener("click", () => look(kind, Ledger.move(kind, sight ?? new Date(), 1)));
new ResizeObserver(() => {
  if (page === "history") renderHistory();
}).observe($("plot"));

/* ---------- when it is used ---------- */
const WEEKS = 8;
let habitsDrawn = "";
function renderHabits() {
  const until = thisHour(),
    now = `${until},${hours[0]?.[0]},${hours.length}`;
  if (now === habitsDrawn) return;
  habitsDrawn = now;
  const known = Math.floor((Date.now() / 1000 - (hours[0]?.[0] ?? Date.now() / 1000)) / Ledger.DAY) + 1; // days of history
  const about = aboutOf(used(dayStart(7 * WEEKS))),
    say = (w) => (about ? roughW(w) : fmtW(w));
  const week = Ledger.habits(hours, dayStart(7 * WEEKS), until),
    flat = week.flat(),
    top = Math.max(...flat, 0),
    box = $("week");
  const dayName = (d, style) => new Date(2024, 0, 1 + d).toLocaleDateString(LOCALE, { weekday: style }); // that one was a Monday
  const cells = week.flatMap((day, d) => [
    el("span", {}, dayName(d, "short")),
    ...day.map((w, h) => {
      const cell = el("i", {
        title: `${upper(dayName(d, "long"))}, ${h} h: ${w == null ? L("todavía sin datos", "no data yet") : say(w)}`,
        className: w == null ? "unknown" : "",
      });
      if (w != null) cell.style.setProperty("--k", `${(top ? (w / top) * 100 : 0).toFixed(0)}%`);
      return cell;
    }),
  ]);
  box.replaceChildren(
    el("span"),
    ...Array.from({ length: 24 }, (_, h) => el("span", {}, h % 6 ? "" : `${h} h`)),
    ...cells,
  );
  const at = flat.indexOf(top),
    peak = L(
      `Lo más alto: los ${dayName(Math.floor(at / 24), "long")} a las ${at % 24} h, con ${say(top)} de promedio.`,
      `The highest is on ${dayName(Math.floor(at / 24), "long")}s at ${at % 24}:00, with ${say(top)} on average.`,
    );
  const so = known === 1 ? L("un día", "one day") : L(`${known} días`, `${known} days`);
  setText(
    $("week-note"),
    !top
      ? L("Aparece cuando haya una hora completa guardada.", "It shows up when a whole hour is saved.")
      : `${peak} ${flat.includes(null) ? L(`${known === 1 ? "Va" : "Van"} ${so} de historial: las horas vacías todavía no pasaron ninguna vez.`, `There ${known === 1 ? "is" : "are"} ${so} of history so far: the empty hours have not come yet.`) : L(`Promedio de ${known < 7 * WEEKS ? `tus ${so} de historial` : `las últimas ${WEEKS} semanas`}; con la PC apagada cuenta cero.`, `Average of ${known < 7 * WEEKS ? `your ${so} of history` : `the last ${WEEKS} weeks`}; with the PC off it counts as zero.`)}`,
  );
  box.setAttribute("aria-label", top ? peak : L("Sin datos todavía", "No data yet"));
  $("week-scale").hidden = !top;
  setText($("week-scale").lastChild, say(top));
}

/* ---------- paper ---------- */
let wasOpen = null;
addEventListener("beforeprint", () => {
  wasOpen ??= $("as-table").open;
  $("as-table").open = true;
  fillRows();
});
addEventListener("afterprint", () => {
  $("as-table").open = wasOpen;
  wasOpen = null;
});
$("print").addEventListener("click", () => print());
