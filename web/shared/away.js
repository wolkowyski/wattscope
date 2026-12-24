/* ---------- when the PC goes away ---------- */
// The last reading is not the current one: when they stop coming, the figures turn into dashes, the
// PC of the drawing turns off, and a notice says what happened, when, and what comes next.
const REMAINS = remote
  ? L(
      "Cuando la prendas y wattscope se abra, esta página sigue sola. Si la reiniciaste, es cuestión de un momento.",
      "When you turn it on and wattscope opens, this page goes on by itself. If you restarted it, it is a matter of a moment.",
    )
  : L("Cuando wattscope se abra, esta página sigue sola.", "When wattscope opens, this page goes on by itself.");
/** Why the readings stopped: the icon, a few words for the top, what happened and what comes next. */
const FAREWELLS = {
  off: ["off", L("PC apagada", "PC off"), L("La PC se apagó", "The PC was turned off"), REMAINS],
  session: [
    "off",
    L("Sesión cerrada", "Signed out"),
    L("Se cerró la sesión de Windows", "Somebody signed out of Windows"),
    REMAINS,
  ],
  asleep: [
    "asleep",
    L("PC suspendida", "PC asleep"),
    L("La PC se suspendió", "The PC went to sleep"),
    remote
      ? L(
          "Cuando la despiertes, tocá «Reintentar». Esta página no la llama sola porque eso podría despertarla.",
          "When you wake it up, press “Try again”. This page does not call it by itself because that could wake it up.",
        )
      : L("Al despertar, esta página sigue sola.", "When it wakes up, this page goes on by itself."),
  ],
  closed: [
    "away",
    L("wattscope cerrado", "wattscope closed"),
    remote
      ? L("wattscope se cerró en la PC", "wattscope was closed on the PC")
      : L("wattscope está cerrado", "wattscope is closed"),
    remote
      ? L(
          "La PC puede seguir prendida, pero nadie la está midiendo. Cuando wattscope se abra, esta página sigue sola.",
          "The PC may still be on, but nobody is measuring it. When wattscope opens, this page goes on by itself.",
        )
      : L("Abrilo y esta página sigue sola.", "Open it and this page goes on by itself."),
  ],
  silent: [
    "away",
    L("Sin conexión", "Not connected"),
    remote
      ? L("La PC dejó de responder", "The PC stopped answering")
      : L("wattscope dejó de responder", "wattscope stopped answering"),
    remote
      ? L(
          "Puede ser un corte de luz, que esté apagada, suspendida o en otra red, o el wifi. Esta página la sigue buscando.",
          "It may be a power cut, that it is off, asleep or on another network, or the wifi. This page keeps looking for it.",
        )
      : L(
          "Puede que se haya cerrado. Abrilo y esta página sigue sola.",
          "It may have closed. Open it and this page goes on by itself.",
        ),
  ],
  renewing: [
    "away",
    L("Actualizando", "Updating"),
    L("Se está abriendo la versión nueva", "The new version is opening"),
    L("Son unos segundos, y esta página sigue sola.", "It takes a few seconds, and this page goes on by itself."),
  ],
  network: [
    "away",
    L("Sin red", "No network"),
    L("Este equipo se quedó sin red", "This device has no network"),
    L(
      "La PC puede estar bien: lo que falta es la conexión de acá. Esta página sigue sola cuando vuelva.",
      "The PC may be fine: what is missing is the connection here. This page goes on by itself when it comes back.",
    ),
  ],
};
const farewellOf = () =>
  renewing
    ? FAREWELLS.renewing
    : (FAREWELLS[gone.why === "silent" && remote && !navigator.onLine ? "network" : gone.why] ?? FAREWELLS.silent);
const agoFormat = new Intl.RelativeTimeFormat(LOCALE);
function ago(ms) {
  const minutes = Math.floor((Date.now() - ms) / 60_000);
  return minutes < 1
    ? L("recién", "just now")
    : minutes < 60
      ? agoFormat.format(-minutes, "minute")
      : minutes < 48 * 60
        ? agoFormat.format(-Math.floor(minutes / 60), "hour")
        : agoFormat.format(-Math.floor(minutes / 1440), "day");
}
function renderAway() {
  $("away").hidden = !gone;
  if (!gone) return;
  const [sign, short, what, next] = farewellOf(),
    { at, watts: last } = gone;
  setStatus("lost", short);
  document.title = `${short}, wattscope`;
  $("away").dataset.sign = sign;
  $("away").querySelector("use").setAttribute("href", `#i-${sign}`);
  setText($("away-what"), what);
  setText(
    $("away-when"),
    !at
      ? ""
      : `${upper(momentSince(at))}, ${ago(at)}.${last > 0 ? L(` Lo último que midió fueron ${nf0.format(last)} W.`, ` The last thing it measured was ${nf0.format(last)} W.`) : ""}`,
  );
  setText($("away-next"), next);
  // Even if the answer is no at once, it shows that it was tried.
  const looking = searching || performance.now() - searchedAt < 900;
  $("retry").setAttribute("aria-disabled", looking);
  setText($("retry"), looking ? L("Buscando", "Looking") : L("Reintentar", "Try again"));
}

/** What only is true while the PC is there, on every page. The names, the totals and the history stay. */
const LIVE_FIGURES = `#ac, #ac-range, #dc, #eff, #loss, #load-text, #screen-watts, #tree .br-head > span, #tree :is([data-key="ram"], [data-key="fans"], [data-key="board"]) .mini small, #tabs .w,
  #facts dd:not([data-kept]), #stage :is(.core-text > :not(:first-child), .gauge > :last-child, .stick p > span:not(.dim), .drive > span, .rotors .dim), #workers li > span`;
function blankFigures() {
  for (const id of ["ac", "dc"]) shown.delete(id); // the ones that were still rolling
  for (const node of document.querySelectorAll(LIVE_FIGURES)) if (node.textContent) setText(node, "—");
  for (const { value } of SERIES) setText(value, "—");
  for (const node of [$("ac-note"), ...$("tabs").querySelectorAll(".dim")]) setText(node, "\u00a0"); // it keeps its place
  setText($("dc-note"), L("sin lecturas", "no readings"));
  setText($("bar-watts"), "");
}
/** `why`: one of `FAREWELLS`. `at`: when, if it is known. */
function goAway(why, at) {
  if (gone && (gone.why !== "silent" || why === "silent")) return renderAway(); // the first reason is the good one
  const last = samples.at(-1),
    first = !gone;
  gone = { why, at: at ?? last?.t ?? gone?.at, watts: last ? last.measured || last.guess : gone?.watts };
  renderAway();
  if (!first) return;
  if (last) for (const each of glances) each.update(last);
  render();
  if (pc3d && scene.layout) settle({ power: 0 }, 2200); // the lights at once, and the fans little by little
  relief.paint(0);
}
function comeBack() {
  gone = null;
  renderAway();
  if (pc3d && scene.layout) turnOn();
}
addEventListener("online", () => gone && connect());
addEventListener("offline", () => gone && renderAway());
