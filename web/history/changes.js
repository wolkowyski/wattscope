/* ---------- what changed ---------- */
/** The period in sight and the one before it until the same point, or null without a whole one to compare with. */
function comparedPeriods() {
  const date = sight ?? new Date(),
    marks = sightMarks(),
    before = Ledger.marks(kind, Ledger.move(kind, date, -1));
  if (!hours.length || hours[0][0] > before[0]) return null;
  const until = Math.min(thisHour(), marks.at(-1)),
    ended = until === marks.at(-1);
  if (until <= marks[0]) return null;
  const end = ended ? before.at(-1) : Math.min(before[0] + until - marks[0], before.at(-1)),
    now = used(marks[0], until),
    then = used(before[0], end);
  // Windows knows when it was on better than the history, which only has the time that wattscope was open.
  const known = uptime && uptime.since <= before[0],
    on = known
      ? [
          [marks[0], until],
          [before[0], end],
        ].map(([a, b]) =>
          stretchesOf(a, b)
            .filter(([, , how]) => how === "on")
            .reduce((sum, [c, d]) => sum + d - c, 0),
        )
      : [now.on, then.on];
  return now.total && then.total ? { now, then, marks, on } : null;
}
/** What is different: how much and of what, from what matters the most. */
function renderChanges() {
  const pair = comparedPeriods(),
    list = $("changes-list");
  $("changes-none").hidden = !!pair;
  list.hidden = !pair;
  if (!pair) {
    setText(
      $("changes-none"),
      L(
        "Hace falta un período anterior entero para comparar. Aparece solo.",
        "It needs a whole period before this one to compare. It shows up by itself.",
      ),
    );
    return;
  }
  const { now, then, marks, on } = pair,
    than = BEFORE[kind];
  const by = Math.round((now.total / then.total - 1) * 100),
    pace = (all) => (all.on ? (all.total / all.on) * 3600 : 0),
    says = [];
  const say = (figure, about) => says.push([figure, about]),
    more = (figure, up) => `${figure} ${up ? L("más", "more") : L("menos", "less")}`;
  if (Math.abs(by) < 1)
    say(L("Lo mismo", "The same"), L(`que ${than}: ≈ ${fmtWh(now.total)}`, `as ${than}: ≈ ${fmtWh(now.total)}`));
  else
    say(
      more(`${nf0.format(Math.abs(by))} %`, by > 0),
      L(
        `que ${than}: ≈ ${fmtWh(now.total)} contra ≈ ${fmtWh(then.total)}`,
        `than ${than}: ≈ ${fmtWh(now.total)} against ≈ ${fmtWh(then.total)}`,
      ),
    );
  // Whether it was on for longer or it worked harder: they are fixed in different ways.
  const time = on[0] - on[1],
    watts = pace(now) - pace(then);
  if (Math.abs(time) >= 1800)
    say(
      more(duration(Math.abs(time) * 1000), time > 0),
      L(`prendida: ${duration(on[0] * 1000)} en total`, `on: ${duration(on[0] * 1000)} in all`),
    );
  if (Math.abs(watts) >= 5 && now.on && then.on)
    say(
      more(`≈ ${nf0.format(Math.abs(watts))} W`, watts > 0),
      L(
        `de promedio mientras estuvo prendida: ≈ ${wholeW(pace(now))}`,
        `on average while it was on: ≈ ${wholeW(pace(now))}`,
      ),
    );
  const parts = now.parts
      .map((wh, k) => [wh - then.parts[k], k])
      .filter(([, k]) => k < 4)
      .sort(([a], [b]) => Math.abs(b) - Math.abs(a)),
    [most, k] = parts[0];
  if (
    Math.abs(by) >= 1 &&
    Math.sign(most) === Math.sign(by) &&
    Math.abs(most) >= Math.abs(now.total - then.total) * 0.4
  )
    say(
      more(`${k === 3 ? "≈ " : ""}${fmtWh(Math.abs(most))}`, most > 0),
      L(`de ${GROUPS[k].name}, lo que más cambió`, `of ${GROUPS[k].name}, what changed the most`),
    );
  if (now.alone >= 1800)
    say(
      duration(now.alone * 1000),
      L(
        `prendida sin que nadie la usara${rates.price ? `, que costaron ${fmtCost(now.cost.wasted, true)} o más` : ""}`,
        `on with nobody using it${rates.price ? `, which cost ${fmtCost(now.cost.wasted, true)} or more` : ""}`,
      ),
    );
  if (kind !== "day") {
    const spans = marks.slice(0, -1).map((t, i) => [used(t, marks[i + 1]).total, t]),
      [wh, t] = spans.reduce((a, b) => (b[0] > a[0] ? b : a)),
      name = dateText(
        t,
        kind === "year"
          ? { month: "long" }
          : { weekday: "long", day: "numeric", ...(kind === "month" ? { month: "long" } : {}) },
      );
    if (spans.filter(([each]) => each).length > 1)
      say(
        `≈ ${fmtWh(wh)}`,
        L(
          `${kind === "year" ? "en" : "el"} ${name.replace(",", "")}, lo más alto`,
          `${kind === "year" ? "in" : "on"} ${name}, the highest`,
        ),
      );
  }
  const [first] =
    programsOn() && programs.state === "ready"
      ? [...Ledger.byProgram(programs.rows, rates)]
          .map(([place, one]) => [one.own[0] + one.own[1], place])
          .filter(([, place]) => programs.names[place][0])
          .sort(([a], [b]) => b - a)
      : [];
  if (first?.[0] >= 1)
    say(
      `≈ ${fmtWh(first[0])}`,
      L(
        `de ${programName(programs.names, first[1])}, lo que más la hizo trabajar`,
        `of ${programName(programs.names, first[1])}, what made it work the most`,
      ),
    );
  const text = says.join("\n");
  if (list.dataset.drawn === text) return;
  list.dataset.drawn = text;
  list.replaceChildren(...says.map(([figure, about]) => el("li", {}, el("b", {}, figure), " ", el("span", {}, about))));
}
