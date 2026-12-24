/* ---------- sessions ---------- */
// The collector keeps them, so one goes on with the page closed and a phone sees the same ones.
let sessions = { since: 0, parts: {}, running: null, edition: 0 },
  saved = [],
  savedAt = null,
  wholeLog = false;
const starters = document.querySelectorAll("[data-session]"); // the button is on two pages
/** This device can begin, finish and name them: a phone, only if it was allowed on the PC. */
const canControl = () => !remote || meta?.config.phone_control === "on";
function duration(ms) {
  const min = Math.floor(ms / 60000);
  if (min < 1) return `${Math.floor(ms / 1000)} s`;
  return min < 60
    ? `${min} min`
    : min < 6000
      ? `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ""}`
      : `${nf0.format(min / 60)} h`;
}
/** What it used, at the price of the day when it began. */
const usedBy = ({ start, energy }) => Ledger.sum([[start / 1000, ...energy]], rates);
const averageOf = (all, ms) =>
  ms > 0 ? `${all.measured ? "" : "≈ "}${nf0.format((all.measured || all.total) / (ms / 3.6e6))} W` : "—";
async function askSession(...lines) {
  const res = await fetch("/session", { method: "POST", body: lines.join("\n") }).catch(() => null);
  if (!res?.ok)
    setText(
      $("session-text"),
      res?.status === 403
        ? L(
            "La PC ya no deja manejar las sesiones desde acá.",
            "The PC no longer lets sessions be controlled from here.",
          )
        : NO_ANSWER,
    );
  return res?.ok;
}
for (const button of starters)
  button.addEventListener("click", () => {
    for (const each of starters) each.disabled = true; // the answer comes with the next reading
    askSession(sessions.running ? "finish" : "start");
  });
function takeSessions(fresh) {
  sessions = fresh;
  if (savedAt !== fresh.edition) loadSessions(fresh.edition);
}
async function loadSessions(edition) {
  try {
    const res = await fetch("/sessions");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    saved = (await res.json()).toReversed(); // the latest one first
    savedAt = edition;
    render();
  } catch {
    /* it is asked for again with the next news */
  }
}
/** The running one until now: how long and how much. */
function runningNow(s) {
  const { start, before } = sessions.running,
    ms = Math.max(s.t - start, 0);
  return { ms, all: usedBy({ start, energy: s.used.map((wh, i) => Math.max(wh - before[i], 0)) }) };
}
function renderStarters(s) {
  for (const button of starters) {
    button.disabled = !watts && !sessions.running;
    setText(button, sessions.running ? L("Terminar", "Finish") : L("Empezar", "Start"));
  }
}
/** On the first page, in two lines. */
function renderBrief(s) {
  renderStarters(s);
  if (sessions.running) {
    const { ms, all } = runningNow(s);
    setText($("brief-main"), duration(ms));
    setText(
      $("brief-second"),
      [
        `${averageOf(all, ms)} ${L("de promedio", "on average")}`,
        fmtWh(all.measured),
        rates.price && fmtCost(all.cost.measured),
      ]
        .filter(Boolean)
        .join(", "),
    );
  } else {
    setText($("brief-main"), L("Ninguna", "None"));
    setText(
      $("brief-second"),
      L("Mide aparte una partida, un render o una descarga.", "Measures a game, a render or a download on its own."),
    );
  }
}
function renderSession(s) {
  const { running } = sessions;
  renderStarters(s);
  $("session-card").dataset.state = running ? "running" : "done";
  setText(
    $("session-text"),
    running?.auto
      ? L(
          `Empezó sola ${momentSince(running.start)}, al abrir ${running.auto}. Termina cuando lo cierres.`,
          `It began by itself ${momentSince(running.start)}, when ${running.auto} was opened. It ends when you close it.`,
        )
      : running
        ? L(
            `Empezó ${momentSince(running.start)}. Sigue aunque cierres la página.`,
            `It started ${momentSince(running.start)}. It goes on even if you close the page.`,
          )
        : L(
            "Para saber cuánto gasta una partida, un render o una noche de descargas.",
            "To know how much a game, a render or a night of downloads uses.",
          ),
  );
  const marks = $("marks");
  marks.hidden = !running;
  if (!running) return;
  const { ms, all } = runningNow(s);
  const facts = [
    [L("Duración", "Duration"), duration(ms)],
    [L("Energía medida", "Measured energy"), fmtWh(all.measured)],
    [L("Promedio", "Average"), averageOf(all, ms)],
    [L("Costo", "Cost"), rates.price ? fmtCost(all.cost.measured) : "—"],
  ];
  if (!marks.children.length) marks.append(...facts.map(() => el("div", {}, el("dt"), el("dd"))));
  facts.forEach(([name, value], i) => {
    setText(marks.children[i].firstChild, name);
    setText(marks.children[i].lastChild, value);
  });
}

/* The ones that begin by themselves when a chosen program opens. */
let known = null,
  autoDrawn = ""; // `known`: the programs that were in front some time, as `[file, name]`
async function loadKnown() {
  const res = await fetch("/programs?used").catch(() => null);
  if (res?.ok) known = (await res.json()).filter(([exe]) => exe !== "windows");
  renderAuto();
}
function chooseAuto(files) {
  saveConfig({ auto: files.join("|") }).catch((err) => setText($("auto-say"), reasonOf(err)));
}
function renderAuto() {
  if (remote) return;
  const on = programsOn(),
    chosen = meta.config.auto ? meta.config.auto.split("|") : [],
    drawn = JSON.stringify([on, chosen, known]);
  if (drawn === autoDrawn) return;
  autoDrawn = drawn;
  if (on && !known) {
    known = [];
    loadKnown();
  }
  const say = $("auto-say"),
    others = (known ?? []).filter(([exe]) => !chosen.includes(exe)).sort(([, a], [, b]) => a.localeCompare(b, LOCALE));
  if (!on)
    setLinked(
      say,
      L(
        "Una sesión puede empezar sola al abrir un juego. Para eso activá ",
        "A session can begin by itself when a game opens. For that, turn on ",
      ),
      [L("los programas", "the programs"), "#watching"],
      ".",
    );
  else
    setText(
      say,
      chosen.length
        ? L(
            "Empieza sola al abrir, y termina al cerrar:",
            "It begins by itself when one of these opens, and ends when it closes:",
          )
        : L(
            "Puede empezar sola al abrir un juego o un programa, y terminar cuando lo cerrás.",
            "It can begin by itself when a game or a program opens, and end when you close it.",
          ),
    );
  $("auto-list").hidden = !on || !chosen.length;
  $("auto-list").replaceChildren(
    ...chosen.map((exe) => {
      const name = known?.find(([file]) => file === exe)?.[1] || exe,
        drop = el(
          "button",
          { type: "button", ariaLabel: L(`Quitar ${name}`, `Remove ${name}`), title: L("Quitar", "Remove") },
          "×",
        );
      drop.addEventListener("click", () => chooseAuto(chosen.filter((other) => other !== exe)));
      return el("li", {}, name, drop);
    }),
  );
  $("auto-new").hidden = !on;
  $("auto-add").replaceChildren(
    el(
      "option",
      { value: "" },
      others.length
        ? L("Agregar un programa", "Add a program")
        : L("Abrilo una vez y aparece acá", "Open it once and it shows up here"),
    ),
    ...others.map(([exe, name]) => el("option", { value: exe }, name || exe)),
  );
}
$("auto-add").addEventListener("focus", loadKnown); // there may be new ones
$("auto-add").addEventListener("change", (e) => {
  if (e.target.value) chooseAuto([...(meta.config.auto ? meta.config.auto.split("|") : []), e.target.value]);
});

/* The finished ones: each can have a name, and the rows are only built again when something changed. */
const LOG_ROWS = 5;
let logDrawn = "",
  compared = []; // `compared`: when the ones that are side by side began
/** A button that deletes: the first press asks, and the second one, in a few seconds, does it. */
function sureOf(button, run) {
  const name = button.textContent;
  button.addEventListener("click", () => {
    if (button.dataset.sure) return run();
    button.dataset.sure = "yes";
    setText(button, L("¿Seguro?", "Sure?"));
    setTimeout(() => {
      delete button.dataset.sure;
      setText(button, name);
    }, 4000);
  });
}
const sessionDay = (one) =>
  new Date(one.start).toLocaleDateString(LOCALE, { weekday: "short", day: "numeric", month: "numeric" });
function logRow(one) {
  const all = usedBy(one),
    ms = one.end - one.start,
    [outlet, outletCost] = amountOf(all);
  const name = el("input", {
    type: "text",
    value: one.name,
    maxLength: 60,
    placeholder: L("Sin nombre", "No name"),
    readOnly: !canControl(),
    ariaLabel: L("Nombre de la sesión", "Name of the session"),
  });
  name.addEventListener("change", () => askSession("name", one.start, name.value));
  name.addEventListener("keydown", (e) => {
    if (e.key === "Enter") name.blur();
  });
  const drop = el("button", { type: "button", className: "only-pc" }, L("Borrar", "Delete"));
  sureOf(drop, () => askSession("delete", one.start));
  const both = el(
    "button",
    { type: "button", ariaPressed: String(compared.includes(one.start)) },
    L("Comparar", "Compare"),
  );
  both.addEventListener("click", () => {
    compared = compared.includes(one.start)
      ? compared.filter((start) => start !== one.start)
      : [...compared.slice(-1), one.start];
    logDrawn = "";
    renderLog(true);
    $("log").querySelector(`[data-start="${one.start}"] button`)?.focus();
  });
  const fact = (title, value, small = "") =>
    el("div", {}, el("dt", {}, title), el("dd", {}, value, ...(small ? [el("small", {}, small)] : [])));
  const row = el(
    "li",
    {},
    el(
      "div",
      { className: "log-name" },
      name,
      el("span", {}, `${sessionDay(one)}, ${clock(one.start)} ${L("a", "to")} ${clock(one.end)}`),
    ),
    el(
      "dl",
      {},
      fact(L("Duración", "Duration"), duration(ms)),
      fact(L("Promedio", "Average"), averageOf(all, ms)),
      fact(L("Medido", "Measured"), fmtWh(all.measured), rates.price ? fmtCost(all.cost.measured) : ""),
      ...(all.estimated && !all.exact ? [fact(L("En el enchufe", "At the outlet"), outlet, outletCost)] : []),
    ),
    el("div", { className: "log-do" }, both, drop),
  );
  row.dataset.start = one.start;
  return row;
}
/** The ones of the period in sight, or all of them. `now`: even if somebody is using the list. */
function renderLog(now = false) {
  const every = $("log-which").querySelector(":checked").value === "all",
    [from, to] = [sightMarks()[0], sightMarks().at(-1)].map((t) => t * 1000);
  const list = every ? saved : saved.filter((one) => one.start < to && one.end > from),
    drawn = JSON.stringify([
      list.map((one) => [one.start, one.name]),
      rates,
      currencyInput.value,
      wholeLog,
      every,
      compared,
      canControl(),
    ]);
  if (drawn === logDrawn || !money || (!now && $("log").contains(document.activeElement))) return;
  logDrawn = drawn;
  $("log-box").hidden = !saved.length;
  setText(
    $("log-period"),
    {
      day: L("De este día", "Of this day"),
      week: L("De esta semana", "Of this week"),
      month: L("De este mes", "Of this month"),
      year: L("De este año", "Of this year"),
    }[kind],
  );
  $("log").hidden = !list.length;
  $("log").replaceChildren(...list.slice(0, wholeLog ? undefined : LOG_ROWS).map(logRow));
  setText(
    $("log-say"),
    !list.length
      ? L(
          `Ninguna en este período. En total hay ${saved.length}.`,
          `None in this period. There are ${saved.length} in total.`,
        )
      : saved.length > 1 && !compared.length
        ? L(
            "Tocá «Comparar» en dos para verlas una al lado de la otra.",
            "Press “Compare” on two of them to see them side by side.",
          )
        : compared.length === 1
          ? L("Elegí otra para compararlas.", "Choose another one to compare them.")
          : "",
  );
  $("log-all").hidden = list.length <= LOG_ROWS || wholeLog;
  setText($("log-all"), L(`Ver las ${list.length}`, `See all ${list.length}`));
  renderVersus();
}
$("log-which").addEventListener("change", () => renderLog(true));

/**
 * Fills a table of two columns and their difference, the second against the first. A row has `name`,
 * `values`, how to `say` one, how to say the `gap` between both, `share` to add it as a percentage,
 * the `least` that counts, and a `color` to draw a bar too. `difference` is one already worked out.
 */
function fillSides(body, rows) {
  const top = Math.max(...rows.filter(({ color }) => color).flatMap(({ values }) => values));
  body.replaceChildren(
    ...rows.map(({ name, color, values, say, gap = say, share, least = 0.05, difference }) => {
      const [a, b] = values ?? [0, 0],
        by = b - a,
        sign = by > 0 ? "+" : "−",
        percent = share && a ? Math.round((Math.abs(by) / a) * 100) : 0;
      const cells = (values ?? ["", ""]).map((value) => {
        const line = el("i", { className: "bar-line" }, el("i"));
        if (color) {
          line.firstChild.style.width = `${(value / top) * 100}%`;
          line.style.setProperty("--c", `var(${color})`);
        }
        return el("td", {}, say ? say(value) : value, ...(color ? [line] : []));
      });
      return el(
        "tr",
        {},
        el("th", { scope: "row" }, name),
        ...cells,
        el(
          "td",
          {},
          difference ??
            (Math.abs(by) < least ? "=" : `${sign}${gap(Math.abs(by))}${percent ? `, ${sign}${percent}\u00a0%` : ""}`),
        ),
      );
    }),
  );
}
/** Two sessions side by side: the first column is the one from before. */
function renderVersus() {
  const pair = compared
      .map((start) => saved.find((one) => one.start === start))
      .filter(Boolean)
      .sort((a, b) => a.start - b.start),
    box = $("versus");
  box.hidden = pair.length < 2;
  if (box.hidden) return;
  [$("versus-a"), $("versus-b")].forEach((th, i) =>
    th.replaceChildren(
      el("b", {}, pair[i].name || L("Sin nombre", "No name")),
      el("small", {}, `${sessionDay(pair[i])}, ${clock(pair[i].start)}`),
    ),
  );
  const each = pair.map((one) => {
    const all = usedBy(one),
      h = (one.end - one.start) / 3.6e6;
    return { h, all, watts: [all.measured, ...one.energy.slice(4, 7)].map((wh) => wh / h), peaks: one.parts };
  });
  const hottest = (parts, sign) =>
      Math.max(
        ...Object.entries(parts)
          .filter(([key]) => key.startsWith(sign))
          .map(([, record]) => record[2] ?? -1),
      ),
    degrees = (sign) => each.map(({ peaks }) => hottest(peaks, sign)).map((c) => (c < 0 ? null : c));
  const rows = [
    ...[
      [L("Promedio medido", "Measured average"), "--ink"],
      ["CPU", "--cpu"],
      ["GPU", "--gpu"],
      ["RAM", "--ram"],
    ]
      .map(([name, color], k) => ({ name, color, values: each.map(({ watts }) => watts[k]), say: fmtW, share: true }))
      .filter(({ values }) => values.some((w) => w >= 0.05)),
    {
      name: L("Lo más alto medido", "The highest measured"),
      values: each.map(({ peaks }) => peaks.total?.[0] ?? null),
      say: fmtW,
      share: true,
    },
    { name: L("CPU, lo más caliente", "CPU, the hottest"), values: degrees("cpu"), say: celsius },
    { name: L("GPU, lo más caliente", "GPU, the hottest"), values: degrees("gpu"), say: celsius },
    {
      name: L("Energía medida por hora", "Measured energy per hour"),
      values: each.map(({ all, h }) => all.measured / h),
      say: fmtWh,
      share: true,
    },
    ...(rates.price
      ? [
          {
            name: L("Costo por hora", "Cost per hour"),
            values: each.map(({ all, h }) => all.cost.measured / h),
            say: (cost) => fmtCost(cost),
            least: 0.005,
          },
        ]
      : []),
    { name: L("Duración", "Duration"), values: each.map(({ h }) => h * 3.6e6), say: duration, least: 1000 },
  ].filter(({ values }) => !values.includes(null));
  fillSides($("versus-rows"), rows);
  setText(
    $("versus-note"),
    L(
      "La diferencia es de la segunda contra la primera. Se comparan los promedios y no la energía total, porque no duraron lo mismo.",
      "The difference is the second one against the first. The averages are compared and not the whole energy, because they did not last the same.",
    ),
  );
}
$("log-all").addEventListener("click", () => {
  wholeLog = true;
  renderLog(true);
});
$("log").addEventListener("focusout", () => setTimeout(() => renderLog()));

/* ---------- records ---------- */
/** The highest watts and temperature of a part, each as `[text, when]`. */
function recordOf(key, { parts } = sessions) {
  const [watts, wattsAt, degrees, degreesAt] = parts[key] ?? [];
  return [watts == null ? ["", 0] : [fmtW(watts), wattsAt], degrees == null ? ["", 0] : [celsius(degrees), degreesAt]];
}
const isToday = (ms) => ms / 1000 >= dayStart(0);
const moment = (ms) =>
  isToday(ms)
    ? clock(ms)
    : `${new Date(ms).toLocaleDateString(LOCALE, { day: "numeric", month: "numeric" })} ${clock(ms)}`;
/** "a las 21:04", or with its date if it was not today. */
const momentSince = (ms) =>
  isToday(ms) ? L(`a las ${clock(ms)}`, `at ${clock(ms)}`) : L(`el ${moment(ms)}`, `on ${moment(ms)}`);
function renderRecords(s) {
  const { running } = sessions,
    from = running ?? sessions;
  const named = [
    ["total", L("Toda la PC, lo medido", "The whole PC, as measured"), "--ink", "outlet"],
    ...parts(s).map((p) => [p.key, PART_NAMES[p.key] ?? p.name, p.color, p.sign]),
  ];
  const rows = named
    .filter(([key]) => from.parts[key])
    .map(([key, name, color, sign]) => {
      const [watts, degrees] = recordOf(key, from).map(([text, at]) => (text ? [text, moment(at)] : ["—"]));
      return [name, { color, sign }, watts, degrees];
    });
  $("records").hidden = !rows.length;
  if (!rows.length) return;
  setText(
    $("records-title"),
    running
      ? L("Lo más alto de esta sesión", "The highest of this session")
      : L(
          `Lo más alto desde que se abrió wattscope, ${momentSince(sessions.since)}`,
          `The highest since wattscope was opened, ${momentSince(sessions.since)}`,
        ),
  );
  fillTable($("records-body"), rows);
}
