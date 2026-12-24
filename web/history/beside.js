/* ---------- before and after ---------- */
// The user writes down when something changed in the PC, as a flag on the history, and the days
// before it are put beside the ones after it. Any other two periods can be compared the same way.
const REACH = ["1", "7", "30"]; // days on each side of a flag
let flags = [],
  flagsDrawn = "",
  pickedFlag = null,
  besideDrawn = ""; // each flag is `[Unix time, text, kind]`; `pickedFlag`: the time of the one in sight
/** What can have changed, with its drawing. */
const FLAG_KINDS = {
  clean: ["clean", L("Limpieza", "Cleaning")],
  cool: ["fans", L("Refrigeración", "Cooling")],
  part: ["gpu", L("Una pieza nueva", "A new part")],
  tune: ["gauge", L("Un ajuste", "A setting")],
  "": ["flag", L("Otra cosa", "Something else")],
};
$("flag-kind").append(...Object.entries(FLAG_KINDS).map(([kind, [, name]]) => el("option", { value: kind }, name)));
$("flag-kind").value = "";
const besideBy = $("beside-by"),
  pairReady = $("pair-ready");
const checkedOr = (name, all, usual) => {
  const kept = localStorage.getItem(`wattscope.${name}`);
  return all.includes(kept) ? kept : usual;
};
besideBy.querySelector(`[value="${checkedOr("beside", ["flag", "dates"], "flag")}"]`).checked = true;
$("reach").querySelector(`[value="${checkedOr("reach", REACH, "7")}"]`).checked = true;
const chosenIn = (box) => box.querySelector(":checked").value;
const hourOf = (t) => new Date(t * 1000).setMinutes(0, 0, 0) / 1000;

function takeFlags(fresh) {
  flags = fresh;
  if (!flags.some(([t]) => t === pickedFlag)) pickedFlag = flags.at(-1)?.[0] ?? null;
  drawHistoryAgain();
  if (page === "history") render();
}
/** Asks for a change in the flags and says what went wrong, if something did. */
async function askFlag(...lines) {
  const res = await fetch("/mark", { method: "POST", body: lines.join("\n") }).catch(() => null),
    wrong = res?.ok ? "" : res ? await res.text() : NO_ANSWER;
  $("flag-say").dataset.state = wrong ? "error" : "";
  setText($("flag-say"), wrong);
  return !wrong;
}
/** This moment as the field for a date and a time writes it. */
const localNow = () => {
  const at = new Date();
  return new Date(at - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
$("flag-when").value = $("flag-when").max = localNow();
$("flag-text").addEventListener("focus", () => {
  const when = $("flag-when"),
    same = when.value === when.max;
  when.max = localNow();
  if (same) when.value = when.max;
});
$("flag-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = $("flag-text"),
    when = $("flag-when"),
    time = Math.min(Math.floor(new Date(when.value).getTime() / 1000), Math.floor(Date.now() / 1000));
  if (!(await askFlag("put", "", time, text.value, $("flag-kind").value))) return;
  pickedFlag = time;
  text.value = "";
  when.value = when.max = localNow();
  renderBeside(true); // the new list may have come before the answer
});

/** How long ago it was, in the unit that says the most: "hace 3 semanas". */
function longAgo(t) {
  const days = Math.floor((Date.now() / 1000 - t) / Ledger.DAY),
    [n, one, many] =
      days < 14
        ? [days, L("día", "day"), L("días", "days")]
        : days < 60
          ? [Math.floor(days / 7), "", L("semanas", "weeks")]
          : days < 730
            ? [Math.floor(days / 30.4), "", L("meses", "months")]
            : [Math.floor(days / 365.25), "", L("años", "years")];
  return isToday(t * 1000)
    ? L("hoy", "today")
    : n < 1
      ? L("ayer", "yesterday")
      : L(`hace ${n} ${n === 1 ? one : many}`, `${n} ${n === 1 ? one : many} ago`);
}
/** What a change did, in a few words: the days before it against the ones after. Blank if there is nothing to compare yet. */
function effectOf(flag) {
  const [before, after] = aroundFlag(flag, 7 * Ledger.DAY).pair.map(({ from, to }) =>
    Ledger.profile(hours, from, Math.max(to, from), rates),
  );
  if (before.all.on < 1800 || after.all.on < 1800) return "";
  const signed = (by, unit) => `${by > 0 ? "+" : "−"}${Math.abs(by)} ${unit}`,
    says = [0, 1]
      .map((k) => {
        const same = Ledger.sameWork(before.hours, after.hours, k),
          by = same && Math.round(same.degrees);
        return Math.abs(by ?? 0) >= 2 && `${GROUPS[k].name} ${signed(by, "°C")}`;
      })
      .filter(Boolean);
  const calm = before.calm != null && after.calm != null ? Math.round(after.calm - before.calm) : 0,
    share = Math.round((after.watts / before.watts - 1) * 100);
  if (Math.abs(calm) >= 3) says.push(L(`${signed(calm, "W")} en calma`, `${signed(calm, "W")} at ease`));
  else if (Math.abs(share) >= 5) says.push(L(`${signed(share, "%")} prendida`, `${signed(share, "%")} while on`));
  return says.slice(0, 2).join(", ") || L("Sin un cambio claro", "No clear change");
}
function flagRow([t, text, kind = ""]) {
  const [sign, sort] = FLAG_KINDS[kind] ?? FLAG_KINDS[""],
    effect = effectOf([t]);
  const name = el("input", {
    type: "text",
    value: text,
    maxLength: 80,
    readOnly: remote,
    ariaLabel: L("Qué cambió", "What changed"),
  });
  name.addEventListener("change", () => askFlag("put", t, t, name.value, kind));
  name.addEventListener("keydown", (e) => {
    if (e.key === "Enter") name.blur();
  });
  const pick = el("button", { type: "button", ariaPressed: String(t === pickedFlag) }, L("Comparar", "Compare")),
    drop = el("button", { type: "button", className: "only-pc" }, L("Borrar", "Delete"));
  pick.addEventListener("click", () => pickFlag(t));
  sureOf(drop, () => askFlag("delete", t));
  const row = el(
    "li",
    {},
    icon(sign),
    el(
      "div",
      { className: "log-name" },
      name,
      el(
        "span",
        {},
        upper(
          [kind && sort, longAgo(t), dateText(t, { day: "numeric", month: "long", ...otherYear(t) })]
            .filter(Boolean)
            .join(", "),
        ),
      ),
    ),
    el(
      "p",
      { className: "flag-effect" },
      effect
        ? el("b", {}, tied(effect))
        : el(
            "span",
            {},
            t < (hours[0]?.[0] ?? 0)
              ? L("Es de antes del historial", "It is from before the history")
              : L("Todavía sin con qué comparar", "Nothing to compare with yet"),
          ),
    ),
    el("div", { className: "log-do" }, pick, drop),
  );
  row.dataset.flag = t;
  return row;
}
/** Puts one in sight, and tells where it is if it was chosen on the chart. */
function pickFlag(t, go = false) {
  pickedFlag = t;
  besideBy.querySelector('[value="flag"]').checked = true;
  renderBeside(true);
  if (go) $("beside").scrollIntoView();
  else $("flags").querySelector(`[data-flag="${t}"] button`)?.focus();
}
/** Where the flags go on the chart of a period, as `[x, time, text]`. */
const flagsBetween = (marks, left, each) =>
  flags
    .filter(([t]) => t >= marks[0] && t < marks.at(-1))
    .map(([t, text]) => {
      const i = marks.findLastIndex((from) => from <= t);
      return [left + each * (i + (t - marks[i]) / (marks[i + 1] - marks[i])), t, text];
    });

const quoted = (text) => L(`«${text}»`, `“${text}”`);
/* The two whiles: each one is `{ name, about, from, to }`, the earlier one first. */
const shortDay = (t) => dateText(t, { day: "numeric", month: "short", ...otherYear(t) });
/** "16 dic. al 22 dic.", with the last day that counts and not the moment when it ends. */
const daysOf = (from, to) => {
  const [a, b] = [shortDay(from), shortDay(Math.max(to - 1, from))];
  return a === b ? a : `${a} ${L("al", "to")} ${b}`;
};
function aroundFlag(flag = flags.find(([t]) => t === pickedFlag), days = Number(chosenIn($("reach"))) * Ledger.DAY) {
  if (!flag) return null;
  const at = hourOf(flag[0]),
    from = Math.max(at - days, hours[0]?.[0] ?? at),
    next = at + 3600,
    to = Math.min(next + days, thisHour()); // the hour when it changed has something of both
  const others = flags.filter(([t]) => t !== flag[0] && t >= from && t < to).map(([, text]) => quoted(text));
  return {
    title: quoted(flag[1]),
    others,
    pair: [
      { name: L("Antes", "Before"), from, to: at },
      { name: L("Después", "After"), from: next, to },
    ],
  };
}
/** The pairs that are ready to choose. Each one ends at the same point, so that both are as long. */
function readyPair(which) {
  const until = thisHour(),
    date = new Date(),
    month = Ledger.marks("month", date)[0],
    ago = (kind) => unix(Ledger.move(kind, new Date(month * 1000), -1)),
    week = 7 * Ledger.DAY;
  if (which === "week")
    return [
      [until - 2 * week, until - week],
      [until - week, until],
    ];
  const [start, end] =
    which === "month"
      ? [ago("month"), month]
      : [ago("year"), unix(Ledger.move("month", new Date(ago("year") * 1000), 1))];
  return [
    [start, Math.min(start + until - month, end)],
    [month, until],
  ];
}
const pairInputs = ["pair-a-from", "pair-a-to", "pair-b-from", "pair-b-to"].map($);
function twoPeriods() {
  let ends = pairReady.value === "dates" ? null : readyPair(pairReady.value);
  if (!ends) {
    const days = pairInputs.map((input) => input.value);
    if (days.includes("")) return null;
    const after = (day) => unix(Ledger.move("day", new Date(Ledger.startOf(day) * 1000), 1)); // both days count
    ends = [
      [Ledger.startOf(days[0]), Math.min(after(days[1]), thisHour())],
      [Ledger.startOf(days[2]), Math.min(after(days[3]), thisHour())],
    ].sort(([a], [b]) => a - b);
  }
  return {
    title: "",
    others: [],
    pair: ends.map(([from, to], i) => ({ name: i ? L("Segundo", "Second") : L("Primero", "First"), from, to })),
  };
}

/** What stands out, said in a few words. */
function verdictOf(a, b, same) {
  const says = [],
    more = (up, yes, no) => (up ? yes : no);
  const by = same.map((one) => one && Math.round(one.degrees)),
    still = by.map((degrees) => degrees != null && Math.abs(degrees) < 2); // one degree is what a room changes from one day to the next
  const heat = still.every(Boolean)
    ? [
        L(
          "el procesador y la placa de video están igual de calientes",
          "the processor and the video card are as hot as before",
        ),
      ]
    : [
        [L("el procesador", "the processor"), "frío"],
        [L("la placa de video", "the video card"), "fría"],
      ]
        .map(([part, cold], k) =>
          by[k] == null
            ? ""
            : still[k]
              ? L(`${part} está igual de caliente`, `${part} is as hot as before`)
              : L(
                  `${part} está ${Math.abs(by[k])} °C más ${more(by[k] > 0, "caliente", cold)}`,
                  `${part} is ${Math.abs(by[k])} °C ${more(by[k] > 0, "hotter", "cooler")}`,
                ),
        )
        .filter(Boolean);
  if (heat.length) says.push(L(`a igual trabajo, ${heat.join(" y ")}`, `with the same work, ${heat.join(" and ")}`));
  const share = Math.round((b.watts / a.watts - 1) * 100);
  if (Math.abs(share) >= 3)
    says.push(
      L(
        `prendida, la PC usa ${Math.abs(share)} % ${more(share > 0, "más", "menos")}`,
        `while it is on, the PC uses ${Math.abs(share)} % ${more(share > 0, "more", "less")}`,
      ),
    );
  const calm = a.calm != null && b.calm != null ? Math.round(b.calm - a.calm) : 0;
  if (Math.abs(calm) >= 3)
    says.push(
      L(
        `en sus horas tranquilas usa ${Math.abs(calm)} W ${more(calm > 0, "más", "menos")}`,
        `in its quiet hours it uses ${Math.abs(calm)} W ${more(calm > 0, "more", "less")}`,
      ),
    );
  // A figure and its unit never go on different lines.
  return says.length
    ? `${upper(says.join(". ").replace(/\. (.)/g, (_, c) => `. ${c.toUpperCase()}`)).replace(/(\d) (?=%|°C|W)/g, "$1\u00a0")}.`
    : L("No se nota un cambio claro.", "No clear change shows.");
}
function besideRows(a, b, same) {
  const both = (pick) => [pick(a), pick(b)],
    about = (say) => (value) => `≈ ${say(value)}`,
    wh = (value) => fmtWh(value),
    W = { say: roughW, gap: (w) => roughW(w).slice(2), share: true };
  return [
    {
      name: L("Por día", "Per day"),
      values: both((one) => one.all.total / one.days),
      say: about(wh),
      gap: wh,
      share: true,
    },
    rates.price && {
      name: L("Costo por día", "Cost per day"),
      values: both((one) => one.all.cost.total / one.days),
      say: about((cost) => fmtCost(cost, true)),
      gap: (cost) => fmtCost(cost, true),
      least: 0.005,
    },
    {
      name: L("Prendida por día", "On per day"),
      values: both((one) => (one.all.on / one.days) * 1000),
      say: duration,
      least: 60_000,
    },
    { name: L("Promedio, prendida", "Average, while on"), color: "--ink", values: both((one) => one.watts), ...W },
    ...["CPU", "GPU"]
      .map((name, k) => ({ name, color: GROUPS[k].color, values: both((one) => one.parts[k]), say: fmtW, share: true }))
      .filter(({ values }) => values.some((w) => w >= 0.05)),
    { name: L("En sus horas más tranquilas", "In its quietest hours"), values: both((one) => one.calm), ...W },
    ...[0, 1].flatMap((k) => [
      {
        name: `${GROUPS[k].name}, ${L("temperatura promedio", "average temperature")}`,
        values: both((one) => one.all.heat[k]?.average ?? null),
        say: celsius,
        least: 0.5,
      },
      same[k] && {
        name: `${GROUPS[k].name}, ${L("a igual trabajo", "with the same work")}`,
        difference:
          Math.abs(same[k].degrees) < 0.5
            ? "="
            : `${same[k].degrees > 0 ? "+" : "−"}${celsius(Math.abs(same[k].degrees))}`,
      },
    ]),
  ].filter((row) => row && !row.values?.includes(null));
}

/** `now`: even if somebody is using the list. */
function renderBeside(now = false) {
  const by = chosenIn(besideBy),
    found = by === "flag" ? aroundFlag() : twoPeriods();
  $("by-flag").hidden = by !== "flag";
  $("by-dates").hidden = by !== "dates";
  $("pair-dates").hidden = pairReady.value !== "dates";
  for (const input of pairInputs) input.max = today(); // the page can stay open for days
  const list = $("flags"),
    rows = JSON.stringify([flags, pickedFlag, remote, thisHour(), hours.length, hoursState]),
    clean = flags.findLast(([, , kind]) => kind === "clean");
  setText(
    $("flags-say"),
    !clean
      ? ""
      : L(
          `La última limpieza fue ${longAgo(clean[0])}${Date.now() / 1000 - clean[0] > 180 * Ledger.DAY ? ": ya es hora de otra" : ""}.`,
          `The last cleaning was ${longAgo(clean[0])}${Date.now() / 1000 - clean[0] > 180 * Ledger.DAY ? ": it is time for another one" : ""}.`,
        ),
  );
  if (rows !== flagsDrawn && (now || !list.contains(document.activeElement))) {
    flagsDrawn = rows;
    list.hidden = !flags.length;
    list.replaceChildren(...flags.toReversed().map(flagRow));
  }
  $("flags-none").hidden = !!flags.length;
  const box = $("beside-box"),
    none = $("beside-none"),
    wait = (text) => {
      box.hidden = true;
      besideDrawn = "";
      setText(none, text);
    };
  if (!money || hoursState === "loading") return wait("");
  if (!found) return wait(by === "flag" ? "" : L("Elegí las cuatro fechas.", "Choose the four dates."));
  const [a, b] = found.pair.map(({ from, to }) => Ledger.profile(hours, from, Math.max(to, from), rates)),
    ENOUGH = 1800; // seconds with the PC on
  if (b.all.on < ENOUGH)
    return wait(
      by === "flag"
        ? L(
            "Todavía no pasó una hora con la PC prendida desde esa marca. La comparación aparece sola.",
            "The PC has not been on for an hour since that flag. The comparison shows up by itself.",
          )
        : L("Del segundo período no hay nada guardado.", "Nothing is saved from the second period."),
    );
  if (a.all.on < ENOUGH)
    return wait(
      by === "flag"
        ? L(
            "No hay nada guardado de antes de esa marca, así que falta con qué comparar.",
            "Nothing is saved from before that flag, so there is nothing to compare with.",
          )
        : L("Del primer período no hay nada guardado.", "Nothing is saved from the first period."),
    );
  setText(none, "");
  box.hidden = false;
  $("reach").hidden = by !== "flag";
  const same = [0, 1].map((k) => Ledger.sameWork(a.hours, b.hours, k)),
    key = JSON.stringify([found, a.all, b.all, rates.price, currencyInput.value]);
  if (key === besideDrawn) return;
  besideDrawn = key;
  setText($("beside-name"), found.title || L("Uno al lado del otro", "Side by side"));
  found.pair.forEach(({ name, from, to }, i) =>
    $(i ? "beside-b" : "beside-a").replaceChildren(el("b", {}, name), el("small", {}, daysOf(from, to))),
  );
  setText($("beside-verdict"), verdictOf(a, b, same));
  fillSides($("beside-rows"), besideRows(a, b, same));
  setText(
    $("beside-note"),
    [
      found.others.length &&
        L(
          `En esos días también está la marca ${found.others.join(", ")}: puede ser parte de la diferencia.`,
          `The flag ${found.others.join(", ")} is in those days too: it can be a part of the difference.`,
        ),
      Math.min(a.days, b.days) < 0.75 * Math.max(a.days, b.days) &&
        L(
          "Un lado tiene menos días que el otro: con el tiempo se empareja.",
          "One side has fewer days than the other: it evens out with time.",
        ),
      same.some(Boolean)
        ? L(
            "«A igual trabajo» compara solo las horas en que la parte usó casi los mismos watts, así no confunde jugar más con calentar más. El calor de la habitación también cuenta, y wattscope no lo mide.",
            "“With the same work” only compares the hours when the part used almost the same watts, so that playing more is not taken for running hotter. The heat of the room counts too, and wattscope does not measure it.",
          )
        : L(
            "Si un lado tuvo más juegos que el otro, sube todo: mirá también las horas más tranquilas.",
            "If one side had more games than the other, everything goes up: look at the quietest hours too.",
          ),
    ]
      .filter(Boolean)
      .join(" "),
  );
}
besideBy.addEventListener("change", () => {
  localStorage.setItem("wattscope.beside", chosenIn(besideBy));
  renderBeside(true);
});
$("reach").addEventListener("change", () => {
  localStorage.setItem("wattscope.reach", chosenIn($("reach")));
  renderBeside(true);
});
pairReady.addEventListener("change", () => {
  if (pairReady.value === "dates" && pairInputs.every((input) => !input.value))
    [13, 7, 6, 0].forEach((ago, i) => {
      pairInputs[i].value = Ledger.dayOf(new Date(dayStart(ago) * 1000));
    });
  renderBeside(true);
});
for (const input of pairInputs) {
  input.addEventListener("change", () => renderBeside(true));
}
