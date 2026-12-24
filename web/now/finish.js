/* ---------- when it is done ---------- */
// The collector watches the consumption, so the page can be closed meanwhile. Here it is only asked for and shown.
let finish = null; // `{ since, sleep, done }`, with moments in Unix time
/** This device can put the PC to sleep: a phone, only if it was allowed on the PC. */
const canSleep = () => !remote || meta?.config.phone_sleep === "on";
function takeFinish(fresh) {
  finish = fresh;
  renderFinish(samples.at(-1));
}
function renderFinish(s) {
  if (!meta) return;
  const armed = !!finish?.since,
    done = finish?.done,
    soon = done && finish.sleep && Date.now() / 1000 - done[0] < 60,
    button = $("finish-go");
  $("finish").dataset.state = armed ? "armed" : done ? "done" : "";
  setText(
    $("finish-say"),
    armed
      ? `${L(`Esperando desde ${momentSince(finish.since * 1000).replace(/^a /, "")}.`, `Waiting since ${momentSince(finish.since * 1000).replace(/^at /, "")}.`)} ${s ? L(`Ahora usa ${wattsNow(s)}. `, `Right now it uses ${wattsNow(s)}. `) : ""}${finish.sleep ? L("Cuando termine se suspende, si nadie la toca.", "When it is done it goes to sleep, if nobody touches it.") : L("Podés cerrar esta página.", "You can close this page.")}`
      : done
        ? `${L(`Terminó ${momentSince(done[0] * 1000)}: bajó de ${wholeW(done[1])} a ${wholeW(done[2])} después de ${duration(done[3] * 1000)} y ${fmtWh(done[4])}.`, `It was done ${momentSince(done[0] * 1000)}: it went down from ${wholeW(done[1])} to ${wholeW(done[2])} after ${duration(done[3] * 1000)} and ${fmtWh(done[4])}.`)}${soon ? L(" En un momento se suspende.", " It goes to sleep in a moment.") : ""}`
        : L(
            "Para un render, una compilación o un video que se está convirtiendo. Cuando el consumo baje y se quede abajo, te aviso acá y en Windows.",
            "For a render, a build or a video that is being converted. When the consumption drops and stays down, it tells you here and in Windows.",
          ),
  );
  setText(
    button,
    armed
      ? L("Cancelar", "Cancel")
      : soon
        ? L("No la suspendas", "Do not put it to sleep")
        : done
          ? L("Avisame otra vez", "Tell me again")
          : L("Avisame", "Tell me"),
  );
  $("finish-then").hidden = armed || !canSleep() || (remote && !canControl());
  $("sleep-now").hidden = !remote || !canSleep();
}
$("finish-go").addEventListener("click", async () => {
  const soon = finish?.done && finish.sleep && Date.now() / 1000 - finish.done[0] < 60,
    order = finish?.since || soon ? "off" : $("finish-sleep").checked && canSleep() ? "sleep" : "on";
  const res = await fetch("/finish", { method: "POST", body: order }).catch(() => null);
  if (!res?.ok)
    setText(
      $("finish-say"),
      res?.status === 403
        ? L(
            "La PC no deja pedirlo desde acá. Se permite en Tu PC, junto con las sesiones.",
            "The PC does not let it be asked for from here. It is allowed in Your PC, along with the sessions.",
          )
        : NO_ANSWER,
    );
});
$("sleep-now").addEventListener("click", async () => {
  if (
    !(await ask(
      L("¿Suspender la PC?", "Put the PC to sleep?"),
      L(
        "Lo que está abierto queda como está, pero lo que esté trabajando se detiene: un render, una descarga o una partida en línea. Para despertarla hay que tocarla.",
        "What is open stays as it is, but whatever is working stops: a render, a download or a match online. To wake it up, somebody has to touch it.",
      ),
      L("Suspender", "Put to sleep"),
    ))
  )
    return;
  const res = await fetch("/sleep", { method: "POST" }).catch(() => null);
  // If it went well, what comes next is the goodbye of the PC.
  if (res && !res.ok)
    setText(
      $("finish-say"),
      res.status === 403
        ? L("La PC ya no deja suspenderla desde acá.", "The PC no longer lets itself be put to sleep from here.")
        : await res.text(),
    );
});
