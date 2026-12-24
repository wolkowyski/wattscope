/* ---------- when it was on ---------- */
// Windows writes down when it starts, sleeps and stops, so this also knows the times when wattscope
// was not open, and the weeks before it was installed. The hours that were measured have as much ink
// as what the PC used in them.
let uptime = null,
  uptimeAt = 0,
  awakeDrawn = "";
async function loadUptime() {
  if (Date.now() - uptimeAt < 300_000) return;
  uptimeAt = Date.now();
  try {
    const res = await fetch("/uptime");
    if (res.ok) uptime = await res.json();
  } catch {
    uptimeAt = 0; /* the status at the top already says that wattscope is closed */
  }
  if (page === "history") {
    renderAwake();
    renderChanges();
    redrawDay();
  } else if (page === "now" && unrolled === 1) drawChart();
}
const HOW = {
  on: L("Prendida", "On"),
  asleep: L("Suspendida", "Asleep"),
  off: L("Apagada", "Off"),
  cut: L("Corte de luz o cuelgue", "Power cut or freeze"),
  unknown: L("Sin datos", "No data"),
};
/** What the PC did between two moments, one stretch after the other: `[from, to, kind]`. */
function stretchesOf(from, to) {
  const now = Date.now() / 1000,
    end = Math.min(to, now),
    found = [];
  const add = (a, b, kind) => {
    if (b > a) found.push([a, b, kind]);
  };
  let at = from;
  if (uptime.since > at) {
    add(at, Math.min(uptime.since, end), "unknown");
    at = Math.min(uptime.since, end);
  }
  for (const [a, b, kind] of uptime.gaps) {
    if (b <= at || a >= end) continue;
    add(at, a, "on");
    add(Math.max(a, at), Math.min(b, end), kind);
    at = Math.max(at, Math.min(b, end));
  }
  add(at, end, "on");
  return found;
}
/** The average watts of each hour between two moments while the PC was on, by when it begins. */
const paceOf = (from, to) =>
  new Map(
    Ledger.within(hours, hourOf(from), to)
      .filter((hour) => hour[9] >= 60)
      .map((hour) => {
        const all = Ledger.sum([hour], rates);
        return [hour[0], { watts: (all.total / hour[9]) * 3600, about: aboutOf(all) }];
      }),
  );
/** A while with the PC on, hour by hour: what it used in each one, or that nobody was measuring. */
function inkOf(from, to, paces) {
  const found = [];
  for (let a = from; a < to;) {
    const hour = hourOf(a),
      b = Math.min(hour + 3600, to),
      pace = paces.get(hour);
    found.push([a, b, pace || b - a < HOLE ? "on" : "blind", pace]);
    a = b;
  }
  return found;
}
function renderAwake() {
  loadUptime();
  const marks = sightMarks(),
    none = !uptime || kind === "year",
    days = kind === "day" ? [marks[0], marks.at(-1)] : marks;
  $("times").dataset.kind = none ? "" : kind;
  $("times-on").hidden = $("times-say").hidden = none;
  if (none) setText($("awake-verdict"), "");
  if (none) return;
  const now = `${uptimeAt}|${days}|${Math.floor(Date.now() / 60_000)}|${hours.length}|${rates.price}`;
  if (now === awakeDrawn) return;
  awakeDrawn = now;
  const paces = paceOf(days[0], days.at(-1)),
    top = Math.max(...[...paces.values()].map(({ watts }) => watts), 0);
  const single = days.length === 2,
    whole = days
      .slice(0, -1)
      .filter((from) => from <= Date.now() / 1000)
      .map((from, i) => ({ from, to: days[i + 1], list: stretchesOf(from, days[i + 1]) }));
  $("awake-rows").classList.toggle("single", single);
  $("awake-rows").replaceChildren(
    ...whole.map(({ from, to, list }) => {
      const name = dateText(from, { weekday: "short", day: "numeric" }),
        long = upper(dateText(from, { weekday: "long", day: "numeric", month: "long" }));
      const bar = el(
        "div",
        { className: "awake-bar", role: "img" },
        ...list
          .flatMap(([a, b, how]) => (how === "on" ? inkOf(a, b, paces) : [[a, b, how]]))
          .map(([a, b, how, pace]) => {
            const one = el("i", {
              className: how === "off" ? "down" : how,
              title: `${clock(a * 1000)} ${L("a", "to")} ${clock(b * 1000)}: ${pace ? `${pace.about}${wholeW(pace.watts)}` : how === "blind" ? L("prendida, sin medir", "on, not measured") : HOW[how].toLowerCase()}`,
            });
            Object.assign(one.style, {
              left: `${((a - from) / (to - from)) * 100}%`,
              width: `${((b - a) / (to - from)) * 100}%`,
            });
            if (how === "on") one.style.setProperty("--k", `${(18 + 82 * (pace ? pace.watts / top : 0)).toFixed(0)}%`);
            return one;
          }),
      );
      const on = list.filter(([, , how]) => how === "on").reduce((sum, [a, b]) => sum + b - a, 0);
      bar.ariaLabel = `${long}: ${L(`prendida ${duration(on * 1000)}`, `on for ${duration(on * 1000)}`)}`;
      const open = el(
        "button",
        {
          type: "button",
          title: L("Ver ese día de cerca", "See that day up close"),
          ariaLabel: `${long}, ${L("ver ese día de cerca", "see that day up close")}`,
        },
        name,
      );
      open.addEventListener("click", () => {
        look("day", new Date(from * 1000));
        $("day").scrollIntoView();
      });
      return el(
        "div",
        { className: "awake-row" },
        ...(single ? [] : [open]),
        bar,
        ...(single ? [] : [el("span", {}, on >= 60 ? duration(on * 1000) : "—")]),
      );
    }),
    el(
      "div",
      { className: "awake-hours", ariaHidden: "true" },
      ...(single ? [] : [el("span")]),
      el(
        "p",
        {},
        ...[0, 6, 12, 18, 24].map((h) => {
          const mark = el("span", {}, `${h} h`);
          mark.style.left = `${(h / 24) * 100}%`;
          return mark;
        }),
      ),
      ...(single ? [] : [el("span")]),
    ),
  );
  const all = stretchesOf(days[0], days.at(-1)),
    of = (how) => all.filter(([, , each]) => each === how),
    long = (list) => list.reduce((sum, [a, b]) => sum + b - a, 0);
  // It started as many times as it came back from being off, also from the night before.
  const starts = all.filter(([, , how], i) => how === "on" && ["off", "cut"].includes(all[i - 1]?.[2])),
    cuts = of("cut"),
    on = long(of("on")),
    when = (t) =>
      single
        ? clock(t * 1000)
        : L(`el ${dayNamed(t)} a las ${clock(t * 1000)}`, `on ${dayNamed(t)} at ${clock(t * 1000)}`);
  const [hour, best] = [...paces].reduce((a, b) => (!a[1] || b[1].watts > a[1].watts ? b : a), [0, null]),
    h = new Date(hour * 1000).getHours();
  $("awake-scale").hidden = !best;
  if (best) setText($("awake-scale").lastChild, `${best.about}${wholeW(best.watts)}`);
  $("awake-blind").hidden = !$("awake-rows").querySelector(".blind");
  setText(
    $("awake-verdict"),
    [
      L(
        `Prendida ${duration(on * 1000)}${starts.length ? `, y arrancó ${starts.length === 1 ? "una vez" : `${starts.length} veces`}` : ""}.`,
        `On for ${duration(on * 1000)}${starts.length ? `, and it started ${starts.length === 1 ? "once" : `${starts.length} times`}` : ""}.`,
      ),
      best &&
        (single
          ? L(
              `La hora que más usó fue de ${h} a ${h + 1} h, con ${best.about}${wholeW(best.watts)} de promedio.`,
              `The hour that used the most was from ${h}:00 to ${h + 1}:00, with ${best.about}${wholeW(best.watts)} on average.`,
            )
          : L(
              `La hora que más usó fue el ${dayNamed(hour)}, de ${h} a ${h + 1} h, con ${best.about}${wholeW(best.watts)} de promedio.`,
              `The hour that used the most was on ${dayNamed(hour)}, from ${h}:00 to ${h + 1}:00, with ${best.about}${wholeW(best.watts)} on average.`,
            )),
    ]
      .filter(Boolean)
      .join(" "),
  );
  const measured = used(days[0], days.at(-1)).on,
    missed = hours.length ? on - measured - Math.max(Math.min(hours[0][0], Date.now() / 1000) - days[0], 0) : 0;
  setText(
    $("awake-say"),
    [
      of("asleep").length &&
        L(`Suspendida ${duration(long(of("asleep")) * 1000)}.`, `Asleep for ${duration(long(of("asleep")) * 1000)}.`),
      cuts.length &&
        L(
          `${cuts.length === 1 ? "Se apagó de golpe una vez" : `Se apagó de golpe ${cuts.length} veces`}: ${cuts
            .slice(0, 4)
            .map(([a]) => when(a))
            .join(", ")}${cuts.length > 4 ? ` y ${cuts.length - 4} más` : ""}.`,
          `It went off all of a sudden ${cuts.length === 1 ? "once" : `${cuts.length} times`}: ${cuts
            .slice(0, 4)
            .map(([a]) => when(a))
            .join(", ")}${cuts.length > 4 ? ` and ${cuts.length - 4} more` : ""}.`,
        ),
      missed > 1800 &&
        L(
          `wattscope no midió ${duration(missed * 1000)} de ese tiempo porque estaba cerrado: con «Iniciar con Windows», en el ícono de al lado del reloj, no se pierde nada.`,
          `wattscope did not measure ${duration(missed * 1000)} of that time because it was closed: with “Start with Windows”, on the icon next to the clock, nothing is missed.`,
        ),
    ]
      .filter(Boolean)
      .join(" "),
  );
}
