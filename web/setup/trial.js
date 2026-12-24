/* ---------- the guided test ---------- */
// The collector runs it and stops it. Here it is only asked for and shown, so closing the page changes nothing.
let trials = { running: null, done: [] },
  trialsDrawn = "",
  trialVersus = null;
const STAGES = {
  rest: { name: L("En reposo", "At rest"), now: L("En reposo: no la uses", "At rest: do not use it") },
  cpu: {
    name: L("Procesador a fondo", "Processor at full work"),
    now: L("El procesador a fondo", "The processor at full work"),
  },
  gpu: {
    name: L("Placa de video a fondo", "Video card at full work"),
    now: L("La placa de video a fondo", "The video card at full work"),
  },
  both: { name: L("Las dos a fondo", "Both at full work"), now: L("Las dos a fondo", "Both at full work") },
};
const ENDS = {
  done: "",
  stopped: L("La paraste antes de que terminara.", "You stopped it before the end."),
  "hot-cpu": L(
    "Se cortó sola: el procesador llegó al límite que pusiste. Los de escritorio trabajan hasta 95 o 100 °C por diseño, y ahí se frenan solos.",
    "It stopped by itself: the processor got to the limit you set. The ones for desktops work up to 95 or 100 °C by design, and slow down by themselves there.",
  ),
  "hot-gpu": L(
    "Se cortó sola: la placa de video llegó al límite que pusiste.",
    "It stopped by itself: the video card got to the limit you set.",
  ),
  "blind-cpu": L(
    "Se cortó sola: dejó de verse la temperatura del procesador. ¿Se cerró HWiNFO?",
    "It stopped by itself: the temperature of the processor was no longer known. Was HWiNFO closed?",
  ),
  "blind-gpu": L(
    "Se cortó sola: dejó de verse la temperatura de la placa de video.",
    "It stopped by itself: the temperature of the video card was no longer known.",
  ),
  failed: L(
    "Se cortó sola: Windows no dejó hacer trabajar a la placa de video.",
    "It stopped by itself: Windows did not let the video card work.",
  ),
};
$("trial-seconds").append(...[60, 150].map((seconds) => el("option", { value: seconds })));
function takeTrials(fresh) {
  const began = !trials.running && fresh.running,
    ended = trials.running && !fresh.running;
  trials = fresh;
  if (began || ended) {
    trialVersus = null;
    animate();
  }
  renderTrialAlert();
  if (meta && page === "pc") renderTrial();
}
/** On the other pages, or far from it, a line says that it goes on. */
function renderTrialAlert() {
  const { running } = trials;
  $("trial-alert").hidden = !running || onScreen.has("trial");
  if (running)
    setText(
      $("trial-alert-text"),
      `${L("Prueba guiada", "Guided test")}. ${STAGES[running.plan[running.at][0]].now}. ${leftOf(running)}`,
    );
}
/** "Quedan 3 min 20 s" */
function leftOf({ plan, at, left }) {
  const all = left + plan.slice(at + 1).reduce((sum, [, seconds]) => sum + seconds, 0),
    min = Math.floor(all / 60);
  return L(`Quedan ${min ? `${min} min ` : ""}${all % 60} s`, `${min ? `${min} min ` : ""}${all % 60} s left`);
}
const heatGauges = ["cpu", "gpu"].map((key) => {
  const one = gauge(PART_NAMES[key] ?? L("Placa de video", "Video card"));
  one.node.style.setProperty("--c", `var(--${key})`);
  $("trial-heat").append(one.node);
  return one;
});
function renderTrial() {
  const { running, done } = trials,
    s = samples.at(-1),
    sees = s?.heat[0] != null,
    stages = meta.gpus.length ? 4 : 2;
  $("trial-form").hidden = !!running;
  $("trial-run").hidden = !running;
  for (const option of $("trial-seconds").children) setText(option, `${nf0.format((option.value * stages) / 60)} min`);
  setText(
    $("trial-note"),
    [
      L(
        "Guardá lo que tengas abierto y cerrá los juegos: los ventiladores van a subir y la PC va a responder más lento.",
        "Save what you have open and close the games: the fans will speed up and the PC will answer more slowly.",
      ),
      L(
        "Se corta sola al llegar a esos límites, aunque cierres la página, y con el botón Parar.",
        "It stops by itself at those limits, even if you close the page, and with the Stop button.",
      ),
      !sees &&
        L(
          "Sin HWiNFO no se ve la temperatura del procesador: esa etapa dura 30 segundos y ahí solo lo cuida su propia protección.",
          "Without HWiNFO the temperature of the processor is not known: that stage lasts 30 seconds, and only its own protection looks after it.",
        ),
    ]
      .filter(Boolean)
      .join(" "),
  );
  if (running) {
    const { plan, at, left, limits } = running,
      [stage, seconds] = plan[at];
    setText($("trial-stage"), STAGES[stage].now);
    setText($("trial-left"), leftOf(running));
    setText($("trial-watts"), s ? wholeW(s.measured) : "—");
    if ($("trial-plan").children.length !== plan.length)
      $("trial-plan").replaceChildren(
        ...plan.map(([id, long]) => {
          const li = el("li", {}, el("i", {}, el("b")), STAGES[id].name);
          li.style.setProperty("--long", long);
          return li;
        }),
      );
    [...$("trial-plan").children].forEach((li, i) => {
      li.toggleAttribute("aria-current", i === at);
      li.style.setProperty("--done", i < at ? 1 : i > at ? 0 : (seconds - left) / seconds);
    });
    heatGauges.forEach((one, i) => {
      const c = s?.heat[i];
      one.node.hidden = i === 1 && stages === 2;
      one.set(
        c == null ? 0 : (c - 20) / (limits[i] - 20),
        c == null
          ? L("sin dato", "no data")
          : L(`${celsius(c)} de ${celsius(limits[i])}`, `${celsius(c)} of ${celsius(limits[i])}`),
      );
    });
  }
  const last = done.at(-1),
    text = JSON.stringify([last?.start, done.length, trialVersus, rates.price, meta.psu?.name]);
  $("trial-result").hidden = !last;
  if (!last || text === trialsDrawn) return;
  trialsDrawn = text;
  renderTrialResult(
    last,
    done
      .slice(0, -1)
      .filter(({ stages: them }) => them.length)
      .toReversed(),
  );
}
const wholeW = (watts) => `${nf0.format(watts)} W`;
const trialDay = ({ start }) =>
  new Date(start * 1000).toLocaleString(LOCALE, {
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
function renderTrialResult(last, before) {
  const pick = $("trial-versus"),
    other = before.find(({ start }) => String(start) === trialVersus);
  setText($("trial-when"), L(`Prueba del ${trialDay(last)}`, `Test of ${trialDay(last)}`));
  $("trial-versus-field").hidden = !before.length || !last.stages.length;
  pick.replaceChildren(
    el("option", { value: "" }, L("Ninguna", "None")),
    ...before.map((one) => el("option", { value: one.start, selected: one === other }, trialDay(one))),
  );
  setText($("trial-end"), ENDS[last.end]);
  $("trial-box").hidden = !last.stages.length;
  const top = Math.max(...last.stages.map(({ watts }) => watts), 1),
    cards = last.stages.some(({ gpu }) => gpu > 0);
  $("trial-head").replaceChildren(
    el("td"),
    ...[
      L("Medido", "Measured"),
      L("En el enchufe", "At the outlet"),
      L("Procesador", "Processor"),
      ...(cards ? [L("Placa de video", "Video card")] : []),
    ].map((head) => el("th", { scope: "col" }, head)),
  );
  /** How far from the test it is compared with. */
  const change = (now, then, unit) => {
    const by = Math.round(now) - Math.round(then);
    return then == null || now == null ? "" : by ? `${by > 0 ? "+" : "−"}${nf0.format(Math.abs(by))} ${unit}` : "=";
  };
  $("trial-rows").replaceChildren(
    ...last.stages.map((one) => {
      const old = other?.stages.find(({ stage }) => stage === one.stage),
        bar = el("i", { className: "bar-line" }),
        rest = Math.max(one.watts - one.cpu - one.gpu, 0);
      [one.cpu, one.gpu, rest].forEach((w, k) => {
        const i = el("i", { className: `part-${k}` });
        i.style.width = `${(w / top) * 100}%`;
        bar.append(i);
      });
      const cell = (text, small = "") => el("td", {}, text, el("small", {}, small));
      const part = (watts, celsiusNow, wattsThen, celsiusThen) =>
        cell(
          [wholeW(watts), celsiusNow != null && celsius(celsiusNow)].filter(Boolean).join(", "),
          old ? [change(watts, wattsThen, "W"), change(celsiusNow, celsiusThen, "°C")].filter(Boolean).join(", ") : "",
        );
      return el(
        "tr",
        {},
        el("th", { scope: "row" }, STAGES[one.stage].name, bar),
        cell(wholeW(one.watts), old && change(one.watts, old.watts, "W")),
        cell(
          one.outlet ? (one.outlet[0] === one.outlet[1] ? wholeW(one.outlet[0]) : `≈ ${fmtRange(one.outlet)}`) : "—",
        ),
        part(one.cpu, one.heat[0], old?.cpu, old?.heat[0]),
        ...(cards ? [part(one.gpu, one.heat[1], old?.gpu, old?.heat[1])] : []),
      );
    }),
  );
  $("trial-says").replaceChildren(
    ...findingsOf(last).map(([text, level = ""]) => {
      const li = el("li", {}, text);
      li.dataset.level = level;
      return li;
    }),
  );
}
/** What the figures of a test mean, in sentences: `[text, level]`. */
function findingsOf({ stages, limits }) {
  const at = (id) => stages.find(({ stage }) => stage === id),
    rest = at("rest"),
    most = stages.reduce((a, b) => (b.watts > a.watts ? b : a), { watts: 0 }),
    says = [];
  if (most.watts && most !== rest)
    says.push([
      L(
        `Lo más alto fue ${wholeW(most.top)} medidos${most.outlet ? `; en el enchufe, ≈ ${fmtRange(most.outlet)} de promedio` : ""}. Es difícil que un juego llegue a tanto.`,
        `The highest was ${wholeW(most.top)} measured${most.outlet ? `; at the outlet, ≈ ${fmtRange(most.outlet)} on average` : ""}. A game hardly ever gets that high.`,
      ),
    ]);
  if (meta.psu && most.total && most !== rest) {
    const load = most.total.map((w) => (w / meta.psu.watts) * 100),
      high = load[1];
    says.push(
      high > 100
        ? [
            L(
              `A tu fuente de ${nf0.format(meta.psu.watts)} W se le pidió el ${fmtRange(load, "%")} de su potencia: no alcanza para usar todo a la vez.`,
              `Your ${nf0.format(meta.psu.watts)} W supply was asked for ${fmtRange(load, "%")} of its power: it is not enough to use everything at once.`,
            ),
            "bad",
          ]
        : [
            L(
              `Tu fuente de ${nf0.format(meta.psu.watts)} W llegó al ${fmtRange(load, "%")} de su potencia: ${high > 80 ? "alcanza, pero queda justa" : "le sobra"}. Los picos de milésimas de segundo no se ven acá.`,
              `Your ${nf0.format(meta.psu.watts)} W supply got to ${fmtRange(load, "%")} of its power: ${high > 80 ? "it is enough, but tight" : "it has room to spare"}. Peaks of a few milliseconds do not show here.`,
            ),
            high > 80 ? "warn" : "",
          ],
    );
  }
  for (const [part, names] of [
    [0, [L("El procesador", "The processor"), ["cpu", "both"]]],
    [1, [L("La placa de video", "The video card"), ["gpu", "both"]]],
  ]) {
    const highest = Math.max(...names[1].map((id) => at(id)?.heat[part] ?? -1)),
      room = limits[part] - highest;
    if (highest > 0)
      says.push([
        L(
          `${names[0]} llegó a ${celsius(highest)}, ${room > 0 ? `a ${nf0.format(room)} °C del límite que pusiste` : "el límite que pusiste"}.`,
          `${names[0]} got to ${celsius(highest)}, ${room > 0 ? `${nf0.format(room)} °C below the limit you set` : "the limit you set"}.`,
        ),
        room < 5 ? "warn" : "",
      ]);
  }
  if (rest) {
    const month = 720,
      all = Ledger.sum(
        [
          [
            Date.now() / 1000,
            rest.watts * month,
            rest.outlet ? rest.watts * month : 0,
            ...(rest.outlet ?? [0, 0]).map((w) => w * month),
          ],
        ],
        { price: rates.price, old: [] },
      ),
      [energy, cost] = amountOf(all);
    says.push([
      L(
        `En reposo mide ${wholeW(rest.watts)}. Prendida un mes entero sin usarla serían ${cost || energy}.`,
        `At rest it measures ${wholeW(rest.watts)}. Left on for a whole month with nobody using it, that would be ${cost || energy}.`,
      ),
    ]);
  }
  return says;
}
$("trial-versus").addEventListener("change", (e) => {
  trialVersus = e.target.value;
  renderTrial();
});
async function askTrial(body) {
  const res = await fetch("/trial", { method: "POST", body }).catch(() => null),
    status = $("trial-status");
  status.dataset.state = res?.ok ? "ok" : "error";
  setText(status, res?.ok ? "" : res ? await res.text() : NO_ANSWER);
}
$("trial-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const fields = [$("trial-cpu"), $("trial-gpu")],
    wrong = fields.find((field) => !field.validity.valid || !field.value);
  if (wrong) {
    $("trial-status").dataset.state = "error";
    setText(
      $("trial-status"),
      L("El límite tiene que estar entre 60 y 100 °C.", "The limit has to be between 60 and 100 °C."),
    );
    return wrong.focus();
  }
  askTrial(["start", $("trial-seconds").value, ...fields.map(({ value }) => value)].join("\n"));
});
for (const button of document.querySelectorAll("[data-trial-stop]"))
  button.addEventListener("click", () => askTrial("stop"));
