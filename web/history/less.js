/* ---------- how to use less ---------- */
// What could be done, from what saves the most to what saves the least, worked out with what this PC did in the
// last 30 days. wattscope changes nothing by itself: it says how much, how it is done and where to try it.
const LESS_LIMIT = 0.75, // of what the video card uses at most
  LESS_LEAST = 0.01; // of what the PC uses: under this, it is not worth telling
let lessPrograms = { at: 0, rows: [], names: [] },
  lessDrawn = "";
/** The programs of these days, which have their own list: the one of the page is the one of the period in sight. */
async function loadLessPrograms(from) {
  if (!programsOn() || Date.now() - lessPrograms.at < 600_000) return;
  lessPrograms.at = Date.now();
  try {
    const res = await fetch(`/programs?${from}-${Math.round(Date.now() / 1000)}`);
    if (res.ok) lessPrograms = { at: Date.now(), ...(await res.json()) };
  } catch {
    lessPrograms.at = Date.now() - 540_000; // in a minute, again
  }
  lessDrawn = "";
  if (page === "history") renderLess();
}
/** What there is to do, each one with what it would save in a month, `{ wh, cost }`, without the ones that would hardly save anything. */
function savings(own, days) {
  const month = LEFT_DAYS / days,
    all = Ledger.sum(own, rates),
    found = [];
  const add = (one) => {
    if (one.save.wh * month > all.total * month * LESS_LEAST || one.save.cost > all.cost.total * LESS_LEAST)
      found.push({ ...one, save: { wh: one.save.wh * month, cost: one.save.cost * month } });
  };
  if (leftOn?.can && leftOn.times.length) {
    const wait = 15,
      asleep = leftOn.after && leftOn.after <= wait * 60,
      saved = savedBy(Ledger.sum(Ledger.slept(leftOn.times, wait * 60), rates));
    if (!asleep)
      add({
        id: "sleep",
        sign: "asleep",
        name: L(`Que se suspenda sola a los ${wait} minutos`, `Let it sleep by itself after ${wait} minutes`),
        why: L(
          "Es lo que usó prendida sin que nadie la tocara ni ningún programa la necesitara.",
          "It is what it used while it was on with nobody there and no program that needed it.",
        ),
        link: [L("Ver cómo se calcula", "See how it is worked out"), "#left"],
        save: { wh: saved.total, cost: saved.cost.total },
      });
  }
  const card = meta.gpus.length === 1 ? topOf("gpu0") : 0;
  if (card > 100)
    add({
      id: "limit",
      sign: "gpu",
      name: L(
        `Limitar la placa de video al ${nf0.format(LESS_LIMIT * 100)} %`,
        `Limit the video card to ${nf0.format(LESS_LIMIT * 100)} %`,
      ),
      why: L(
        `A fondo pierde ≈ ${nf0.format((1 - Math.cbrt(LESS_LIMIT)) * 100)} % de velocidad. Se pone con el programa de tu placa, como MSI Afterburner. Es lo mínimo: los picos de menos de una hora no entran en la cuenta.`,
        `At full work it loses ≈ ${nf0.format((1 - Math.cbrt(LESS_LIMIT)) * 100)} % of its speed. It is set with the program of your card, like MSI Afterburner. It is the least: peaks shorter than an hour are not counted.`,
      ),
      link: [L("Probalo con la tuya", "Try it with yours"), L("#parte-gpu0", "#part-gpu0")],
      save: Saving.worth(Saving.limited(own, card * LESS_LIMIT), rates),
    });
  const behind = Saving.behind(lessPrograms.rows).find(([place]) => {
    const [exe] = lessPrograms.names[place] ?? [];
    return exe && exe !== "windows";
  });
  if (behind)
    add({
      id: "close",
      sign: "off",
      name: L(
        `Cerrar ${programName(lessPrograms.names, behind[0])} cuando no lo usás`,
        `Close ${programName(lessPrograms.names, behind[0])} when you are not using it`,
      ),
      why: L(
        "Es lo que le hizo gastar a la PC sin ser la ventana en uso. Si lo dejás así a propósito, no cuenta.",
        "It is what it made the PC use without being the window in use. If you leave it like that on purpose, it does not count.",
      ),
      link: [L("Ver todos los programas", "See all the programs"), "#programs"],
      save: Saving.worth(behind[1], rates),
    });
  const moved = rates.bands ? Saving.moved(own, rates, Date.now() / 1000) : 0;
  if (moved)
    add({
      id: "hours",
      sign: "tag",
      name: L("Pasar lo pesado a la hora barata", "Take the heavy work to the cheap hours"),
      why: L(
        "Es lo que costó de más usarla en las horas caras. Descargas, renders y copias pueden esperar.",
        "It is what it cost more to use it in the dear hours. Downloads, renders and copies can wait.",
      ),
      link: [L("Ver tus precios", "See your prices"), "#price"],
      save: { wh: 0, cost: moved },
    });
  const size = ({ save }) => (rates.price ? save.cost : save.wh);
  return { found: found.sort((a, b) => size(b) - size(a)), all, month, size };
}
const lessAmount = ({ wh, cost }) => (rates.price ? `≈ ${fmtCost(cost, true)}` : `≈ ${fmtWh(wh)}`);
function renderLess() {
  loadLeft();
  const from = Math.max(dayStart(LEFT_DAYS - 1), hours[0]?.[0] ?? Infinity),
    days = (Date.now() / 1000 - from) / Ledger.DAY;
  if (hours.length) loadLessPrograms(dayStart(LEFT_DAYS - 1));
  const now = JSON.stringify([
    leftOn?.times.length,
    leftFailed,
    lessPrograms.at,
    rates,
    hours.length,
    thisHour(),
    topOf("gpu0"),
    programsOn(),
  ]);
  if (now === lessDrawn) return;
  lessDrawn = now;
  const early = !hours.length || days < 2 || (!leftOn && !leftFailed);
  $("less-box").hidden = early;
  if (early)
    return setText(
      $("less-say"),
      hoursState === "loading" || days >= 2
        ? L("Cargando", "Loading")
        : L(
            "Hacen falta dos días de historial para sacar la cuenta. Aparece solo.",
            "It takes two days of history to work it out. It shows up by itself.",
          ),
    );
  const own = Ledger.within(hours, from, Infinity),
    { found, all, month, size } = savings(own, days),
    sum = found.reduce((all, one) => all + size(one), 0),
    whole = (rates.price ? all.cost.total : all.total) * month;
  setText(
    $("less-say"),
    !found.length
      ? L(
          "Con lo que hiciste estos días no hay nada que se note en la boleta. Ya la usás bien.",
          "With what you did these days there is nothing that would show in the bill. You already use it well.",
        )
      : L(
          `Con ${found.length === 1 ? "esto" : "todo esto"} serían hasta ${lessAmount({ wh: sum, cost: sum })} menos por mes: el ${nf0.format((sum / whole) * 100)} % de lo que usa.`,
          `With ${found.length === 1 ? "this" : "all of this"} it would be up to ${lessAmount({ wh: sum, cost: sum })} less a month: ${nf0.format((sum / whole) * 100)} % of what it uses.`,
        ),
  );
  $("less-list").replaceChildren(
    ...found.map((one) => {
      const bar = el("i");
      bar.style.width = `${(size(one) / size(found[0])) * 100}%`;
      return el(
        "li",
        {},
        icon(one.sign),
        el(
          "div",
          {},
          el("h3", {}, one.name),
          el("p", {}, tied(one.why), " ", el("a", { href: one.link[1] }, one.link[0]), "."),
          el("div", { className: "bar-line" }, bar),
        ),
        el("p", { className: "less-amount" }, lessAmount(one.save), el("small", {}, L("por mes", "a month"))),
      );
    }),
  );
  // What has no single answer: how much each step down is worth while it does nothing.
  const calm = Ledger.profile(own, from, Infinity, rates).calm,
    ten = Saving.worth(
      own.map((hour) => [hour[0], (10 * hour[9]) / 3600]),
      rates,
    );
  $("less-calm").hidden = calm == null;
  if (calm != null)
    setText(
      $("less-calm"),
      L(
        `En sus horas más tranquilas usa ≈ ${wholeW(calm)}. Cada 10 W menos ahí son ${lessAmount({ wh: ten.wh * month, cost: ten.cost * month })} por mes: probá sacando lo que arranca con Windows, bajando los Hz del monitor en el escritorio o apagando las luces, y mirá el número de Ahora.`,
        `In its quietest hours it uses ≈ ${wholeW(calm)}. Each 10 W less there are ${lessAmount({ wh: ten.wh * month, cost: ten.cost * month })} a month: try taking out what starts with Windows, lowering the Hz of the monitor on the desktop or turning the lights off, and look at the figure in Now.`,
      ),
    );
  if (!rates.price) askPrice($("less-price"));
  else
    setText(
      $("less-price"),
      days < LEFT_ENOUGH
        ? L(
            `Sale de ${nf0.format(days)} días de historial: con más, va a ser más firme.`,
            `It comes from ${nf0.format(days)} days of history: with more, it will be firmer.`,
          )
        : "",
    );
}
