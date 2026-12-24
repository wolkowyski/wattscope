/* ---------- the first settings, step by step ---------- */
// A bar at the bottom that takes whoever comes from the welcome to the real sections, one by one.
// It fills in nothing by itself and every step can be skipped.
const guideBar = $("guide");
/** Each step: its section, what to do there and whether it is already done. */
const GUIDE = [
  {
    id: "setup",
    name: L("Fuente", "Supply"),
    title: L("Elegí tu fuente", "Choose your power supply"),
    text: L(
      "Escribí la marca o el modelo, que está en su etiqueta. Con ella, lo que sale del enchufe se estima con mucho menos margen.",
      "Type its brand or model, which is on its label. With it, what comes from the outlet is estimated with a much smaller margin.",
    ),
    done: () => !!meta.psu,
    desk: true,
  },
  {
    id: "inside",
    name: L("Gabinete", "Case"),
    title: L("Armá tu PC", "Build your PC"),
    text: L(
      "Elegí el gabinete, el cooler y dónde va cada ventilador: el dibujo queda como la tuya y los ventiladores se cuentan bien.",
      "Choose the case, the cooler and where each fan goes: the drawing looks like yours and the fans are counted right.",
    ),
    done: () => !!(meta.config.case || meta.config.fans || meta.config.cooler),
    desk: true,
    open: () => openBuilder(true),
  },
  {
    id: "price",
    name: L("Precio", "Price"),
    title: L("Cargá el precio de la luz", "Fill in the price of electricity"),
    text: L(
      "Dividí el total de tu última boleta por los kWh que te cobraron. Desde ahí todo se ve también en plata.",
      "Divide the total of your last bill by the kWh it charged. From then on everything shows in money too.",
    ),
    done: () => rates.price > 0,
  },
  {
    id: "phone",
    name: L("Celular", "Phone"),
    title: L("Miralo desde el celular", "See it on your phone"),
    text: L(
      "Si querés. Activalo y escaneá el código con la cámara.",
      "If you like. Turn it on and scan the code with the camera.",
    ),
    done: () => !!meta.config.phone,
  },
];
const guideSteps = () => GUIDE.filter((step) => !(step.desk && !meta.desktop));
let guideAt = Number(sessionStorage.getItem("wattscope.guide") ?? 0),
  guiding = sessionStorage.getItem("wattscope.guide") != null;
function keepGuide(at) {
  document.querySelector(".guided")?.classList.remove("guided");
  if (scene.building) openBuilder(false);
  guiding = at != null;
  guideAt = at ?? 0;
  if (guiding)
    sessionStorage.setItem("wattscope.guide", at); // changing the language loads the page again
  else sessionStorage.removeItem("wattscope.guide");
}
function guideTo(at) {
  const steps = guideSteps();
  if (at >= steps.length) return endGuide();
  keepGuide(at);
  const { id, open } = steps[at];
  window.history.pushState(null, "", `#${id}`);
  goTo($(id));
  $(id).classList.add("guided");
  open?.();
  renderGuide();
  $("guide-title").focus({ preventScroll: true });
}
function endGuide() {
  keepGuide(null);
  renderGuide();
}
function renderGuide() {
  const shows = !remote && guiding && !["screen", "obs", "hello"].includes(page),
    steps = guideSteps(),
    step = steps[guideAt];
  guideBar.hidden = !shows;
  document.body.classList.toggle("with-guide", shows);
  if (!shows) return;
  setText($("guide-title"), step.title);
  setText($("guide-text"), step.text);
  setText($("guide-later"), L("Dejarlo acá", "Leave it here"));
  setText(
    $("guide-next"),
    guideAt === steps.length - 1 ? L("Terminar", "Finish") : step.done() ? L("Siguiente", "Next") : L("Saltar", "Skip"),
  );
  const list = $("guide-steps");
  if (list.children.length !== steps.length)
    list.replaceChildren(
      ...steps.map(({ name }, i) => {
        const button = el("button", { type: "button" }, name);
        button.addEventListener("click", () => guideTo(i));
        return el("li", {}, button);
      }),
    );
  steps.forEach((each, i) => {
    const button = list.children[i].firstChild,
      done = each.done();
    button.toggleAttribute("aria-current", i === guideAt);
    if (i === guideAt) button.setAttribute("aria-current", "step");
    button.classList.toggle("done", done);
    button.ariaLabel = done ? L(`${each.name}, listo`, `${each.name}, done`) : each.name;
  });
}
$("guide-next").addEventListener("click", () => guideTo(guideAt + 1));
$("guide-later").addEventListener("click", endGuide);

/* ---------- a newer version ---------- */
const RELEASES = "https://github.com/wolkowyski/wattscope/releases/latest",
  RENEWED = "wattscope.renewed"; // the version that was here before pressing the button
let renewing = false,
  renewWrong = "";
function renderUpdate() {
  const { checked, version, newer, error } = meta.update,
    hidden = localStorage.getItem("wattscope.update") === version,
    former = localStorage.getItem(RENEWED),
    fresh = !renewing && former && former !== meta.version;
  const box = $("update-alert");
  box.hidden = remote || !(fresh || renewing || (newer && !hidden));
  box.dataset.state = fresh ? "ok" : "";
  if (fresh || newer)
    setText(
      $("update-text"),
      fresh
        ? L(`Listo: wattscope ya es la ${meta.version}.`, `Done: wattscope is now ${meta.version}.`)
        : renewing
          ? L(
              `Descargando la ${version}. Se cierra y se abre sola en un momento.`,
              `Downloading ${version}. It will close and open by itself in a moment.`,
            )
          : renewWrong ||
            L(
              `Salió wattscope ${version} y tenés la ${meta.version}.`,
              `wattscope ${version} is out and you have ${meta.version}.`,
            ),
    );
  if (remote) return;
  const when = checked && momentSince(checked * 1000),
    say = $("update-say");
  for (const button of document.querySelectorAll("[data-renew]")) {
    button.hidden = !newer || fresh;
    button.disabled = renewing;
  }
  setText($("update-close"), fresh ? L("Entendido", "Got it") : L("Ahora no", "Not now"));
  $("update-close").hidden = $("update-now").disabled = renewing;
  say.dataset.state = renewing ? "wait" : error || renewWrong ? "error" : "";
  if (renewing) setText(say, L("Descargando", "Downloading"));
  else if (error || renewWrong) setText(say, error || renewWrong);
  else if (newer)
    setLinked(say, L(`Está la ${version}. `, `There is ${version}. `), [
      L("Ver qué trae", "See what it brings"),
      RELEASES,
    ]);
  else
    setText(
      say,
      checked ? L(`Tenés la última. Se preguntó ${when}.`, `You have the latest one. It was asked ${when}.`) : "",
    );
}
$("update-close").addEventListener("click", () => {
  if (localStorage.getItem(RENEWED)) localStorage.removeItem(RENEWED);
  else localStorage.setItem("wattscope.update", meta.update.version);
  renderUpdate();
});
/** If all goes well nobody answers: the version that was asked closes, and the page loads again when the new one is there. */
async function renew() {
  [renewing, renewWrong] = [true, ""];
  localStorage.setItem(RENEWED, meta.version);
  renderUpdate();
  const res = await fetch("/update/install", { method: "POST" }).catch(() => null);
  if (!res) return;
  [renewing, renewWrong] = [false, await res.text()];
  localStorage.removeItem(RENEWED);
  renderUpdate();
}
for (const button of document.querySelectorAll("[data-renew]")) button.addEventListener("click", renew);
$("update-now").addEventListener("click", async () => {
  const button = $("update-now"),
    say = $("update-say");
  button.disabled = true;
  say.dataset.state = "wait";
  setText(say, L("Preguntando a GitHub", "Asking GitHub"));
  const res = await fetch("/update", { method: "POST" }).catch(() => null);
  button.disabled = false;
  if (!res) {
    say.dataset.state = "error";
    setText(say, NO_ANSWER);
  } // otherwise the settings bring the answer
});
