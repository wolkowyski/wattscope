/* ---------- a few figures in sight ---------- */
// The same small board for the window that stays over the rest, the full screen and a stream. It
// takes the size of the place where it is put.
const glances = new Set();
const SHOWN = {
  outlet: L("Enchufe", "Outlet"),
  cpu: "CPU",
  gpu: "GPU",
  ram: "RAM",
  heat: L("Temperaturas", "Temperatures"),
  today: L("Costo de hoy", "Cost of today"),
};
/** `show`: which of `SHOWN` it has. */
function glance(show = Object.keys(SHOWN)) {
  const has = (key) => show.includes(key),
    total = el("b", {}, "—"),
    outlet = el("p", { className: "g-outlet" }),
    today = el("p", { className: "g-today" }),
    wheel = el("div", { className: "rim" }),
    line = svg("path"),
    trace = svg(
      "svg",
      { class: "g-line", viewBox: `0 0 ${LIVE_S} 100`, preserveAspectRatio: "none", "aria-hidden": "true" },
      line,
    );
  const list = ["cpu", "gpu", "ram"].filter(has).map((key) => {
    const part = { key, watts: el("b"), degrees: el("span"), bar: el("i") };
    part.node = el(
      "li",
      {},
      icon(key),
      el("span", { className: "g-name" }, key.toUpperCase()),
      part.watts,
      part.degrees,
      el("i", { className: "g-bar" }, part.bar),
    );
    part.node.style.setProperty("--c", `var(--${key})`);
    return part;
  });
  const node = el(
    "div",
    { className: "glance" },
    el(
      "div",
      { className: "g-main" },
      el("p", { className: "g-watts" }, total, el("span", {}, "W")),
      ...(has("outlet") ? [outlet] : []),
      ...(has("today") ? [today] : []),
    ),
    el("ul", { className: "g-parts" }, ...list.map((part) => part.node)),
    el("div", { className: "slot", ariaHidden: "true" }, wheel),
    trace,
  );
  return {
    node,
    wheel,
    update(s) {
      setText(total, wattsNow(s).replace(" W", "") || "—");
      setText(
        outlet,
        s.plug == null && s.outlet
          ? `≈ ${fmtRange(s.outlet)} ${L("en el enchufe", "at the outlet")}`
          : s.plug != null
            ? L("medidos en el enchufe", "measured at the outlet")
            : "",
      );
      if (hoursState !== "loading" && money) {
        const [energy, cost] = amountOf(used(dayStart(0)));
        setText(today, `${L("Hoy", "Today")}: ${cost || energy}`);
      }
      if (gone) {
        setText(total, "—");
        setText(outlet, [farewellOf()[1], gone.at && momentSince(gone.at)].filter(Boolean).join(", "));
        for (const { watts: w, degrees, bar } of list) {
          setText(w, "—");
          setText(degrees, "");
          bar.style.transform = "scaleX(0)";
        }
        return;
      }
      const top = Math.max(100, ...list.map(({ key }) => s.series[key] ?? 0));
      for (const { key, node: li, watts: w, degrees, bar } of list) {
        const value = s.series[key],
          c = has("heat") ? s.heat[{ cpu: 0, gpu: 1 }[key]] : null;
        li.hidden = value == null;
        setText(w, `${isEstimated({ key }, s) ? "≈ " : ""}${nf0.format(value ?? 0)} W`);
        setText(degrees, c == null ? "" : celsius(c));
        bar.style.transform = `scaleX(${Math.min((value ?? 0) / top, 1).toFixed(3)})`;
      }
      if (!trace.clientWidth) return; // only the big one has it
      const highest = Math.max(100, ...samples.map((one) => one.measured || one.guess)) * 1.1;
      line.setAttribute(
        "d",
        samples
          .map(
            (one, i) =>
              `${i ? "L" : "M"}${(LIVE_S - (s.t - one.t) / 1000).toFixed(1)} ${(100 - ((one.measured || one.guess) / highest) * 100).toFixed(1)}`,
          )
          .join(""),
      );
    },
  };
}
function putGlance(box, one) {
  box.append(one.node);
  glances.add(one);
  if (samples.length) one.update(samples.at(-1));
  return one;
}
function dropGlance(one) {
  one?.node.remove();
  glances.delete(one);
}

/* The whole screen. The figures move a little every minute, so that none stays burnt on it. */
let onView = null,
  awake = null,
  quietTimer = 0;
async function stayAwake() {
  awake = await navigator.wakeLock?.request("screen").catch(() => null);
}
function showGlance(name) {
  const root = document.documentElement,
    view = name === "screen" || name === "obs" ? name : "";
  if ((root.dataset.view ?? "") === view) return;
  dropGlance(onView);
  onView = null;
  awake?.release();
  awake = null;
  if (!view) {
    delete root.dataset.view;
    if (document.fullscreenElement) document.exitFullscreen();
    return;
  }
  root.dataset.view = view;
  const chosen = location.hash
    .split(":")[1]
    ?.split(",")
    .filter((key) => key in SHOWN);
  onView = putGlance($(view), glance(view === "obs" && chosen ? chosen : undefined));
  if (view === "screen") stayAwake();
}
setInterval(() => {
  if (onView && page === "screen")
    $("screen").style.translate = `${Math.round(Math.random() * 24 - 12)}px ${Math.round(Math.random() * 16 - 8)}px`;
}, 60_000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && page === "screen") stayAwake();
});
function openScreen() {
  location.hash = L("#pantalla", "#screen");
  document.documentElement.requestFullscreen?.().catch(() => {}); // an iPhone does not let pages do it
}
function leaveScreen() {
  location.hash = L("#ahora", "#now");
}
$("screen-out").addEventListener("click", leaveScreen);
document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement && page === "screen") leaveScreen();
});
addEventListener("keydown", (e) => {
  if (e.key === "Escape" && page === "screen") leaveScreen();
});
// The button to go out and the pointer show only while somebody moves it.
$("screen").addEventListener("pointermove", () => {
  $("screen").classList.add("moved");
  clearTimeout(quietTimer);
  quietTimer = setTimeout(() => $("screen").classList.remove("moved"), 3000);
});

/* The small window that stays over the others. */
let mini = null;
const canMini = "documentPictureInPicture" in window;
async function openMini() {
  if (mini) return mini.close();
  try {
    mini = await documentPictureInPicture.requestWindow({ width: 340, height: 200 });
  } catch {
    return;
  }
  const { document: other } = mini,
    one = glance();
  Object.assign(other.documentElement.dataset, document.documentElement.dataset, { view: "mini" });
  other.documentElement.lang = lang;
  other.title = "wattscope";
  other.head.append(
    Object.assign(other.createElement("link"), {
      rel: "stylesheet",
      href: document.querySelector('link[rel="stylesheet"]').href,
    }),
  );
  other.body.append(document.querySelector("body > svg[hidden]").cloneNode(true)); // the drawings of the parts
  putGlance(other.body, one);
  mini.addEventListener("pagehide", () => {
    dropGlance(one);
    mini = null;
  });
}
for (const button of document.querySelectorAll('[data-do="mini"]')) {
  button.hidden = !canMini && !!button.closest(".edge"); // there it would only be in the way
  button.disabled = !canMini;
  button.addEventListener("click", openMini);
}
for (const button of document.querySelectorAll('[data-do="screen"]')) button.addEventListener("click", openScreen);
if (!canMini)
  setText(
    $("mini-note"),
    L(
      "Este navegador no tiene ventanas que queden arriba del resto. En Chrome o Edge sí se puede.",
      "This browser has no windows that stay over the rest. Chrome and Edge do.",
    ),
  );

/* For a stream: what to show and its address. */
let streamed = null,
  streamKeys = Object.keys(SHOWN);
function renderScreens() {
  if (remote) return;
  const { able, own } = meta.window;
  setText(
    $("window-note"),
    !able
      ? L(
          "A este Windows le falta WebView2, que suele venir puesto. Sin él, o sin Chrome o Edge, se abre siempre en una pestaña.",
          "This Windows does not have WebView2, which usually comes with it. Without it, or Chrome or Edge, it always opens in a tab.",
        )
      : own
        ? L(
            "Se abre sin pestañas ni barra de direcciones. Si ya está abierta, el ícono de al lado del reloj la trae adelante.",
            "It opens without tabs or an address bar. If it is already open, the icon next to the clock brings it to the front.",
          )
        : "",
  );
  document.querySelector('[name="window"][value="own"]').disabled = !able;
  if (!streamed) {
    $("stream-parts").append(
      ...Object.entries(SHOWN).map(([key, name]) => {
        const box = el("input", { type: "checkbox", checked: true });
        box.addEventListener("change", () => {
          streamKeys = Object.keys(SHOWN).filter((other) => (other === key ? box.checked : streamKeys.includes(other)));
          renderStream();
        });
        return el("label", { className: "check" }, box, name);
      }),
    );
    renderStream();
  }
}
function renderStream() {
  dropGlance(streamed);
  streamed = putGlance($("stream"), glance(streamKeys));
  setText(
    $("stream-link"),
    `${location.origin}/#obs${streamKeys.length < Object.keys(SHOWN).length ? `:${streamKeys.join(",")}` : ""}`,
  );
  setText($("now-link"), `${location.origin}/now.json`);
}
for (const button of document.querySelectorAll("[data-copy]"))
  button.addEventListener("click", async () => {
    const text = button.textContent,
      done = await navigator.clipboard.writeText($(button.dataset.copy).textContent).then(
        () => true,
        () => false,
      );
    button.textContent = done ? L("Copiado", "Copied") : L("No se pudo", "It failed");
    setTimeout(() => {
      button.textContent = text;
    }, 2000);
  });
