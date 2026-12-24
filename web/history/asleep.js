/* ---------- if it slept by itself ---------- */
// The times that the PC was left on with nobody using it, and what would have been saved if Windows
// put it to sleep after a while. wattscope says how much; the one who changes it is the user.
const LEFT_DAYS = 30,
  LEFT_ENOUGH = 7,
  LEFT_WAITS = ["10", "15", "30", "60"]; // days that are looked at, and the ones that it takes to talk about a month
/** Watts of a PC that sleeps: from the best that there is to the most that Europe allows, with the network card awake. Regulation (EU) 617/2013. */
const ASLEEP_W = { desktop: [0.4, 5.7], portable: [0.4, 3.7] };
const NORM = "https://eur-lex.europa.eu/eli/reg/2013/617/2020-03-01/eng";
let leftOn = null,
  leftAt = 0,
  leftDrawn = "",
  leftFailed = false;
$("left-wait").querySelector(`[value="${checkedOr("left", LEFT_WAITS, "15")}"]`).checked = true;
async function loadLeft() {
  if (Date.now() - leftAt < 600_000) return;
  leftAt = Date.now();
  try {
    const res = await fetch(`/unused?${dayStart(LEFT_DAYS - 1)}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    leftOn = await res.json();
    leftFailed = false;
  } catch {
    leftFailed = true;
    leftAt = Date.now() - 540_000; // in a minute, again
  }
  leftDrawn = "";
  if (page === "history") {
    renderLess();
    renderLeft();
  }
}
/** What some of those hours used, minus what the PC uses while it sleeps. */
function savedBy(all) {
  const hours = all.on / 3600,
    [least, most] = ASLEEP_W[meta.portable ? "portable" : "desktop"].map((w) => w * hours),
    price = all.least ? all.cost.least / all.least : all.measured ? all.cost.measured / all.measured : 0;
  const lo = Math.max((all.estimated ? all.least : all.measured) - most, 0),
    hi = all.most == null || !all.estimated ? null : Math.max(all.most - least, lo);
  const total = hi == null ? lo : (lo + hi) / 2;
  return {
    ...all,
    least: lo,
    most: hi,
    total,
    estimated: true,
    exact: false,
    cost: { ...all.cost, least: lo * price, total: total * price, most: hi == null ? null : hi * price },
  };
}
const timesOver = (all, k) => {
  const over = (one) => ({
    ...one,
    least: one.least * k,
    total: one.total * k,
    most: one.most == null ? null : one.most * k,
  });
  return { ...over(all), cost: over(all.cost) };
};

function renderLeft() {
  loadLeft();
  const wait = Number(chosenIn($("left-wait"))),
    size = rectOf($("left-plot")),
    now = JSON.stringify([leftAt, leftFailed, wait, size, rates, hours.length, thisHour(), TEXT]);
  if (now === leftDrawn) return;
  leftDrawn = now;
  const from = Math.max(dayStart(LEFT_DAYS - 1), hours[0]?.[0] ?? Infinity),
    days = (Date.now() / 1000 - from) / Ledger.DAY,
    ready = leftOn && hours.length;
  $("left-box").hidden = !ready || !leftOn.times.length;
  setText(
    $("left-none"),
    !ready
      ? leftFailed
        ? L(
            "No se pudo leer el historial. Se vuelve a intentar en un minuto.",
            "The history could not be read. It will be tried again in a minute.",
          )
        : L("Cargando", "Loading")
      : leftOn.times.length
        ? ""
        : L(
            `Desde el ${dateText(from, { day: "numeric", month: "long" })} no quedó prendida sola ni una vez. No hay nada que ahorrar por acá.`,
            `Since ${dateText(from, { day: "numeric", month: "long" })} it was never left on by itself. There is nothing to save here.`,
          ),
  );
  if (!ready || !leftOn.times.length) return;

  const rows = Ledger.slept(leftOn.times, wait * 60),
    alone = Ledger.sum(leftOn.times.flat(), rates),
    all = Ledger.sum(rows, rates),
    monthly = days >= LEFT_ENOUGH;
  const saved = savedBy(all),
    [energy, cost] = amountOf(monthly ? timesOver(saved, LEFT_DAYS / days) : saved),
    while_ = monthly ? L("por mes", "a month") : L(`en ${duration(days * 864e5)}`, `in ${duration(days * 864e5)}`);
  setText($("left-main"), !all.on ? L("Nada", "Nothing") : upper(cost || energy));
  setText(
    $("left-second"),
    !all.on
      ? L("ningún rato fue tan largo", "no while was that long")
      : [cost && energy, while_].filter(Boolean).join(" "),
  );
  const many = leftOn.times.length;
  setText(
    $("left-say"),
    [
      L(
        `Quedó prendida sola ${many === 1 ? "una vez" : `${many} veces`}, ${duration(alone.on * 1000)} en total.`,
        `It was left on by itself ${many === 1 ? "once" : `${many} times`}, ${duration(alone.on * 1000)} in all.`,
      ),
      all.on
        ? L(
            `Si se durmiera a los ${wait} minutos, ${duration(all.on * 1000)} de esas las habría pasado suspendida.`,
            `If it went to sleep after ${wait} minutes, it would have slept through ${duration(all.on * 1000)} of them.`,
          )
        : L(`Nunca llegó a los ${wait} minutos.`, `It never got to ${wait} minutes.`),
    ].join(" "),
  );
  if (!rates.price) askPrice($("left-price"));
  else
    setText(
      $("left-price"),
      monthly
        ? ""
        : L(
            `Con una semana de historial, esto pasa a ser por mes.`,
            `With a week of history, this will be for a month.`,
          ),
    );
  // What Windows does today: that is what decides whether there is something to do.
  const after = leftOn.after,
    minutes = after && Math.round(after / 60),
    late = minutes && minutes <= wait;
  setText(
    $("left-windows"),
    !leftOn.can
      ? L(
          "Esta PC no sabe suspenderse, así que para ahorrar esto hay que apagarla.",
          "This PC does not know how to sleep, so to save this it has to be turned off.",
        )
      : after == null
        ? ""
        : !after
          ? L("Hoy Windows no la suspende nunca.", "Today Windows never puts it to sleep.")
          : L(
              `Hoy Windows la suspende a los ${minutes} minutos${late ? ", así que esto es de antes de ponerlo o de ratos en que algo se lo impidió" : ""}.`,
              `Today Windows puts it to sleep after ${minutes} minutes${late ? ", so this is from before that, or from whiles when something kept it awake" : ""}.`,
            ),
  );
  $("left-go").hidden = !leftOn.can || remote;
  drawLeft(rows, size);
}
/** A bar for each day: in use, by itself before going to sleep, and what it would have slept. */
function drawLeft(rows, { w: W, h: H }) {
  if (!W) return;
  const starts = Array.from({ length: LEFT_DAYS + 1 }, (_, i) => dayStart(LEFT_DAYS - 1 - i)),
    each = (W - MARGIN.l - MARGIN.r) / LEFT_DAYS,
    width = Math.min(each * 0.72, 26),
    base = H - MARGIN.b,
    y = (h) => base - (h / 24) * (base - MARGIN.t);
  const total = (list, a, b) =>
      list.reduce((sum, hour) => (hour[0] >= a && hour[0] < b ? sum + hour[9] / 3600 : sum), 0),
    pieces = leftOn.times.flat(),
    box = $("left-chart");
  const grid = svg(
    "g",
    { class: "grid" },
    ...[0, 6, 12, 18, 24].flatMap((h) => [
      svg("line", { x1: MARGIN.l, x2: W - MARGIN.r, y1: y(h), y2: y(h), class: h ? "" : "base" }),
      svg("text", { x: MARGIN.l - 8, y: y(h) + 4 }, `${h} h`),
    ]),
  );
  const bars = starts.slice(0, -1).map((t, i) => {
    const end = starts[i + 1],
      on = total(hours, t, end),
      alone = Math.min(total(pieces, t, end), on),
      slept = Math.min(total(rows, t, end), alone),
      x = MARGIN.l + each * i + (each - width) / 2,
      bar = svg("g", { class: "left-bar" });
    let high = 0;
    for (const [value, name] of [
      [on - alone, "used"],
      [alone - slept, "wait"],
      [slept, "slept"],
    ]) {
      bar.append(
        svg("rect", { class: name, x, width, y: y(high + value), height: Math.max(y(high) - y(high + value), 0) }),
      );
      high += value;
    }
    const say = (value) => duration(value * 3.6e6);
    bar.append(
      svg("rect", { class: "back", x: MARGIN.l + each * i, width: each, y: MARGIN.t, height: base - MARGIN.t }),
      svg(
        "title",
        {},
        `${upper(dateText(t, { weekday: "long", day: "numeric", month: "long" }))}: ${on < 0.02 ? L("sin datos", "no data") : L(`en uso ${say(on - alone)}, sola ${say(alone)}, dormida ${say(slept)}`, `in use for ${say(on - alone)}, by itself for ${say(alone)}, asleep for ${say(slept)}`)}`,
      ),
    );
    if (i % 7 === (LEFT_DAYS - 1) % 7)
      bar.append(
        svg(
          "text",
          { x: Math.min(MARGIN.l + each * (i + 0.5), W - 26), y: H - 8 },
          i === LEFT_DAYS - 1 ? L("hoy", "today") : dateText(t, { day: "numeric", month: "short" }).replace(".", ""),
        ),
      );
    return bar;
  });
  box.setAttribute("viewBox", `0 0 ${W} ${H}`);
  box.setAttribute("aria-label", $("left-say").textContent);
  box.replaceChildren(grid, ...bars);
}
$("left-wait").addEventListener("change", (e) => {
  localStorage.setItem("wattscope.left", e.target.value);
  renderLeft();
});
$("left-go").addEventListener("click", async () => {
  const res = await fetch("/sleep/settings", { method: "POST" }).catch(() => null),
    say = $("left-go-say");
  say.dataset.state = res?.ok ? "" : "error";
  setText(
    say,
    res?.ok
      ? L(
          "Se abrió la configuración de Windows. Al volver acá, esto se actualiza.",
          "The settings of Windows are open. When you come back here, this will be up to date.",
        )
      : res
        ? await res.text()
        : NO_ANSWER,
  );
  // What was chosen there shows when the page is seen again.
  if (res?.ok)
    addEventListener(
      "focus",
      () => {
        leftAt = 0;
        setText(say, "");
        renderLeft();
      },
      { once: true },
    );
});
$("left-norm").href = NORM;
new ResizeObserver(() => {
  if (page === "history" && leftOn) renderLeft();
}).observe($("left-plot"));
