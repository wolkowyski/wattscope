/* ---------- the welcome ---------- */
// What somebody new sees first. The PC of the drawing puts itself together, and then the scroll takes
// the camera along it while the text says where each figure comes from. Everything is of this PC and
// of right now.
/** What the camera does in each stop: the part that it goes to and how near, whether the PC is taken apart, and from where it is seen, from the first view on. */
const LOOKS = {
  whole: { near: 0, apart: 0, yaw: 0, pitch: 0 },
  cpu: { part: "cpu", near: 1, apart: 0, yaw: -0.1, pitch: 0.06 },
  gpu0: { part: "gpu0", near: 0.8, apart: 0, yaw: 0.12, pitch: -0.12 },
  apart: { near: 0, apart: 1, yaw: 0, pitch: 0 },
  psu: { part: "psu", near: 0.6, apart: 1, yaw: 0, pitch: 0 }, // in some cases it hides behind the motherboard
};
const LIT = { more: ["ram", "fans", "board", "disks"], rest: ["disks", "fans", "board"] }; // what shines while it is told
const PUTS_TOGETHER = 2600; // milliseconds
/** `at`: where the camera is along the stops, 1.5 is halfway between the second and the third. `places`: the scroll where each of them is in the middle. `born`: when it began to put itself together. */
const tour = {
  pc: null,
  layout: null,
  made: "",
  stops: [...document.querySelectorAll(".stop")],
  places: [],
  at: 0,
  now: -1,
  born: -Infinity,
  time: 0,
  looping: 0,
  hurried: false,
  last: 0,
};
let helloCanvas = $("hello-pc");
/** From 0 to 1 between two values, without corners. */
const smooth = (from, to, x) => {
  const k = Math.min(Math.max((x - from) / (to - from), 0), 1);
  return k * k * (3 - 2 * k);
};

function measureTour() {
  const middle = innerHeight * (narrow.matches ? 0.68 : 0.5); // on a narrow window the PC takes the upper part
  tour.places = tour.stops.map((stop) => {
    const { top, height } = stop.getBoundingClientRect();
    return top + scrollY + height / 2 - middle;
  });
  tour.places[0] = Math.min(tour.places[0], 0);
}
/** Where the scroll is along the stops. Near each one the camera waits. */
function whereOnTour() {
  const { places } = tour,
    next = places.findIndex((place) => place > scrollY);
  if (next < 0) return Math.max(places.length - 1, 0);
  if (!next) return 0;
  return next - 1 + smooth(0.22, 0.78, (scrollY - places[next - 1]) / (places[next] - places[next - 1]));
}
/** The drawing exists only while the welcome shows: two at once would be a waste. */
function openTour(s) {
  if (!tour.pc && !tour.failed) {
    tour.pc = Pc3d.start(helloCanvas);
    tour.failed = !tour.pc;
    if (tour.pc)
      tour.pc.onback = () => {
        tour.made = "";
      };
    $("tour").classList.toggle("flat", !tour.pc);
    measureTour();
    tour.at = whereOnTour();
    // Whoever comes back halfway finds it in one piece.
    tour.born = scrollY < innerHeight / 2 && !reducedMotion.matches ? performance.now() + 250 : -Infinity;
  }
  const pc = describePc(s),
    made = JSON.stringify(pc);
  if (!tour.pc) return;
  if (tour.made !== made) {
    Object.assign(tour, { made, layout: Pc3d.layout(pc) });
    tour.pc.build(tour.layout);
  }
  writeScreens(tour.pc, tour.layout, s);
}
/** One picture: everything is where the scroll wants it, or very close behind. Tells whether it is still on its way. */
function drawTour(seconds) {
  const { pc, layout, stops } = tour,
    s = samples.at(-1),
    still = reducedMotion.matches,
    goal = still ? Math.round(whereOnTour()) : whereOnTour();
  tour.at =
    still || Math.abs(goal - tour.at) < 0.001 ? goal : tour.at + (goal - tour.at) * (1 - Math.exp(-seconds * 14));
  const nearest = Math.round(goal);
  if (nearest !== tour.now) {
    tour.now = nearest;
    stops.forEach((stop, i) => stop.classList.toggle("now", i === nearest));
  }
  if (!pc || !layout || !s) return false;
  const first = Math.floor(tour.at),
    way = tour.at - first,
    [from, to] = [first, Math.min(first + 1, stops.length - 1)].map((i) => LOOKS[stops[i].dataset.look]),
    mix = (a, b) => a + (b - a) * way;
  const born = Math.min(Math.max((performance.now() - tour.born) / PUTS_TOGETHER, 0), 1),
    apart = Math.max(mix(from.apart, to.apart), 1 - born),
    near = mix(from.near, to.near);
  tour.time += seconds;
  // It goes straight from one part to the next one.
  const [a, b] = [from, to].map(({ part }) => part && pc.boxOf((p) => p.key === part, apart)),
    box = a && b ? a.map((v, i) => mix(v, b[i])) : a || b,
    lights = (p) => mix(...[from, to].map(({ part }) => (!part || p.key === part ? 1 : 0)));
  for (const p of layout.pieces)
    if (p.spins)
      p.turn =
        ((p.turn ?? 0) +
          (((s.rpm.length ? READINGS.fans(p.i ?? 0, s).rpm : null) ?? 900) / 60 / SLOWED) *
            seconds *
            born *
            2 *
            Math.PI) %
        (2 * Math.PI);
  const [yaw, pitch] = layout.home,
    lit = LIT[stops[nearest].id.slice(6)] ?? [],
    sway = still ? 0 : Math.sin(tour.time * 0.3) * (0.03 + 0.24 * (1 - near)) * born;
  pc.draw(
    {
      yaw: yaw + mix(from.yaw, to.yaw) + sway - 1.1 * (1 - Pc3d.eased(born)),
      pitch: pitch + mix(from.pitch, to.pitch) + 0.16 * (1 - Pc3d.eased(born)),
      zoom: 1,
      apart,
      area: narrow.matches ? [0.02, 0.04, 0.98, 0.96] : [0.04, 0.08, 0.96, 0.92],
      time: tour.time,
      focus: { box, near: box ? near : 0, keep: lights },
      power: () => smooth(0.72, 1, born),
      ...lightsNow(),
      table: document.documentElement.dataset.theme === "dark" ? 1 : 0,
      tint: getComputedStyle(helloCanvas).getPropertyValue("--ink").trim(),
      hot: (p) => (lit.includes(p.key) ? 0.35 * apart : 0),
    },
    sharpness(),
    glows(),
  );
  return Math.abs(goal - tour.at) > 0.002 || born < 1;
}
/** While it goes somewhere it is drawn with each picture of the screen: only then does it follow the hand. Still, it saves. */
function rollTour(now, turn) {
  if (turn !== tour.looping) return; // another one began meanwhile
  const passed = now - tour.last;
  keepUp(passed);
  tour.last = now;
  const shows = page === "hello" && !document.hidden && onScreen.has("tour");
  tour.hurried = shows && drawTour(Math.min(passed, 100) / 1000);
  if (tour.hurried) requestAnimationFrame((t) => rollTour(t, turn));
  else if (shows && flowRate > 0 && goesByItself()) paced(flowRate < 30 ? 12 : 40, (t) => rollTour(t, turn));
  else tour.looping = 0;
}
function roll() {
  if (page !== "hello" || tour.hurried) return;
  tour.hurried = true;
  tour.last = performance.now();
  const turn = (tour.looping = tour.last);
  requestAnimationFrame((t) => rollTour(t, turn));
}
addEventListener("focus", roll);
addEventListener("scroll", roll, { passive: true });
new ResizeObserver(() => {
  if (page === "hello") measureTour();
  roll();
}).observe($("tour"));
addEventListener("resize", () => {
  if (page === "hello") {
    measureTour();
    roll();
  }
});

/* The last hour, as the outline of a hill under the figure of now. */
let hourPoints = [],
  hourAt = 0;
async function loadHour() {
  if (Date.now() - hourAt < 60_000) return;
  hourAt = Date.now();
  try {
    const res = await fetch("/trend?3600");
    if (res.ok) hourPoints = (await res.json()).points;
  } catch {
    hourAt = 0; /* the status at the top already says that wattscope is closed */
  }
}
function renderHour(s) {
  loadHour();
  // Of the same as the big figure: what is measured or, without a single sensor, all that is estimated.
  const seesAll = s.whole != null || !s.measured,
    each = hourPoints
      .map(([t, cpu, gpu, ram, others]) => [
        t * 1000,
        (cpu ?? 0) + (gpu ?? 0) + (ram ?? 0) + (seesAll ? (others ?? 0) : 0),
      ])
      .filter(([t]) => t > Date.now() - 3.6e6),
    FEW = 3,
    box = $("hello-line"); // half a minute in each point of the line
  const line = [
    ...Array.from({ length: Math.floor(each.length / FEW) }, (_, i) => {
      const few = each.slice(i * FEW, (i + 1) * FEW);
      return [few[0][0], few.reduce((sum, [, w]) => sum + w, 0) / FEW];
    }),
    [s.t, watts],
  ];
  box.hidden = line.length < 20 || !watts;
  if (box.hidden) return;
  const all = line.map(([, w]) => w),
    [low, high] = [Math.min(...all), Math.max(...all)],
    top = Math.max(high, 1) * 1.06,
    begins = line[0][0],
    X = (t) => ((t - begins) / Math.max(line.at(-1)[0] - begins, 1)) * 600,
    Y = (w) => 90 - (w / top) * 84;
  const path = line.map(([t, w]) => `${X(t).toFixed(1)} ${Y(w).toFixed(1)}`).join("L");
  $("hello-hill").setAttribute("d", `M0 92L${path}V92Z`);
  $("hello-edge").setAttribute("d", `M${path}`);
  box.dataset.kind = s.measured ? "meas" : "est";
  $("hello-now").style.top = `${((Y(watts) / 92) * 100).toFixed(1)}%`;
  const from = Math.round((line.at(-1)[0] - begins) / 60_000);
  setText(
    $("hello-hour"),
    L(
      `${from > 55 ? "En la última hora" : `En los últimos ${from} minutos`}, entre ${s.measured ? "" : "≈ "}${nf0.format(low)} y ${wholeW(high)}`,
      `In the last ${from > 55 ? "hour" : `${from} minutes`}, between ${s.measured ? "" : "≈ "}${nf0.format(low)} and ${wholeW(high)}`,
    ),
  );
}

/** What is said under each stop, with the line of its kind: `[kind, figure, text]`. */
function liveOf(s) {
  const gpus = s.gpus.map((g, i) => [g, shortName(meta.gpus[i])]).filter(([g]) => g[0] != null),
    limit = meta.gpu_needs_limit && !meta.config.gpu_w;
  const estimated = s.total && [s.total[0] - s.sum, s.total[1] - s.sum],
    sees = hwinfoSees(s);
  return {
    cpu:
      s.cpu[0] == null
        ? [
            "none",
            "",
            L(
              "En esta PC, Windows no lo informa. Con HWiNFO abierto se mide igual.",
              "On this PC, Windows does not report it. With HWiNFO open it is measured all the same.",
            ),
          ]
        : s.cpu[1] === "est"
          ? [
              "est",
              `≈ ${fmtRange(s.cpu.slice(3))}`,
              L(
                "ahora. En esta PC nada lo mide, así que se estima por cuánto trabaja.",
                "now. On this PC nothing measures it, so it is estimated by how much it works.",
              ),
            ]
          : [
              "meas",
              fmtW(s.cpu[0]),
              s.cpu[2] === "HWiNFO"
                ? L("ahora. En esta PC lo mide HWiNFO.", "now. On this PC HWiNFO measures it.")
                : L("ahora, en esta PC", "now, on this PC"),
            ],
    gpu: !meta.gpus.length
      ? ["none", "", L("Esta PC no tiene una placa de video aparte.", "This PC has no video card of its own.")]
      : gpus.length
        ? [
            gpus[0][0][1],
            gpus.map(([[w, kind]]) => `${kind === "est" ? "≈ " : ""}${fmtW(w)}`).join(" + "),
            L(
              `ahora, tu ${gpus.map(([, name]) => name).join(L(" y tu ", " and your "))}`,
              `now, your ${gpus.map(([, name]) => name).join(" and your ")}`,
            ),
          ]
        : [
            "none",
            "",
            limit
              ? L(
                  "A la tuya le falta el límite: se carga en Tu PC.",
                  "Yours needs its limit: it is filled in in Your PC.",
                )
              : L("El driver de la tuya no lo informa.", "The driver of yours does not report it."),
          ],
    hwinfo:
      s.hwinfo === "on"
        ? [
            "meas",
            s.ram[2] === "HWiNFO" ? fmtW(s.ram[0]) : L("Listo", "Done"),
            s.ram[2] === "HWiNFO"
              ? L("ahora, tu memoria RAM", "now, your RAM")
              : L(`Ya lee ${sees}.`, `It already reads ${sees}.`),
          ]
        : s.hwinfo === "silent"
          ? [
              "none",
              "",
              L("Está abierto, pero todavía no comparte sus datos.", "It is open, but it does not share its data yet."),
            ]
          : ["none", "", L("Todavía no está abierto en esta PC.", "It is not open on this PC yet.")],
    rest:
      estimated && estimated[1] > 0.5
        ? ["est", `≈ ${fmtRange(estimated)}`, L("ahora, entre todos", "now, among all of them")]
        : ["none", "", L("Todavía faltan datos para estimarlo.", "There is not enough data to estimate it yet.")],
    outlet:
      s.plug != null
        ? ["meas", fmtW(s.plug), L("ahora, en tu enchufe", "now, at your plug")]
        : s.outlet
          ? ["est", `≈ ${fmtRange(s.outlet)}`, L("ahora, desde el enchufe", "now, from the outlet")]
          : ["none", "", L("En esta PC no hay con qué estimarlo.", "There is nothing to estimate it with on this PC.")],
  };
}
/** What HWiNFO adds on this PC, in a few words. */
function hwinfoSees(s) {
  const modules = (detail?.ram.modules ?? []).filter(([w]) => w != null).length,
    temps = [detail?.cpu.temp, ...(detail?.board ?? []).map((b) => b[1])].filter((t) => t != null).length;
  const list = [
    modules &&
      L(
        modules === 1 ? "los watts de un módulo de RAM" : `los watts de ${modules} módulos de RAM`,
        modules === 1 ? "the watts of one RAM module" : `the watts of ${modules} RAM modules`,
      ),
    s.rpm.length &&
      L(`la velocidad de ${s.rpm.length} conectores de ventiladores`, `the speed of ${s.rpm.length} fan headers`),
    temps && L(`${temps} temperaturas`, `${temps} temperatures`),
  ].filter(Boolean);
  return list.length > 1
    ? `${list.slice(0, -1).join(", ")}${L(" y ", " and ")}${list.at(-1)}`
    : (list[0] ?? L("sus sensores", "its sensors"));
}

/* What only the user knows, answered where it is asked. The same settings are in Your PC. */
const yoursTotal = $("yours-total"),
  yoursKwh = $("yours-kwh"),
  yoursTariff = $("yours-tariff"),
  yoursModel = $("yours-model"),
  yoursCooler = $("yours-cooler");
/** A price from the last bill, or as it was written. */
function pricePut(price) {
  if (!(price > 0)) return;
  tariffInput.value = Number(price.toFixed(2));
  for (const type of ["input", "change"]) tariffInput.dispatchEvent(new Event(type));
  sayOption($("yours-price"), "ok", L("Guardado", "Saved"));
  renderYours();
}
for (const field of [yoursTotal, yoursKwh])
  field.addEventListener("change", () => pricePut(yoursTotal.valueAsNumber / yoursKwh.valueAsNumber));
const caseWrong = (reason) => sayOption($("yours-case"), "error", reason);
yoursTariff.addEventListener("change", () => {
  yoursTotal.value = yoursKwh.value = "";
  pricePut(yoursTariff.valueAsNumber);
});
yoursModel.addEventListener("change", () => {
  const name = yoursModel.value.trim(),
    [form] = modelOf(name) ?? [];
  choose({ case_name: name, ...(form != null ? { case: form } : {}) }, caseWrong);
  sayOption(
    $("yours-case"),
    form != null || !name ? "ok" : "wait",
    !name
      ? L("Guardado", "Saved")
      : form != null
        ? L("Listo: el dibujo de arriba ya tiene su forma.", "Done: the drawing above has its shape now.")
        : L(
            "Ese no está en la lista: queda el nombre, y su forma se elige en el dibujo.",
            "That one is not on the list: the name stays, and its shape is chosen on the drawing.",
          ),
  );
});
yoursCooler.addEventListener("change", (e) => {
  choose({ cooler: e.target.value }, caseWrong);
  sayOption($("yours-case"), "ok", L("Guardado", "Saved"));
});
$("yours-fans").addEventListener("click", () => guideTo(guideSteps().findIndex(({ id }) => id === "inside")));
function renderYours(s = samples.at(-1)) {
  const done = {
    setup: !!meta.psu,
    price: rates.price > 0,
    case: !!(meta.config.case || meta.config.case_name || meta.config.fans || meta.config.cooler),
  };
  for (const [name, answered] of Object.entries(done)) {
    const card = $(`yours-${name}`);
    card.dataset.done = answered;
    card.hidden = name !== "price" && !meta.desktop;
  }
  setText(
    $("yours-setup-say"),
    done.setup
      ? psuTitle()
      : L(
          "Con ella, lo que sale del enchufe se estima con mucho menos margen.",
          "With it, what comes from the outlet is estimated with a much smaller margin.",
        ),
  );
  setText(
    $("yours-price-say"),
    done.price
      ? L(`${money.format(rates.price)} por kWh`, `${money.format(rates.price)} per kWh`)
      : L("Con eso, todo se ve también en plata.", "With it, everything shows in money too."),
  );
  renderCooling(s);
  setText($("yours-case-say"), $("cooling-say").textContent);
  const fill = (input, value) => {
    if (input !== document.activeElement) input.value = value;
  };
  fill(yoursModel, meta.config.case_name ?? "");
  if (!yoursTotal.value && !yoursKwh.value) fill(yoursTariff, rates.price || "");
  else fill(yoursTariff, "");
  yoursCooler.querySelector(`[value="${meta.config.cooler === "water" ? "water" : ""}"]`).checked = true;
}

let helloPhone = "";
function renderHelloPhone() {
  const key = meta.config.phone,
    { nodes, shut, link } = phoneScreen(),
    now = JSON.stringify([key, door, shut, phoneError]);
  if (now === helloPhone) return;
  helloPhone = now;
  $("hello-handset").replaceChildren(...nodes);
  const go = (text, className = "") => el("a", { className: `button ${className}`, href: "#phone" }, text),
    on = el("button", { type: "button", className: "primary" }, L("Activar", "Turn on"));
  on.addEventListener("click", async () => {
    on.disabled = true;
    await setPhone("new");
    on.disabled = false;
  });
  $("hello-phone-text").replaceChildren(
    el(
      "p",
      {},
      L(
        "Los watts, el costo y las temperaturas, desde el teléfono. Sirve para dejar la PC trabajando y mirarla desde el sillón.",
        "The watts, the cost and the temperatures, on your phone. It is for leaving the PC at work and looking at it from the sofa.",
      ),
    ),
    ...(!key
      ? [
          el(
            "p",
            { className: "note" },
            L(
              "Está apagado hasta que lo actives. En tu casa va por el wifi sin cifrar, y nadie entra sin el código.",
              "It is off until you turn it on. At home it goes through the wifi without encryption, and nobody comes in without the code.",
            ),
          ),
          el("p", { className: "save" }, on),
        ]
      : shut
        ? [
            el(
              "p",
              {},
              L(
                "Falta un permiso de Windows para que el teléfono pueda entrar.",
                "A permission of Windows is missing for the phone to come in.",
              ),
            ),
            el("p", { className: "save" }, go(L("Ver cómo darlo", "See how to give it"), "primary")),
          ]
        : link
          ? [
              el(
                "ol",
                {},
                el(
                  "li",
                  {},
                  L("Conectá el teléfono al mismo wifi que la PC.", "Connect the phone to the same wifi as the PC."),
                ),
                el("li", {}, L("Abrí la cámara y apuntá al código.", "Open the camera and point it at the code.")),
              ),
              el("p", { className: "save" }, go(L("Más opciones", "More options"))),
            ]
          : [el("p", { className: "save" }, go(L("Más opciones", "More options")))]),
    ...(phoneError ? [el("p", { role: "alert" }, phoneError)] : []),
  );
}

/** Its icon is read from the copy on this PC, so it shows as soon as there is one. */
let logoFor = "";
function showLogo(state) {
  if (logoFor === state) return;
  logoFor = state;
  for (const img of document.querySelectorAll(".hwinfo-logo")) {
    img.onload = () => {
      img.hidden = false;
      img.parentNode.classList.add("with-logo");
    };
    img.src = `/hwinfo.ico?${state}`;
  }
}
function renderHello(s) {
  if (!s) return;
  const some = wattsNow(s);
  setText($("hello-watts"), some);
  setText(
    $("hello-say"),
    some
      ? L("usa tu PC ahora mismo", "is what your PC uses right now")
      : L("Cuánta electricidad usa tu PC", "How much electricity your PC uses"),
  );
  for (const node of document.querySelectorAll("[data-live]")) {
    const [kind, figure, text] = liveOf(s)[node.dataset.live];
    node.closest(".stop").dataset.kind = kind;
    setText(node.firstElementChild, figure);
    setText(node.lastElementChild, text);
  }
  renderHour(s);
  showLogo(s.hwinfo);
  const check = $("hwinfo-check"),
    [title, text] = {
      on: [L("Listo", "Done"), L(`wattscope ya lee ${hwinfoSees(s)}.`, `wattscope already reads ${hwinfoSees(s)}.`)],
      silent: [L("Falta un paso", "One step to go"), HWINFO_SILENT],
      closed: [
        L("Esperando a HWiNFO", "Waiting for HWiNFO"),
        L(
          "Cuando lo abras, acá dice qué encontró. No hace falta volver a cargar la página.",
          "When you open it, this says what it found. There is no need to load the page again.",
        ),
      ],
    }[s.hwinfo];
  check.dataset.state = s.hwinfo;
  setText(check.children[0], title);
  setText(check.children[1], text);
  // Whoever has it already does not need the steps.
  const ready = s.hwinfo === "on",
    steps = $("hwinfo-steps");
  steps.hidden = !ready;
  $("hwinfo-how").hidden = ready && steps.ariaExpanded !== "true";
  setText(
    $("hwinfo-title"),
    ready
      ? L("HWiNFO ya está andando", "HWiNFO is already working")
      : L("Sumá HWiNFO en cuatro pasos", "Add HWiNFO in four steps"),
  );
  openTour(s);
  renderYours();
  renderHelloPhone();
  roll();
}
$("hwinfo-steps").addEventListener("click", (e) => {
  const open = e.currentTarget.ariaExpanded !== "true";
  e.currentTarget.ariaExpanded = open;
  setText(
    e.currentTarget,
    open ? L("Esconder los pasos", "Hide the steps") : L("Ver los pasos igual", "See the steps anyway"),
  );
  $("hwinfo-how").hidden = !open;
});
/** Whoever goes on to the figures has seen it: it does not come back, unless they want it to. */
function leaveHello() {
  const welcome = $("hello-once").checked ? "done" : "";
  if (meta && meta.config.welcome !== welcome) {
    meta.config.welcome = welcome;
    saveConfig({ welcome }).catch(() => {}); // it is offered again next time
  }
  if (!tour.pc) return;
  helloCanvas = letGo(helloCanvas);
  Object.assign(tour, { pc: null, layout: null, made: "" });
}
