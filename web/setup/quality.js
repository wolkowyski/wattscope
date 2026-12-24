/* ---------- how good each figure is ---------- */
// One row for each figure: what it says, where it comes from, how old it is and, once opened, why
// it can be trusted and what would make it better. The same lines as everywhere tell its kind.
const TOLD = {
  // what each meter sees, in the words of docs/RESEARCH.md
  "Windows Energy Meter": L(
    "El procesador lleva su propia cuenta de energía y Windows la lee. En la PC de desarrollo coincide con HWiNFO dentro del 3 %.",
    "The processor keeps its own count of energy and Windows reads it. On the development PC it matches HWiNFO within 3 %.",
  ),
  NVIDIA: L(
    "La placa mide lo que usa entera, con su memoria, y el driver lo informa. Desde la serie RTX 30 es el promedio del último segundo.",
    "The card measures all that it uses, with its memory, and the driver reports it. Since the RTX 30 series it is the average of the last second.",
  ),
  AMD: L(
    "La placa mide su consumo y el driver lo informa.",
    "The card measures what it uses and the driver reports it.",
  ),
  HWiNFO: L(
    "Lo lee HWiNFO del medidor de la propia parte, y wattscope lo toma de ahí.",
    "HWiNFO reads it from the meter of the part itself, and wattscope takes it from there.",
  ),
};
/** What an estimate rests on, for the ones whose note on the diagram is only a few words. */
const RESTS = {
  disks: L(
    "Cada NVMe declara su máximo y su reposo, y Windows dice cuánto está trabajando. De los demás se usan valores publicados.",
    "Each NVMe declares its highest and what it rests at, and Windows tells how much it is working. The others go by published figures.",
  ),
  fans: L(
    "Usan mucho más cuanto más rápido giran, y cada modelo es distinto. Con lo que dice su etiqueta, que se carga en «Armar», el rango se achica.",
    "The faster they spin the more they use, by a lot, and each model is different. With what their label says, filled in in “Build”, the range gets smaller.",
  ),
  board: L(
    "Ninguna placa madre trae un medidor. El rango sale de mediciones publicadas, crece con lo que usa el procesador, porque ella lo alimenta, y suma lo que declaran los aparatos conectados por USB.",
    "No motherboard has a meter. The range comes from published measurements, grows with what the processor uses, because the board feeds it, and adds what the devices connected by USB declare.",
  ),
};
/** "hace 2 s". One of less than a second is as good as now. */
const ageSay = (ms) =>
  ms < 1500
    ? L("recién", "just now")
    : ms < 90_000
      ? L(`hace ${nf0.format(ms / 1000)} s`, `${nf0.format(ms / 1000)} s ago`)
      : L(`hace ${duration(ms)}`, `${duration(ms)} ago`);
/** How far the truth can be from the middle of a range. */
const marginSay = ([lo, hi]) => `± ${nf0.format(((hi - lo) / (hi + lo || 1)) * 100)} %`;
/** Every figure as `{ key, name, value, kind, from, age, why, fix }`. `fix`: `[text, address]` of what would make it better. */
function figuresOf(s) {
  const late = Math.max(Date.now() - s.t, 0),
    ages = { HWiNFO: late + (s.hwinfo_age ?? 0) },
    watch = (from) => ages[from] ?? late,
    closed = s.hwinfo !== "on",
    hwinfo = [L("Cómo poner HWiNFO", "How to set up HWiNFO"), "#hwinfo"];
  const list = parts(s).map((p) => {
    const nap = p.sign === "gpu" && s.naps[Number(p.key.slice(3))] !== "awake",
      source = p.origin?.replace(/^.* (NVIDIA|AMD)$/, "$1");
    const fix =
      p.kind === "meas" || nap
        ? null
        : p.sign === "cpu"
          ? [L("Cargar sus watts", "Fill in its watts"), "#cpu-w-field"]
          : p.sign === "gpu"
            ? meta.gpu_needs_limit && [L("Cargar su límite", "Fill in its limit"), "#gpu-w-field"]
            : p.key === "ram"
              ? closed && meta.ram.some((m) => m.kind === "DDR5") && hwinfo
              : p.key === "fans" && meta.desktop
                ? closed
                  ? hwinfo
                  : !fanGroups(s).some((g) => g.label?.some(Boolean)) && [
                      L("Poner los tuyos y su etiqueta", "Add yours and their label"),
                      "#cooling-field",
                    ]
                : null;
    return {
      key: p.key,
      name: longName(p),
      value: p.kind === "est" ? partWatts(p) : p.watts == null ? "—" : fmtW(p.watts),
      kind: p.kind,
      from: p.origin,
      margin: p.kind === "est" && p.range.length ? marginSay(p.range) : "",
      age: p.kind === "meas" ? watch(source) : null,
      why: p.kind === "meas" ? (TOLD[source] ?? "") : (p.kind === "est" && meta.desktop && RESTS[p.key]) || p.note,
      fix,
    };
  });
  const loss = s.loss,
    heat = [
      ["cpu", detail?.cpu.temp, "HWiNFO"],
      ...meta.gpus.map((_, i) => [`gpu${i}`, detail?.gpus[i]?.temp, L("Driver de video", "Video driver")]),
    ].filter(([, c]) => c != null);
  if (loss)
    list.push({
      key: "loss",
      name: L("Lo que pierde la fuente", "What the supply loses"),
      value: `≈ ${fmtRange(loss)}`,
      kind: "est",
      from: setPsuFrom(),
      margin: marginSay(loss),
      age: null,
      why: L(
        "La fuente convierte la corriente del enchufe y una parte se va en calor. Sale de su eficiencia medida con esa carga.",
        "The supply converts the current of the outlet and a part of it goes away as heat. It comes from its efficiency, measured at that load.",
      ),
      fix: meta.desktop && !meta.psu ? [L("Elegir mi fuente", "Choose my supply"), "#setup"] : null,
    });
  if (s.battery?.[0] != null)
    list.push({
      key: "battery",
      name: L("Todo, en la batería", "All of it, at the battery"),
      value: fmtW(s.battery[0]),
      kind: "meas",
      from: L("Batería", "Battery"),
      margin: "",
      age: late,
      why: L(
        "Desenchufada, la batería dice cuántos watts entrega: es todo lo que usa la notebook.",
        "Unplugged, the battery tells how many watts it gives: that is all that the laptop uses.",
      ),
      fix: null,
    });
  if (s.monitor)
    list.push({
      key: "monitor",
      name: "Monitor",
      value: `≈ ${fmtRange(s.monitor)}`,
      kind: "est",
      from: L("Los watts de su ficha", "The watts of its specifications"),
      margin: marginSay(s.monitor),
      age: null,
      why: L(
        "Ningún monitor informa lo que usa. El margen cubre distintos brillos.",
        "No monitor reports what it uses. The margin covers different levels of brightness.",
      ),
      fix: null,
    });
  if (s.plug != null)
    list.push({
      key: "outlet",
      name: L("Total en el enchufe", "Total at the outlet"),
      value: fmtW(s.plug),
      kind: "meas",
      from: L("Enchufe inteligente", "Smart plug"),
      margin: "",
      age: late + (s.plug_age ?? 0),
      why: L(
        "Mide todo lo que tiene conectado, con la fuente incluida. Es el dato que se parece a tu boleta.",
        "It measures all that is connected to it, with the supply included. It is the figure that is like your bill.",
      ),
      fix: null,
    });
  else if (s.outlet)
    list.push({
      key: "outlet",
      name: L("Total en el enchufe", "Total at the outlet"),
      value: `≈ ${fmtRange(s.outlet)}`,
      kind: "est",
      from: L("La suma de todo lo de arriba", "The sum of all of the above"),
      margin: marginSay(s.outlet),
      age: null,
      why: L(
        "Lo medido no tiene margen: todo el que ves acá lo ponen las partes estimadas.",
        "What is measured has no margin: all of the one here comes from the estimated parts.",
      ),
      fix: [L("Medirlo con un enchufe inteligente", "Measure it with a smart plug"), "#plug-field"],
    });
  for (const [key, c, from] of heat)
    list.push({
      key: `heat-${key}`,
      name:
        key === "cpu"
          ? L("Temperatura del procesador", "Temperature of the processor")
          : meta.gpus.length > 1
            ? L(`Temperatura de la GPU ${Number(key.slice(3)) + 1}`, `Temperature of GPU ${Number(key.slice(3)) + 1}`)
            : L("Temperatura de la placa de video", "Temperature of the video card"),
      value: celsius(c),
      kind: "meas",
      from,
      margin: "",
      age: watch(from),
      why:
        key === "cpu"
          ? L(
              "Es la que el propio procesador usa para cuidarse. HWiNFO la lee y wattscope la toma de ahí.",
              "It is the one that the processor itself goes by to protect itself. HWiNFO reads it and wattscope takes it from there.",
            )
          : L(
              "El sensor está en el chip, y no en la memoria ni en los ventiladores.",
              "The sensor is in the chip, and not in the memory or the fans.",
            ),
      fix: null,
    });
  if (closed && meta.desktop)
    list.push({
      key: "heat-cpu",
      name: L("Temperatura del procesador", "Temperature of the processor"),
      value: "—",
      kind: "none",
      from: L("Hace falta HWiNFO", "It needs HWiNFO"),
      margin: "",
      age: null,
      why: L(
        "Windows no informa esta temperatura sin un driver, y wattscope no instala ninguno.",
        "Windows does not report this temperature without a driver, and wattscope does not install any.",
      ),
      fix: hwinfo,
    });
  return list;
}
/** Where the efficiency of the supply comes from, as under its name on the diagram. */
const setPsuFrom = () =>
  !meta.desktop
    ? L("Rango para cargadores", "Range for chargers")
    : !meta.psu
      ? L("Rango para cualquier fuente", "Range for any supply")
      : psuTitle();
/** In a sentence: how much of the total is measured, and which part brings the most doubt. */
function qualitySay(s, list) {
  if (s.plug != null)
    return L(
      "El total lo mide tu enchufe inteligente: no tiene margen de estimación.",
      "Your smart plug measures the total: it has no margin of estimation.",
    );
  if (!s.total)
    return L(
      "Falta el dato de una parte importante, así que no hay un total.",
      "The figure of an important part is missing, so there is no total.",
    );
  const share = Math.min(s.sum / half(s.total), 1),
    guessed = list.filter(({ key, kind }) => kind === "est" && !["outlet", "monitor"].includes(key));
  const width = ({ key }) => {
      const range = key === "loss" ? s.loss : parts(s).find((p) => p.key === key)?.range;
      return range ? range[1] - range[0] : 0;
    },
    worst = guessed.toSorted((a, b) => width(b) - width(a))[0];
  return `${L(`Está medido el ${nf0.format(share * 100)} % de lo que usa la PC ahora.`, `${nf0.format(share * 100)} % of what the PC uses now is measured.`)}${worst ? L(` La mayor duda está en «${worst.name}», con ${fmtW(width(worst))} de margen.`, ` The biggest doubt is in “${worst.name}”, with a margin of ${fmtW(width(worst))}.`) : ""}`;
}
const figureRows = new Map();
function renderQuality(s) {
  if (!s || remote) return;
  const list = figuresOf(s),
    box = $("figures");
  setText($("figures-say"), qualitySay(s, list));
  for (const [key, row] of figureRows)
    if (!list.some((one) => one.key === key)) {
      row.node.remove();
      figureRows.delete(key);
    }
  list.forEach((one, i) => {
    let row = figureRows.get(one.key);
    if (!row) {
      row = {
        name: el("b"),
        value: el("span", { className: "value" }),
        from: el("span", { className: "from" }),
        age: el("small"),
        why: el("span"),
        fix: el("a"),
      };
      row.node = el(
        "li",
        {},
        el(
          "details",
          {},
          el("summary", {}, row.name, row.value, el("span", { className: "whence" }, row.from, row.age)),
          el("p", {}, row.why, " ", row.fix),
        ),
      );
      figureRows.set(one.key, row);
    }
    if (box.children[i] !== row.node) box.insertBefore(row.node, box.children[i] ?? null);
    row.node.dataset.kind = one.kind;
    setText(row.name, one.name);
    setText(row.value, one.value);
    setText(row.from, one.from ?? "");
    setText(row.age, one.age != null ? ageSay(one.age) : one.margin);
    setText(row.why, one.why ?? "");
    row.fix.hidden = !one.fix;
    if (one.fix) {
      setText(row.fix, one.fix[0]);
      row.fix.href = one.fix[1];
    }
  });
}

/* ---------- what wattscope itself uses ---------- */
/** A size in the unit that suits it. */
const bytesSay = (n) =>
  n < 1024 * 1024
    ? `${nf0.format(n / 1024)} KB`
    : n < 100 * 1024 * 1024
      ? `${nf1.format(n / 1024 / 1024)} MB`
      : gb(n / 1024 / 1024);
function renderOwn(s) {
  const own = detail?.own;
  if (!s || !own || own[0] == null) return;
  const [worked, open, ram, wrote] = own,
    share = worked / open,
    threads = detail.cpu.threads.length || 1,
    hours = open / 3.6e6;
  const facts = [
    [
      L("Procesador", "Processor"),
      `${nf2.format(share * 100)} %`,
      L(
        `de un núcleo, en promedio. Es el ${nf2.format((share / threads) * 100)} % de todo el procesador.`,
        `of one core, on average. It is ${nf2.format((share / threads) * 100)} % of the whole processor.`,
      ),
    ],
    [
      L("Memoria RAM", "RAM"),
      bytesSay(ram),
      L(
        "solo de wattscope, sin lo que comparte con Windows.",
        "only of wattscope, without what it shares with Windows.",
      ),
    ],
    [
      L("Disco", "Disk"),
      bytesSay(wrote),
      `${L(`escritos desde que se abrió, hace ${duration(open)}`, `written since it was opened, ${duration(open)} ago`)}${hours > 0.25 ? L(`: ${bytesSay(wrote / hours)} por hora`, `: ${bytesSay(wrote / hours)} per hour`) : ""}.`,
    ],
  ];
  const list = $("own");
  if (list.children.length !== facts.length)
    list.replaceChildren(
      ...facts.map(([name]) =>
        el("li", {}, el("b", {}, name), el("span", { className: "value" }), el("span", { className: "from" })),
      ),
    );
  facts.forEach(([, value, about], i) => {
    setText(list.children[i].children[1], value);
    setText(list.children[i].children[2], about);
  });
}
