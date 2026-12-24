/* ---------- warnings ---------- */
/** The latest ones, until somebody says that they were read. Each device remembers its own. */
let told = [];
function takeAlerts(fresh) {
  told = fresh;
  renderTold();
}
function renderTold() {
  const read = Number(localStorage.getItem("wattscope.told")) || 0,
    since = Date.now() / 1000 - Ledger.DAY;
  const news = told.filter(([at]) => at > Math.max(read, since)).toReversed();
  $("told").hidden = !news.length;
  $("told-list").replaceChildren(
    ...news.map(([at, title, text]) =>
      el("li", {}, el("b", {}, L(...title)), ` ${L(...text)} `, el("small", {}, upper(momentSince(at * 1000)))),
    ),
  );
}
$("told-close").addEventListener("click", () => {
  localStorage.setItem("wattscope.told", told.at(-1)[0]);
  renderTold();
});

/* ---------- settings that save themselves ---------- */
const options = [...document.querySelectorAll("[data-set]")];
$("warn-alone").append(
  ...[
    ["", L("No avisar", "Do not warn")],
    [30, "30 min"],
    [60, "1 h"],
    [120, "2 h"],
    [240, "4 h"],
  ].map(([value, text]) => el("option", { value }, text)),
);
/** What happened with a setting, under it. That it was saved goes away by itself. */
function sayOption(set, state, text) {
  const status = set.querySelector(".set-status");
  status.dataset.state = state;
  setText(status, text);
  if (state === "ok")
    setTimeout(() => {
      if (status.textContent === tied(text)) setText(status, "");
    }, 4000);
}
/** What a box that is not ticked, or that is, means: `data-on` and `data-off`, or "on" and nothing. */
const boxValues = ({ dataset: { on = "on", off = "" } }) => [off, on];
for (const field of options)
  field.addEventListener("change", async () => {
    const set = field.closest(".set"),
      value = field.type === "checkbox" ? boxValues(field)[Number(field.checked)] : field.value.trim();
    if (!field.validity.valid) return sayOption(set, "error", field.validationMessage);
    sayOption(set, "wait", L("Guardando", "Saving"));
    const error = await saveConfig({ [field.dataset.set]: value }).then(() => "", reasonOf);
    sayOption(set, error ? "error" : "ok", error || L("Guardado", "Saved"));
    if (error) renderOptions();
  });
function renderOptions() {
  for (const field of options) {
    const value = meta.config[field.dataset.set] ?? "";
    if (field.type === "checkbox")
      field.checked = value !== boxValues(field)[0]; // the one of the week turns into a date
    else if (field.type === "radio") field.checked = field.value === (meta.window.own ? "own" : "tab");
    else if (field !== document.activeElement) field.value = value;
  }
  setText(
    $("budget-label"),
    L(`Lo que querés gastar (${currencyInput.value})`, `What you want to spend (${currencyInput.value})`),
  );
  $("budget-input").disabled = !rates.price;
  if (rates.price)
    setText(
      $("budget-note"),
      L(
        "Avisa al 80 % y al llegar. Cuenta lo del enchufe, medido o estimado por el medio.",
        "It warns at 80 % and when you reach it. It counts the outlet, measured or in the middle of its estimate.",
      ),
    );
  else
    setLinked(
      $("budget-note"),
      L("Para esto hace falta saber ", "This needs to know "),
      [L("lo que te cuesta un kWh", "what one kWh costs you"), "#price"],
      ".",
    );
}
/** The watts that are usual with nobody there, with the hours that the page has. Null without enough of them. */
function usualRest() {
  const month = Date.now() / 1000 - 30 * Ledger.DAY,
    watts = hours
      .filter(([t, , , , , , , , , , alone]) => t >= month && t < Date.now() / 1000 - Ledger.DAY / 2 && alone >= 600)
      .map((hour) => (hour[11] / hour[10]) * 3600)
      .sort((a, b) => a - b);
  return watts.length < 5 ? null : watts[watts.length >> 1];
}
function renderUsual() {
  const usual = usualRest();
  setText(
    $("resting-note"),
    usual == null
      ? L(
          "Se avisa a los 20 minutos sin usarla. Lo habitual se aprende solo: todavía faltan horas sin uso para compararlas.",
          "It warns after 20 minutes not in use. It learns by itself what is usual: it still needs more hours not in use to compare.",
        )
      : L(
          `Se avisa a los 20 minutos sin usarla. Lo habitual en esta PC son ${fmtW(usual)} medidos.`,
          `It warns after 20 minutes not in use. What is usual in this PC is ${fmtW(usual)} measured.`,
        ),
  );
}
$("notice-try").addEventListener("click", async () => {
  const res = await fetch("/notice", { method: "POST" }).catch(() => null);
  sayOption(
    $("notice-box"),
    res?.ok ? "ok" : "error",
    res?.ok
      ? L(
          "Mandado: aparece al lado del reloj. Si no lo ves, fijate que Windows no esté en «No molestar».",
          "Sent: it shows up next to the clock. If you do not see it, check that Windows is not on “Do not disturb”.",
        )
      : NO_ANSWER,
  );
});
$("programs-forget").addEventListener("click", async () => {
  if (
    !(await ask(
      L("¿Borrar lo guardado de los programas?", "Delete what is known of the programs?"),
      L(
        "Se borra qué programas usaste y cuánto gastó la PC con cada uno. El historial y las sesiones quedan.",
        "Which programs you used and what the PC used with each one are deleted. The history and the sessions stay.",
      ),
      L("Borrar", "Delete"),
    ))
  )
    return;
  const res = await fetch("/programs/forget", { method: "POST" }).catch(() => null);
  sayOption(
    $("watching"),
    res?.ok ? "ok" : "error",
    res?.ok
      ? L("Listo: no queda ningún programa guardado.", "Done: no program is saved.")
      : res
        ? await res.text()
        : NO_ANSWER,
  );
  programs.key = "";
  loadFronts();
});
