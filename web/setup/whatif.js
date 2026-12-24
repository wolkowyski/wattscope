/* ---------- what if I put this in? ---------- */
// Another video card, another processor, more disks or one more monitor: whether the supply can stand
// it, with how much to spare, and what it would add in a month with the hours that this PC is used.
const WHATIF = "wattscope.whatif",
  whatif = {
    card: "",
    cardW: 0,
    chip: "",
    chipW: 0,
    nvme: 0,
    sata: 0,
    hdd: 0,
    monitor: 0,
    ...JSON.parse(localStorage.getItem(WHATIF) ?? "{}"),
  };
const OTHER = "other"; // with the watts that somebody types
let whatifDrawn = "";
/** The most that this PC can ask for now, part by part, as well as it is known. */
function loadNow(s) {
  const known = (key, list, name, rest) =>
    topOf(key) || Gear.named(list, name)?.[1]?.[0] || Gear.named(list, name)?.[1] || rest;
  const cpu = Math.max(known("cpu", Gear.CHIPS, meta.cpu, meta.tdp?.[1] ?? 0), s.cpu[0] ?? 0),
    gpu = meta.gpus.reduce(
      (sum, name, i) =>
        sum + Math.max(detail?.gpus[i]?.limit || known(`gpu${i}`, Gear.CARDS, name, 0), s.gpus[i]?.[0] ?? 0),
      0,
    );
  const parted = (s.cpu[0] ?? 0) + s.gpus.reduce((sum, [w]) => sum + (w ?? 0), 0);
  return { cpu, gpu, rest: s.total ? Math.max(s.total[1] - parted, 0) : 60 };
}
const [ALL_CARDS, ALL_CHIPS] = [Gear.CARDS, Gear.CHIPS].map((all) => Object.assign({}, ...Object.values(all)));
const pickedCard = () => (whatif.card === OTHER ? [whatif.cardW, 0] : ALL_CARDS[whatif.card]),
  pickedChip = () => (whatif.chip === OTHER ? whatif.chipW : ALL_CHIPS[whatif.chip]);
function fillChoices(select, all, own) {
  select.replaceChildren(
    el("option", { value: "" }, own),
    ...Object.entries(all).map(([series, list]) =>
      el(
        "optgroup",
        { label: series },
        ...Object.entries(list).map(([name, watts]) =>
          el("option", { value: name }, `${name}, ${nf0.format([watts].flat()[0])} W`),
        ),
      ),
    ),
    el("option", { value: OTHER }, L("Otra, con los watts de su ficha", "Another one, with the watts of its sheet")),
  );
}
let choicesFor = "";
function renderWhatif(s) {
  if (!s) return;
  const now = loadNow(s),
    own = JSON.stringify([meta.cpu, meta.gpus]);
  if (own !== choicesFor) {
    choicesFor = own;
    fillChoices(
      $("whatif-card"),
      Gear.CARDS,
      meta.gpus.length
        ? L(
            `La que tengo: ${meta.gpus.map(shortName).join(" + ")}`,
            `The one I have: ${meta.gpus.map(shortName).join(" + ")}`,
          )
        : L("Ninguna, como ahora", "None, as it is now"),
    );
    fillChoices(
      $("whatif-chip"),
      Gear.CHIPS,
      L(`El que tengo: ${plainCpu(meta.cpu) ?? "—"}`, `The one I have: ${plainCpu(meta.cpu) ?? "—"}`),
    );
    for (const input of $("whatif-form").querySelectorAll("[name]")) input.value = whatif[input.name] || "";
  }
  $("whatif-card-w").hidden = whatif.card !== OTHER;
  $("whatif-chip-w").hidden = whatif.chip !== OTHER;
  const card = pickedCard(),
    chip = pickedChip(),
    drives = Object.entries(Gear.DRIVES).map(([kind, watts]) => [whatif[kind], ...watts]),
    next = {
      cpu: chip || now.cpu,
      gpu: card?.[0] || now.gpu,
      rest: now.rest + drives.reduce((sum, [many, top]) => sum + many * top, 0),
    };
  const changes = card?.[0] || chip || drives.some(([many]) => many) || whatif.monitor > 0,
    psu = meta.psu;
  // Per month: the parts work as hard and as long as in the last one.
  const from = Math.max(dayStart(29), hours[0]?.[0] ?? Infinity),
    all = used(from),
    days = Math.max((Date.now() / 1000 - from) / Ledger.DAY, 1),
    month = 30 / days,
    on = (all.on / 3600) * month,
    keeps = s.total && s.loss ? half(s.total) / (half(s.total) + half(s.loss)) : 1;
  const more =
    [
      [all.parts[0], now.cpu, next.cpu],
      [all.parts[1], now.gpu, next.gpu],
    ].reduce((sum, [wh, before, after]) => sum + Gear.added({ month: wh * month, before, after, keeps }), 0) +
    Gear.added({ average: drives.reduce((sum, [many, , average]) => sum + many * average, 0), hours: on, keeps }) +
    (whatif.monitor || 0) * on;
  const drawnFor = JSON.stringify([
    whatif,
    Object.values(next).map(Math.round),
    Object.values(now).map(Math.round),
    psu?.watts,
    Math.round(more / 100),
    rates.price,
    rectOf($("whatif-bars")).w,
    TEXT,
  ]);
  if (drawnFor === whatifDrawn) return;
  whatifDrawn = drawnFor;

  const asks = card?.[1],
    total = Gear.sumOf(next),
    { share, level, room } = psu ? Gear.verdict(total, psu.watts, asks) : {},
    box = $("whatif-result"),
    short = psu && asks > psu.watts;
  box.dataset.level = !psu || !changes ? "" : level;
  setText(
    $("whatif-title"),
    !changes
      ? L("Elegí qué le pondrías", "Choose what you would put in")
      : !psu
        ? L("Falta saber tu fuente", "Your supply is missing")
        : {
            none: L("No alcanza", "It is not enough"),
            tight: L("Llega sin margen", "It gets there with nothing to spare"),
            close: L("Alcanza, pero justa", "It is enough, but tight"),
            fine: L("Le sobra", "It has room to spare"),
          }[level],
  );
  setText(
    $("whatif-say"),
    [
      !psu
        ? L(
            "Elegila en «Fuente de alimentación» y acá dice si aguanta.",
            "Choose it in “Power supply” and this says whether it can stand it.",
          )
        : !changes
          ? L(
              `Con todo a fondo a la vez, la tuya pide ≈ ${wholeW(Gear.sumOf(now))} de los ${wholeW(psu.watts)} de la fuente.`,
              `With everything at full work at once, yours asks for ≈ ${wholeW(Gear.sumOf(now))} of the ${wholeW(psu.watts)} of the supply.`,
            )
          : L(
              `Con todo a fondo a la vez pediría ≈ ${wholeW(total)}, el ${percentOf(share)} de tu fuente de ${wholeW(psu.watts)}${room > 0 ? `: quedan ${wholeW(room)}` : ""}.`,
              `With everything at full work at once it would ask for ≈ ${wholeW(total)}, ${percentOf(share)} of your ${wholeW(psu.watts)} supply${room > 0 ? `: ${wholeW(room)} are left` : ""}.`,
            ),
      short &&
        L(
          `Su fabricante pide una fuente de ${wholeW(asks)} o más.`,
          `Its maker asks for a supply of ${wholeW(asks)} or more.`,
        ),
    ]
      .filter(Boolean)
      .join(" "),
  );
  const cost = rates.price ? fmtCost((Math.abs(more) / 1000) * rates.price, true) : fmtWh(Math.abs(more));
  setText(
    $("whatif-month"),
    !changes || !all.on
      ? ""
      : Math.abs(more) < 100
        ? L("En la boleta casi no se notaría.", "It would hardly show in the bill.")
        : L(
            `${more > 0 ? "Sumaría" : "Ahorraría"} ≈ ${cost} por mes${rates.price ? ` (${fmtWh(Math.abs(more))})` : ""}.`,
            `It would ${more > 0 ? "add" : "save"} ≈ ${cost} a month${rates.price ? ` (${fmtWh(Math.abs(more))})` : ""}.`,
          ),
  );
  setText(
    $("whatif-how"),
    [
      changes &&
        all.on &&
        L(
          `Con tus ${nf1.format(on / 30)} h por día y las partes trabajando tan exigidas como hasta ahora.`,
          `With your ${nf1.format(on / 30)} h a day and the parts working as hard as until now.`,
        ),
      L(
        "De lo tuyo se usa lo más alto que se midió o que su límite permite, y del resto, lo que declaran los fabricantes. Una placa puede pedir más por milésimas de segundo, y eso acá no se ve.",
        "Of yours it takes the highest that was measured or that its limit allows, and of the rest, what the makers declare. A card can ask for more during a few milliseconds, and that does not show here.",
      ),
    ]
      .filter(Boolean)
      .join(" "),
  );
  drawWhatif(now, changes ? next : null, psu?.watts);
}
/** Two bars, how it is and how it would be, against what the supply can give. */
function drawWhatif(now, next, supply) {
  const box = $("whatif-bars"),
    { w: W } = rectOf(box),
    H = 178,
    L0 = 8,
    R0 = W - 14,
    top = Math.max(supply ?? 0, Gear.sumOf(now), next ? Gear.sumOf(next) : 0) * 1.08,
    x = (w) => L0 + (w / top) * (R0 - L0),
    rows = [[L("Ahora", "Now"), now], ...(next ? [[L("Con eso", "With that"), next]] : [])];
  if (!W) return;
  const bars = rows.flatMap(([name, load], i) => {
    const y = 40 + i * 58;
    let at = 0;
    return [
      word(L0, y - 7, `${name}, ≈ ${wholeW(Gear.sumOf(load))}`, { class: "row-name" }),
      ...[load.cpu, load.gpu, load.rest].map((w, k) => {
        const rect = svg("rect", {
          class: `part-${k < 2 ? k : 3}`,
          x: x(at),
          y,
          width: Math.max(x(at + w) - x(at) - 1.5, 0),
          height: 26,
        });
        at += w;
        return rect;
      }),
    ];
  });
  const step = [50, 100, 200, 250, 500].find((each) => top / each <= 6) ?? 1000,
    marks = [];
  for (let w = 0; w <= top; w += step)
    marks.push(
      svg("line", { x1: x(w), x2: x(w), y1: 30, y2: H - 24 }),
      svg("text", { x: x(w), y: H - 8, style: `text-anchor: ${w ? "middle" : "start"}` }, `${nf0.format(w)} W`),
    );
  box.setAttribute("viewBox", `0 0 ${W} ${H}`);
  box.replaceChildren(
    svg(
      "defs",
      {},
      svg(
        "pattern",
        { id: "hatch-whatif", width: 5, height: 5, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" },
        svg("rect", { width: 2, height: 5 }),
      ),
    ),
    svg("g", { class: "grid" }, ...marks),
    ...bars,
    ...(supply
      ? [
          trail(`M${x(supply)} 18V${H - 24}`, "supply-line"),
          word(x(supply) - 6, 14, L(`Tu fuente, ${wholeW(supply)}`, `Your supply, ${wholeW(supply)}`), {
            class: "row-name",
            style: "text-anchor: end",
          }),
        ]
      : []),
  );
  box.setAttribute("aria-label", rows.map(([name, load]) => `${name}: ≈ ${wholeW(Gear.sumOf(load))}`).join(". "));
}
$("whatif-form").addEventListener("submit", (e) => e.preventDefault());
$("whatif-form").addEventListener("input", (e) => {
  const { name, value, type, validity } = e.target;
  if (!validity.valid) return;
  whatif[name] = type === "number" ? Number(value) || 0 : value;
  localStorage.setItem(WHATIF, JSON.stringify(whatif));
  renderWhatif(samples.at(-1));
});
$("whatif-clear").addEventListener("click", () => {
  Object.assign(whatif, { card: "", cardW: 0, chip: "", chipW: 0, nvme: 0, sata: 0, hdd: 0, monitor: 0 });
  localStorage.removeItem(WHATIF);
  choicesFor = "";
  renderWhatif(samples.at(-1));
});
new ResizeObserver(() => {
  if (page === "pc") renderWhatif(samples.at(-1));
}).observe($("whatif-bars"));
