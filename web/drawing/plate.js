/* ---------- the plate of the PC ---------- */
// Like the one that every appliance has at the back: what it is made of, and its drawing with the
// measures that its makers give.
const plateTitle = () =>
  [plainCpu(meta.cpu), ...meta.gpus.map(shortName)].filter(Boolean).join(L(" y ", " and ")) || L("Tu PC", "Your PC");
function renderPlate(s) {
  setText($("plate-title"), plateTitle());
  $("card-open").disabled = !s || hoursState === "loading"; // it needs the last 30 days
  const total = sessions.parts.total,
    psu = psuTitle();
  const rows = [
    ...parts(s)
      .filter((p) => p.model)
      .map((p) => [p.name, p.model]),
    meta.desktop && [PART_NAMES.psu, psu ?? L("Sin elegir", "Not chosen")],
    meta.desktop &&
      meta.config.case_name && [
        L("Gabinete", "Case"),
        [meta.config.case_name, caseSize() && sizeText(caseSize())].filter(Boolean).join(", "),
      ],
    total?.[0] && [
      L("Lo más alto", "The highest"),
      L(`${fmtW(total[0])} medidos, ${momentSince(total[1])}`, `${fmtW(total[0])} measured, ${momentSince(total[1])}`),
    ],
  ].filter(Boolean);
  drawPlate(s);
  const list = $("plate-parts"),
    text = JSON.stringify(rows);
  if (list.dataset.drawn === text) return;
  list.dataset.drawn = text;
  list.replaceChildren(...rows.map(([name, value]) => el("div", {}, el("dt", {}, name), el("dd", {}, value))));
}

/** Lets a drawing go: a canvas that lost it for good does not get another one, so a new canvas takes its place. */
function letGo(canvas) {
  const fresh = canvas.cloneNode();
  canvas.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext();
  canvas.replaceWith(fresh);
  return fresh;
}
let platePaper = $("plate-pc"),
  plateOwn = null,
  plateMade = "",
  plateFailed = false;
/** What is measured on the drawing, `[text, one end, the other end, which way the line is taken out]`: only what is known. */
function measuresOf(layout, seen) {
  const [[, low, back], [W, H, D]] = layout.box,
    size = caseSize(),
    long = meta.gpus.length ? cardShape(0).long : null,
    right = layout.home[0] > 0,
    found = [],
    OUT = 52;
  if (size) {
    const [side, other] = right ? [W, 0] : [0, W],
      way = right ? 1 : -1; // the side that is seen, and the one where the height goes
    found.push(
      [size[0], [0, low, D], [W, low, D], [0, 0, OUT]],
      [size[2], [side, low, back], [side, low, D], [way * OUT, 0, 0]],
      [size[1], [other, low, D], [other, H, D], [-way * OUT, 0, 0]],
    );
  }
  if (long) {
    const box = seen.boxOf((p) => p.key === "gpu0");
    if (box) found.push([long, [box[0], box[4], box[5]], [box[3], box[4], box[5]], [0, 34, 0]]);
  }
  return found;
}
/** A still picture, which is only drawn when something changed. It exists while its page is in sight. */
function drawPlate(s) {
  const figure = $("plate-figure");
  if (!s || plateFailed || !onScreen.has("plate-figure")) return;
  if (!plateOwn) {
    plateOwn = Pc3d.start(platePaper);
    plateFailed = !plateOwn;
    figure.hidden = plateFailed;
    if (plateFailed) return;
    plateOwn.onback = () => {
      plateMade = "";
    };
  }
  const pc = { ...describePc(s), desk: null },
    { w: W, h: H } = rectOf(platePaper),
    made = JSON.stringify([pc, W, H, meta.config.lights, caseSize()]);
  if (made === plateMade || !W) return;
  plateMade = made;
  const layout = Pc3d.layout(pc),
    [yaw, pitch] = layout.home;
  plateOwn.build(layout);
  plateOwn.draw({ yaw, pitch, zoom: 1, apart: 0, area: [0.13, 0.05, 0.87, 0.84], time: 0, ...lightsNow() });
  const known = measuresOf(layout, plateOwn),
    at = (p) => {
      const [x, y] = plateOwn.project(p);
      return [x * W, y * H];
    };
  $("plate-sizes").setAttribute("viewBox", `0 0 ${W} ${H}`);
  $("plate-sizes").replaceChildren(
    ...known.map(([mm, a, b, out]) => {
      const far = (p, k) => at(p.map((v, i) => v + out[i] * k)),
        [[x, y], [X, Y]] = [far(a, 1), far(b, 1)],
        ends = [a, b]
          .map(
            (p) =>
              `M${far(p, 0.12)
                .map((v) => v.toFixed(1))
                .join(" ")}L${far(p, 1.2)
                .map((v) => v.toFixed(1))
                .join(" ")}`,
          )
          .join("");
      const long = Math.hypot(X - x, Y - y),
        [ux, uy] = [(X - x) / long, (Y - y) / long],
        tip = (px, py, way) =>
          `M${(px + (ux * 8 - uy * 3) * way).toFixed(1)} ${(py + (uy * 8 + ux * 3) * way).toFixed(1)}L${px.toFixed(1)} ${py.toFixed(1)}L${(px + (ux * 8 + uy * 3) * way).toFixed(1)} ${(py + (uy * 8 - ux * 3) * way).toFixed(1)}`;
      let turn = (Math.atan2(uy, ux) * 180) / Math.PI;
      if (turn > 90 || turn < -90) turn += 180; // never upside down
      const word = svg(
        "text",
        { transform: `translate(${((x + X) / 2).toFixed(1)} ${((y + Y) / 2).toFixed(1)}) rotate(${turn.toFixed(1)})` },
        nf0.format(mm),
      );
      return svg(
        "g",
        {},
        svg("path", { class: "reach-line", d: ends }),
        svg("path", {
          d: `M${x.toFixed(1)} ${y.toFixed(1)}L${X.toFixed(1)} ${Y.toFixed(1)}${tip(x, y, 1)}${tip(X, Y, -1)}`,
        }),
        word,
      );
    }),
  );
  setText(
    $("plate-say"),
    caseSize()
      ? L("Medidas en milímetros, según sus fabricantes.", "Measures in millimetres, as their makers say.")
      : meta.desktop
        ? L(
            "Con el modelo del gabinete, que se pone en «Armar», acá aparecen sus medidas.",
            "With the model of the case, which goes in “Build”, its measures show up here.",
          )
        : L("Las partes son las tuyas; la forma, de ejemplo.", "The parts are yours; the shape, an example."),
  );
}
function leavePlate() {
  if (!plateOwn) return;
  platePaper = letGo(platePaper);
  plateOwn = null;
  plateMade = "";
}
