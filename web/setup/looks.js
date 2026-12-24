/* ---------- how the page looks ---------- */
// The colours and the size of the letters are attributes of the page, and boot.js puts them before
// the first paint. Each browser keeps its own.
const USUAL_LOOKS = {
    theme: "auto",
    palette: "ink",
    colours: "",
    size: "",
    relief: "1",
    motion: USUAL_MOTION,
    detail: "",
  },
  looksBox = $("looks-box");
function showLooks() {
  const { palette, colours, size } = document.documentElement.dataset,
    now = {
      theme: themeNow(),
      palette,
      colours,
      size,
      relief: String(reliefPower),
      motion: String(flowRate),
      detail: detail3d,
    };
  for (const [name, value] of Object.entries(now)) {
    const input = looksBox.querySelector(`[name="${name}"][value="${value}"]`);
    if (input) input.checked = true;
  }
}
looksBox.addEventListener("change", (e) => {
  const { name, value } = e.target;
  if (!(name in USUAL_LOOKS)) return;
  localStorage.setItem(`wattscope.${name}`, value);
  if (name === "relief") reliefPower = Number(value);
  if (name === "motion") {
    flowRate = Number(value);
    return;
  }
  if (name === "detail") {
    [detail3d, quality, glow] = [value, 1, true];
    animate();
    return;
  }
  recolour(name === "size" ? null : e.target.closest("label")); // letters that grow under a circle would be seen twice
  if (name === "size") dispatchEvent(new Event("resize"));
});

/* Which sections there are on two of the pages, and in which order. */
const BLOCKS = {
  now: [
    ...(pocket
      ? [
          ["board", L("Los números grandes", "The big figures")],
          ["today", L("Hoy, este mes y la sesión", "Today, this month and the session")],
          ["chart-section", L("La potencia en el tiempo", "Power over time")],
        ]
      : []),
    ["flow", L("Por dónde pasa la energía", "Where the power goes")],
    ...(remote ? [] : [["working", L("Quién la hace trabajar", "Who makes it work")]]),
    ...(pocket ? [] : [["today", L("Hoy, este mes y la sesión", "Today, this month and the session")]]),
    ["finish", L("Aviso cuando termina", "Notice when it is done")],
    ["peers", L("Las otras PC", "The other PCs")],
    ["inside", L("La PC en 3D y cada parte", "The PC in 3D and each part")],
    ...(pocket ? [] : [["chart-section", L("La potencia en el tiempo", "Power over time")]]),
  ],
  history: [
    ["period", L("El consumo del período", "The consumption of the period")],
    ["day", L("El día de cerca", "The day up close")],
    ["changes", L("Qué cambió", "What changed")],
    ["beside", L("Antes y después", "Before and after")],
    ["awake", L("Cuándo la usás", "When you use it")],
    ["left", L("Si se durmiera sola", "If it slept by itself")],
    ["programs", L("Programas", "Programs")],
    ["sessions", L("Sesiones", "Sessions")],
    ["house", L("Tu PC en la boleta", "Your PC in the bill")],
    ["equals", L("A qué equivale", "What it is equal to")],
  ],
};
/** `{ now: [[id, shows]], history: … }`: what was chosen, with any section that is new at the end. */
function chosenBlocks() {
  const kept = JSON.parse(localStorage.getItem("wattscope.blocks") ?? "{}");
  return Object.fromEntries(
    Object.entries(BLOCKS).map(([name, all]) => {
      const own = (kept[name] ?? [])
        .map((id) => id.replace("routine", "equals"))
        .map((id) => (id[0] === "-" ? [id.slice(1), false] : [id, true]))
        .filter(([id]) => all.some(([known]) => known === id));
      return [name, [...own, ...all.filter(([id]) => !own.some(([other]) => other === id)).map(([id]) => [id, true])]];
    }),
  );
}
function placeBlocks() {
  for (const [name, list] of Object.entries(chosenBlocks())) {
    // The hidden ones go last, so that the first one that shows is the first one of the page.
    pages.get(name).append(...list.toSorted(([, a], [, b]) => b - a).map(([id]) => $(id)));
    for (const [id, shows] of list) $(id).classList.toggle("off", !shows);
  }
}
function keepBlocks(chosen, focus) {
  localStorage.setItem(
    "wattscope.blocks",
    JSON.stringify(
      Object.fromEntries(
        Object.entries(chosen).map(([name, list]) => [name, list.map(([id, shows]) => (shows ? id : `-${id}`))]),
      ),
    ),
  );
  placeBlocks();
  renderBlocks();
  if (focus) $("blocks-lists").querySelector(`[data-act="${focus}"]:enabled`)?.focus();
}
function renderBlocks() {
  const chosen = chosenBlocks(),
    titles = { now: L("Ahora", "Now"), history: L("Historial", "History") };
  $("blocks-lists").replaceChildren(
    ...Object.entries(chosen).map(([name, all]) => {
      const list = all.filter(([id]) => !(remote && $(id).classList.contains("only-pc"))),
        only = list.filter(([, shows]) => shows).length === 1;
      const row = ([id, shows], i) => {
        const text = BLOCKS[name].find(([known]) => known === id)[1],
          box = el("input", { type: "checkbox", checked: shows, disabled: only && shows });
        box.dataset.act = id;
        box.addEventListener("change", () =>
          keepBlocks({ ...chosen, [name]: all.map(([other, on]) => [other, other === id ? box.checked : on]) }, id),
        );
        const move = (step, sign, label) => {
          const button = el(
            "button",
            { type: "button", ariaLabel: `${label}: ${text}`, title: label, disabled: !list[i + step] },
            sign,
          );
          button.dataset.act = `${id} ${step}`;
          button.addEventListener("click", () => {
            const next = all.slice(),
              [a, b] = [id, list[i + step][0]].map((one) => next.findIndex(([other]) => other === one));
            [next[a], next[b]] = [next[b], next[a]];
            keepBlocks({ ...chosen, [name]: next }, `${id} ${step}`);
          });
          return button;
        };
        return el(
          "li",
          {},
          el("label", { className: "check" }, box, text),
          move(-1, "↑", L("Subir", "Move up")),
          move(1, "↓", L("Bajar", "Move down")),
        );
      };
      return el("div", {}, el("h3", {}, titles[name]), el("ol", {}, ...list.map(row)));
    }),
  );
}
$("looks-reset").addEventListener("click", () => {
  for (const name of [...Object.keys(USUAL_LOOKS), "blocks"]) localStorage.removeItem(`wattscope.${name}`);
  [reliefPower, flowRate] = [USUAL_LOOKS.relief, USUAL_LOOKS.motion].map(Number);
  [detail3d, quality, glow] = ["", 1, true];
  recolour();
  dispatchEvent(new Event("resize"));
  placeBlocks();
  renderBlocks();
  showLooks();
});
placeBlocks();
renderBlocks();
showLooks();
