/* ---------- the first settings, step by step ---------- */
// A bar at the bottom that takes whoever is new to the real sections, one by one. It fills in
// nothing by itself, every step can be skipped, and Help starts it again.
const guideBar = $("guide");
/** Each step: its section, what to do there and whether it is already done. */
const GUIDE = [
  { id: "setup", name: L("Fuente", "Supply"), title: L("Elegí tu fuente", "Choose your power supply"), text: L("Escribí la marca o el modelo, que está en su etiqueta. Con ella, lo que sale del enchufe se estima con mucho menos margen.", "Type its brand or model, which is on its label. With it, what comes from the outlet is estimated with a much smaller margin."), done: () => !!meta.psu || dirty, desk: true },
  { id: "inside", name: L("Gabinete", "Case"), title: L("Armá tu PC", "Build your PC"), text: L("Elegí el gabinete, el cooler y dónde va cada ventilador: el dibujo queda como la tuya y los ventiladores se cuentan bien.", "Choose the case, the cooler and where each fan goes: the drawing looks like yours and the fans are counted right."), done: () => !!(meta.config.case || meta.config.fans || meta.config.cooler), desk: true, open: () => openBuilder(true) },
  { id: "price", name: L("Precio", "Price"), title: L("Cargá el precio de la luz", "Fill in the price of electricity"), text: L("Dividí el total de tu última boleta por los kWh que te cobraron. Desde ahí todo se ve también en plata.", "Divide the total of your last bill by the kWh it charged. From then on everything shows in money too."), done: () => rates.price > 0 },
  { id: "phone", name: L("Celular", "Phone"), title: L("Miralo desde el celular", "See it on your phone"), text: L("Si querés. Activalo y escaneá el código con la cámara.", "If you like. Turn it on and scan the code with the camera."), done: () => !!meta.config.phone },
];
const guideSteps = () => GUIDE.filter((step) => !(step.desk && meta.portable));
let guideAt = Number(sessionStorage.getItem("wattscope.guide") ?? -1), guiding = sessionStorage.getItem("wattscope.guide") != null; // -1: the greeting
function keepGuide(at) {
  document.querySelector(".guided")?.classList.remove("guided");
  if (scene.building) openBuilder(false);
  guiding = at != null;
  guideAt = at ?? -1;
  if (guiding) sessionStorage.setItem("wattscope.guide", at); // changing the language loads the page again
  else sessionStorage.removeItem("wattscope.guide");
}
function guideTo(at) {
  const steps = guideSteps();
  if (dirty) form.requestSubmit(); // the supply is in a form that has its own button to save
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
  if (meta.config.welcome !== "done") saveConfig({ ...meta.config, welcome: "done" }).catch(() => {}); // it is offered again next time
  meta.config.welcome = "done";
  renderGuide();
}
function renderGuide() {
  const shows = !remote && (guiding || meta.config.welcome !== "done") && page !== "screen" && page !== "obs", steps = guideSteps(), step = steps[guideAt];
  guideBar.hidden = !shows;
  document.body.classList.toggle("with-guide", shows);
  if (!shows) return;
  setText($("guide-title"), step ? step.title : L("wattscope ya está midiendo", "wattscope is already measuring"));
  setText($("guide-text"), step ? step.text : L(`Con ${steps.length} datos que Windows no sabe queda a tu medida. Lleva un par de minutos y todo se puede saltar.`, `With ${steps.length} things that Windows does not know, it fits your PC. It takes a couple of minutes and everything can be skipped.`));
  setText($("guide-later"), step ? L("Dejarlo acá", "Leave it here") : L("Ahora no", "Not now"));
  setText($("guide-next"), !step ? L("Empezar", "Start") : guideAt === steps.length - 1 ? L("Terminar", "Finish") : step.done() ? L("Siguiente", "Next") : L("Saltar", "Skip"));
  const list = $("guide-steps");
  list.hidden = !step;
  if (list.children.length !== steps.length) list.replaceChildren(...steps.map(({ name }, i) => {
    const button = el("button", { type: "button" }, name);
    button.addEventListener("click", () => guideTo(i));
    return el("li", {}, button);
  }));
  steps.forEach((each, i) => {
    const button = list.children[i].firstChild, done = each.done();
    button.toggleAttribute("aria-current", i === guideAt);
    if (i === guideAt) button.setAttribute("aria-current", "step");
    button.classList.toggle("done", done);
    button.ariaLabel = done ? L(`${each.name}, listo`, `${each.name}, done`) : each.name;
  });
}
$("guide-next").addEventListener("click", () => guideTo(guideAt + 1));
$("guide-later").addEventListener("click", endGuide);
$("guide-again").addEventListener("click", () => { keepGuide(-1); guideTo(0); });

/* ---------- a newer version ---------- */
const RELEASES = "https://github.com/wolkowyski/wattscope/releases/latest";
function renderUpdate() {
  const { checked, version, newer, error } = meta.update, hidden = localStorage.getItem("wattscope.update") === version;
  $("update-alert").hidden = remote || !newer || hidden;
  if (newer) setText($("update-text"), L(`Salió wattscope ${version} y tenés la ${meta.version}.`, `wattscope ${version} is out and you have ${meta.version}.`));
  if (remote) return;
  const when = checked && momentSince(checked * 1000), say = $("update-say");
  say.dataset.state = error ? "error" : "";
  if (error) setText(say, error);
  else if (newer) setLinked(say, L(`Está la ${version}. `, `There is ${version}. `), [L("Ver qué trae y descargarla", "See what it brings and download it"), RELEASES]);
  else setText(say, checked ? L(`Tenés la última. Se preguntó ${when}.`, `You have the latest one. It was asked ${when}.`) : "");
}
$("update-close").addEventListener("click", () => { localStorage.setItem("wattscope.update", meta.update.version); renderUpdate(); });
$("update-now").addEventListener("click", async () => {
  const button = $("update-now"), say = $("update-say");
  button.disabled = true;
  say.dataset.state = "wait";
  setText(say, L("Preguntando a GitHub", "Asking GitHub"));
  const res = await fetch("/update", { method: "POST" }).catch(() => null);
  button.disabled = false;
  if (!res) { say.dataset.state = "error"; setText(say, NO_ANSWER); } // otherwise the settings bring the answer
});
