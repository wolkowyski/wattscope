/* ---------- pages ---------- */
// There is one address and three pages: what goes after the # says which one, or which section of
// one of them. All of them share the same readings, so changing page asks for nothing.
const SLUGS = {
  ahora: "now",
  now: "now",
  historial: "history",
  history: "history",
  "tu-pc": "pc",
  "your-pc": "pc",
  pantalla: "screen",
  screen: "screen",
  obs: "obs",
  bienvenida: "hello",
  welcome: "hello",
};
const pages = new Map([...document.querySelectorAll("[data-page]")].map((node) => [node.dataset.page, node]));
const menu = $("menu");
let page = "",
  waiting = false,
  fromMenu = false,
  aim = null,
  aimUntil = 0; // `aim`: the section to go to, while what comes before it is still filling up
for (const type of ["wheel", "pointerdown", "keydown"])
  addEventListener(
    type,
    () => {
      aim = null;
    },
    { passive: true },
  );
/** The mark that slides under the current page. */
function markPage() {
  const a = menu.querySelector("[aria-current]");
  if (!a) return menu.style.setProperty("--mark-w", 0);
  menu.style.setProperty("--mark-x", `${a.offsetLeft}px`);
  menu.style.setProperty("--mark-w", a.offsetWidth);
}
function showPage(name) {
  if (remote && name === "hello") name = "now"; // it is about setting up this PC
  if (page === "hello" && name !== page) leaveHello();
  if (page === "pc" && name !== page) leavePlate();
  page = name;
  for (const [each, node] of pages) node.hidden = each !== name;
  for (const a of menu.children) a.toggleAttribute("aria-current", a.dataset.to === name);
  menu.querySelector("[aria-current]")?.setAttribute("aria-current", "page");
  markPage();
  showGlance(name);
}
if (remote) document.querySelector(".brand a").href = L("#ahora", "#now"); // the welcome is about setting up the PC
/** Opens the page of a section, if it is in another one, and goes there. */
function goTo(section) {
  const name = section.closest("[data-page]").dataset.page;
  section.closest(".off")?.classList.remove("off"); // somebody hid it, and now asks for it
  const pane = section.closest("[data-pane]");
  if (pane) showPane(pane.dataset.pane);
  if (isFolded(section.id)) fold(section.id, true);
  if (name !== page) {
    showPage(name);
    aim = section;
    aimUntil = performance.now() + (meta ? 1500 : 5000);
  }
  // The first section of a group goes with its title and the menu.
  if (pane?.querySelector("section") === section) {
    aim = null;
    scrollTo({ top: 0, behavior: "instant" });
  } else section.scrollIntoView();
  if (meta) render();
}
function route() {
  const part = location.hash.slice(1).match(PART_SLUG)?.[1],
    menuSaid = fromMenu;
  fromMenu = false;
  if (part) {
    // a part on its own, wherever the page was
    const near = page === "now" && lonePart;
    if (!near) goTo($("inside"));
    return enterPart(part);
  }
  if (lonePart) {
    leavePart();
    // Back to the whole PC, which is right there.
    if (
      page === "now" &&
      !menuSaid &&
      (SLUGS[location.hash.slice(1)] ?? "now") === "now" &&
      !$(location.hash.slice(1) || "-")
    )
      return render();
  }
  const hash = location.hash.slice(1).split(":")[0],
    section = hash && !(hash in SLUGS) && $(hash); // after the colon, what to show on a stream
  if (section && section.closest("[data-page]")) {
    return goTo(section);
  }
  // Who opens it for the first time sees the welcome, and the settings say who that is.
  if (!hash && !remote && !meta && !localStorage.getItem("wattscope.welcomed")) {
    waiting = true;
    return;
  }
  showPage(SLUGS[hash] ?? "now");
  scrollTo({ top: 0, behavior: "instant" });
  if (meta) render();
}
/** Once the settings are here: somebody new goes to the welcome, unless the address asks for something else. */
function greet() {
  waiting = false;
  if (!remote && meta.config.welcome !== "done" && !location.hash) {
    window.history.replaceState(null, "", L("#bienvenida", "#welcome"));
    showPage("hello");
  } else if (!page) route();
}
addEventListener("hashchange", route);
addEventListener("resize", markPage);
document.fonts.ready.then(markPage);
// The address does not change if that page is already open: then it goes back to the top.
menu.addEventListener("click", (e) => {
  fromMenu = true;
  if (e.target.hash === location.hash) scrollTo({ top: 0 });
});
$("to-top").addEventListener("click", () => scrollTo({ top: 0 }));

/* Your PC has too much for one page: it shows one group at a time, and the menu beside it says how each one is. */
const panes = new Map([...document.querySelectorAll("[data-pane]")].map((node) => [node.dataset.pane, node])),
  sideLinks = new Map([...$("side").children].map((a) => [a.dataset.side, a]));
function showPane(name) {
  for (const [each, node] of panes) node.hidden = each !== name;
  for (const [each, a] of sideLinks) {
    a.toggleAttribute("aria-current", each === name);
    if (each === name) a.setAttribute("aria-current", "page");
  }
}
showPane("gear");
function renderSide() {
  const { config } = meta,
    last = trials.done.at(-1),
    warned = [
      config.hot_cpu,
      config.hot_gpu,
      config.warn_alone,
      config.warn_resting,
      config.budget,
      config.updates,
    ].filter(Boolean).length,
    watching = door?.devices?.filter(({ ip }) => ip).length;
  const says = {
    gear: plateTitle(),
    measure: rates.price
      ? L(`${money.format(rates.price)} por kWh`, `${money.format(rates.price)} per kWh`)
      : L("Falta el precio de la luz", "The price of electricity is missing"),
    trial: trials.running
      ? L("En marcha", "Running")
      : last
        ? L(`La última, ${momentSince(last.start * 1000)}`, `The last one, ${momentSince(last.start * 1000)}`)
        : L("Sin hacer", "Not done yet"),
    whatif: L("Otra placa, otro procesador…", "Another card, another processor…"),
    warn: warned
      ? L(warned === 1 ? "Uno activo" : `${warned} activos`, `${warned} on`)
      : L("Ninguno activo", "None on"),
    screens: !config.phone
      ? L("El celular, apagado", "The phone, off")
      : watching
        ? L(
            watching === 1 ? "Un equipo mirando" : `${watching} equipos mirando`,
            watching === 1 ? "One device looking" : `${watching} devices looking`,
          )
        : L("El celular, activado", "The phone, on"),
    looks: document.querySelector('[name="palette"]:checked')?.closest("label").textContent.trim() ?? "",
    data: hours.length ? L(`Desde el ${firstDay()}`, `Since ${firstDay()}`) : L("Todavía vacío", "Still empty"),
    help: L("Qué es cada número", "What each figure is"),
  };
  for (const [name, a] of sideLinks) setText(a.querySelector("small"), says[name]);
  sideLinks.get("whatif").hidden = !meta.desktop; // in the others the parts do not change
}

/* What draws itself waits until it is seen: the rule under each title, the chart and the meter. */
const firstSight = new IntersectionObserver(
  (entries) => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      firstSight.unobserve(target);
      target.classList.add("seen");
      if (target.id === "chart") unroll();
      else if (meta) render();
    }
  },
  { rootMargin: "0px 0px -12% 0px" },
);
for (const node of document.querySelectorAll("section, #chart, #meter")) firstSight.observe(node);
const seen = (id) => $(id).classList.contains("seen");
