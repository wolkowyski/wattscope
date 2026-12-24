/* ---------- a card of the PC ---------- */
// One image with what this PC is and what it uses, to keep or to send to somebody. It has the look
// of the plate that every appliance has at the back.
const cardPaper = $("card-paper"),
  cardName = $("card-name");
/** What the card tells, in watts and only from what was measured: null where it is not known yet. */
function cardFigures() {
  const now = Date.now() / 1000,
    since = now - 30 * Ledger.DAY,
    first = Math.max(since, hours[0]?.[0] ?? now),
    last = used(since),
    stages = trials.done.flatMap((one) => one.stages);
  const tops = [
    sessions.parts.total?.[0],
    ...saved.map(({ parts: records }) => records.total?.[0]),
    ...stages.map(({ top }) => top),
  ].filter(Boolean);
  return {
    rest: stages.findLast(({ stage }) => stage === "rest")?.watts ?? usualRest(),
    usual: last.on > 3600 ? (last.measured / last.on) * 3600 : null,
    top: tops.length ? Math.max(...tops) : null,
    month: Ledger.project(hours, rates, since, Math.max(first + 30 * Ledger.DAY, now + 1), now),
    since: first,
  };
}
/** The PC of the drawing on a canvas of its own, which goes away when it is copied: the one of the page only exists while it shows. */
function portrait(s, w, h) {
  const canvas = el("canvas"),
    sharp = Math.min(devicePixelRatio, 1.5),
    copy = el("canvas", { width: w, height: h });
  Object.assign(canvas.style, { position: "fixed", left: "-200vw", width: `${w / sharp}px`, height: `${h / sharp}px` });
  document.body.append(canvas);
  const own = Pc3d.start(canvas),
    layout = Pc3d.layout(describePc(s)),
    [yaw, pitch] = layout.home;
  if (own) {
    own.build(layout);
    writeScreens(own, layout, s);
    own.draw({ yaw, pitch, zoom: 1, apart: 0, area: [0.02, 0.06, 0.98, 0.94], time: scene.time, ...lightsNow() });
    const pen = copy.getContext("2d");
    pen.drawImage(canvas, 0, 0, w, h);
    // The floor and the glow of its lights fade away before the edges.
    pen.globalCompositeOperation = "destination-in";
    for (const [x, y, edge] of [
      [w, 0, 0.05],
      [0, h, 0.07],
    ]) {
      const fade = pen.createLinearGradient(0, 0, x, y);
      for (const [at, tone] of [
        [0, "#0000"],
        [edge, "#000"],
        [1 - edge, "#000"],
        [1, "#0000"],
      ])
        fade.addColorStop(at, tone);
      pen.fillStyle = fade;
      pen.fillRect(0, 0, w, h);
    }
  }
  canvas.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext();
  canvas.remove();
  return copy;
}
let cardPc = null; // drawn once each time that the card opens
function drawCard() {
  const s = samples.at(-1),
    pen = cardPaper.getContext("2d"),
    style = getComputedStyle($("plate-title")),
    tone = (name) => style.getPropertyValue(name).trim();
  const [paper, ink, faint, rule] = ["--plate", "--plate-ink", "--plate-ink-2", "--rule"].map(tone),
    mark = "#e76624",
    { width: W, height: H } = cardPaper,
    L0 = 84,
    R0 = W - 84;
  /** Writes a text that gets smaller if it does not fit, and tells its width. */
  const write = (
    text,
    x,
    y,
    size,
    { weight = 400, color = ink, room = Infinity, align = "left", narrow: tight = false } = {},
  ) => {
    const font = (px) => {
      pen.font = `${weight} ${px}px ${style.fontFamily}`;
      pen.fontStretch = tight ? "condensed" : "normal";
    };
    font(size);
    const wide = pen.measureText(text).width;
    if (wide > room) font((size * room) / wide);
    pen.fillStyle = color;
    pen.textAlign = align;
    pen.fillText(text, x, y);
    return Math.min(wide, room);
  };
  const line = (color, width, ...points) => {
    pen.strokeStyle = color;
    pen.lineWidth = width;
    pen.beginPath();
    points.forEach(([x, y], i) => pen[i ? "lineTo" : "moveTo"](x, y));
    pen.stroke();
  };
  pen.clearRect(0, 0, W, H);
  pen.fillStyle = paper;
  pen.beginPath();
  pen.roundRect(0, 0, W, H, 28);
  pen.fill();
  pen.strokeStyle = rule;
  pen.lineWidth = 2;
  pen.beginPath();
  pen.roundRect(56, 34, W - 112, H - 68, 14);
  pen.stroke();
  for (const [x, y, turn] of [
    [29, 32, 0.5],
    [W - 29, 32, 2.1],
    [29, H - 32, 1.2],
    [W - 29, H - 32, 2.8],
  ]) {
    // what holds it
    pen.fillStyle = rule;
    pen.beginPath();
    pen.arc(x, y, 12, 0, 7);
    pen.fill();
    line(paper, 3, [x - Math.cos(turn) * 9, y - Math.sin(turn) * 9], [x + Math.cos(turn) * 9, y + Math.sin(turn) * 9]);
  }
  write(cardName.value.trim() || plateTitle(), L0, 126, 60, { weight: 700, room: 1120, narrow: true });
  const brand = write("wattscope", R0, 122, 34, { weight: 700, align: "right", narrow: true });
  pen.save();
  pen.translate(R0 - brand - 46, 92);
  pen.scale(0.75, 0.75);
  pen.lineCap = "round";
  for (const [d, width, color] of [
    ["M13 3h22a10 10 0 0 1 10 10v22a10 10 0 0 1-10 10H13A10 10 0 0 1 3 35V13A10 10 0 0 1 13 3z", 4, ink],
    ["M19 13 14 22M29 13 34 22", 5, ink],
    ["M24 29v8", 5, mark],
  ]) {
    pen.strokeStyle = color;
    pen.lineWidth = width;
    pen.stroke(new Path2D(d));
  }
  pen.restore();

  if (cardPc) pen.drawImage(cardPc, L0 - 10, 150);
  const { rest, usual, top, month, since } = cardFigures(),
    x0 = 1010,
    wide = R0 - x0;
  let y = 200;
  const facts = [
    ...parts(s)
      .filter((p) => p.model && !["fans", ...(cardName.value.trim() ? [] : ["cpu", "gpu"])].includes(p.sign))
      .map((p) => [PART_NAMES[p.key] ?? p.name, p.model]),
    meta.psu && [PART_NAMES.psu, psuTitle()],
  ]
    .filter(Boolean)
    .slice(0, 6);
  for (const [name, value] of facts) {
    line(rule, 2, [x0, y - 26], [R0, y - 26]);
    write(name, x0, y, 21, { color: faint });
    write(value, x0, y + 32, 28, { room: wide });
    y += 78;
  }
  if (month && $("card-cost").checked) {
    const [energy, cost] = amountOf(month);
    line(rule, 2, [x0, y - 26], [R0, y - 26]);
    write(L("En 30 días", "In 30 days"), x0, y, 21, { color: faint });
    write(upper(cost || energy), x0, y + 50, 46, { weight: 300, room: wide });
    if (cost)
      write(
        `${energy} ${month.estimated ? L("en el enchufe", "at the outlet") : L("medidos", "measured")}`,
        x0,
        y + 86,
        22,
        { color: faint, room: wide },
      );
  }

  // The scale of an instrument, with the three figures on it.
  const known = [
      [L("En reposo", "At rest"), rest],
      [L("De promedio", "On average"), usual],
      [L("Lo más alto", "The highest"), top],
    ].filter(([, w]) => w != null),
    base = H - 112;
  if (known.length) {
    const step = [5, 10, 20, 25, 50, 100, 200, 250].find((n) => Math.max(...known.map(([, w]) => w)) / n <= 7.5) ?? 500,
      end = Math.ceil((Math.max(...known.map(([, w]) => w)) * 1.02) / step) * step,
      at = (w) => L0 + (w / end) * (R0 - L0);
    const spots = known.sort(([, a], [, b]) => a - b),
      sizes = spots.map(([name, w]) => {
        pen.font = `300 62px ${style.fontFamily}`;
        const value = pen.measureText(wholeW(w)).width;
        pen.font = `400 22px ${style.fontFamily}`;
        return Math.max(value, pen.measureText(name).width) + 44;
      });
    const places = spots.map(([, w]) => at(w)); // each text starts at its mark, unless another one is there
    for (let i = 1; i < places.length; i++) places[i] = Math.max(places[i], places[i - 1] + sizes[i - 1]);
    for (let i = places.length - 1, right = R0 + 30; i >= 0; right = places[i--])
      places[i] = Math.min(places[i], right - sizes[i]);
    spots.forEach(([name, w], i) => {
      line(ink, w === usual ? 5 : 3, [places[i], base - 100], [places[i], base - 26], [at(w), base - 8]);
      write(wholeW(w), places[i] + 14, base - 58, 62, { weight: 300 });
      write(name, places[i] + 14, base - 30, 22, { color: faint });
    });
    line(ink, 3, [L0, base], [R0, base]);
    if (spots.length > 1) line(faint, 9, [at(spots[0][1]), base], [at(spots.at(-1)[1]), base]);
    for (let w = 0; w <= end; w += step / 5) {
      const whole = Math.abs(w / step - Math.round(w / step)) < 0.01;
      line(whole ? ink : faint, whole ? 3 : 2, [at(w), base], [at(w), base + (whole ? 18 : 10)]);
      if (whole)
        write(w >= end ? wholeW(end) : nf0.format(w), at(w), base + 44, 21, {
          color: faint,
          align: w === 0 ? "left" : w >= end ? "right" : "center",
        });
    }
  }
  const says = known.map(([name, w]) => `${name}: ${wholeW(w)}`);
  cardPaper.setAttribute("aria-label", [plateTitle(), ...says].join(". "));
  setText(
    $("card-say"),
    known.length === 3 && month
      ? L(
          `Los watts son los que midieron los sensores desde el ${dateText(since, {})}.`,
          `The watts are the ones that the sensors measured since ${dateText(since, {})}.`,
        )
      : [
          rest == null &&
            L(
              "Para saber cuánto usa en reposo hacé la prueba guiada, que está acá abajo.",
              "To know what it uses at rest, do the guided test, right below.",
            ),
          !month && L("Lo de 30 días aparece a los dos días de uso.", "The 30 days show up after two days of use."),
        ]
          .filter(Boolean)
          .join(" "),
  );
}
function openCard() {
  const s = samples.at(-1);
  if (!s) return;
  cardName.value = localStorage.getItem("wattscope.card") ?? "";
  cardName.placeholder = plateTitle();
  setText($("card-status"), "");
  cardPc = portrait(s, 900, 560);
  drawCard();
  $("card").showModal();
}
$("card-open").addEventListener("click", openCard);
$("card-cost").addEventListener("change", drawCard);
cardName.addEventListener("input", () => {
  localStorage.setItem("wattscope.card", cardName.value);
  drawCard();
});
const cardImage = () => new Promise((resolve) => cardPaper.toBlob(resolve, "image/png"));
$("card-save").addEventListener("click", async () => {
  saveFile(L(`wattscope, tarjeta de ${plateTitle()}.png`, `wattscope, card of ${plateTitle()}.png`), await cardImage());
  setText($("card-status"), L("Guardada en tus descargas.", "Saved in your downloads."));
});
$("card-copy").addEventListener("click", async () => {
  setText(
    $("card-status"),
    (await copyImage(cardImage()))
      ? L("Copiada: ya la podés pegar.", "Copied: you can paste it now.")
      : L(
          "Este navegador no dejó copiarla. Guardala como archivo.",
          "This browser did not let it be copied. Save it as a file.",
        ),
  );
});
