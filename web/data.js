/* ---------- your data ---------- */
const sessionCount = () => saved.length === 1 ? L("una sesión", "one session") : L(`${saved.length} sesiones`, `${saved.length} sessions`);
const firstDay = () => dateText(hours[0]?.[0] ?? Date.now() / 1000, {});
/** Asks before something that cannot be undone. `more` is an element that goes under the text. */
function ask(title, text, yes) {
  const box = $("ask");
  setText($("ask-title"), title);
  setText($("ask-text"), text);
  setText($("ask-yes"), yes);
  box.returnValue = "";
  box.showModal();
  return new Promise((resolve) => box.addEventListener("close", () => resolve(box.returnValue === "yes"), { once: true }));
}
function saveFile(name, blob) {
  const link = el("a", { href: URL.createObjectURL(blob), download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}
const download = (name, text) => saveFile(name, new Blob([text], { type: "text/csv;charset=utf-8" }));
/** Puts an image, or the promise of one, where it can be pasted. */
const copyImage = (image) => navigator.clipboard?.write([new ClipboardItem({ "image/png": image })]).then(() => true, () => false) ?? false;
/** As the spreadsheets of each language expect them: with the comma for decimals in Spanish, the columns go apart with a semicolon. */
function sheetOf(rows) {
  const [apart, point] = L([";", ","], [",", "."]), names = L(["Fecha", "Hora", "Medido (Wh)", "Enchufe mínimo (Wh)", "Enchufe máximo (Wh)", "CPU (Wh)", "GPU (Wh)", "RAM (Wh)", "Resto y fuente (Wh)", "Sin separar (Wh)", "Prendida (min)", "Sin usar (min)", "Costo de lo medido", "Marca"],
    ["Date", "Time", "Measured (Wh)", "Outlet least (Wh)", "Outlet most (Wh)", "CPU (Wh)", "GPU (Wh)", "RAM (Wh)", "Rest and supply (Wh)", "Not told apart (Wh)", "On (min)", "Not in use (min)", "Cost of what was measured", "Flag"]);
  const number = (value, digits) => value == null ? "" : value.toFixed(digits).replace(".", point);
  // Each flag goes in its hour, or in the next one that there is if the PC was off.
  const cell = (text) => text && `"${text.replaceAll('"', '""')}"`, noted = new Map();
  for (const [t, text] of flags) if (t >= rows[0]?.[0]) { const at = rows.find(([hour]) => hour + 3600 > t)?.[0]; noted.set(at, [...(noted.get(at) ?? []), text]); }
  const lines = rows.map((row) => {
    const all = Ledger.sum([row], rates), at = new Date(row[0] * 1000);
    return [Ledger.dayOf(at), clock(at.getTime()), number(all.measured, 2), all.estimated ? number(all.least, 2) : "", all.estimated ? number(all.most, 2) : "", ...all.parts.map((wh) => number(wh, 2)), number(all.on / 60, 0), number(all.alone / 60, 0), rates.price ? number(all.cost.measured, 4) : "", cell((noted.get(row[0]) ?? []).join(". "))].join(apart);
  });
  return `\uFEFF${[names.join(apart), ...lines].join("\r\n")}\r\n`; // the mark tells Excel that it is UTF-8
}
$("export").addEventListener("click", () => {
  const marks = Ledger.marks(kind, sight ?? new Date());
  download(`wattscope ${Ledger.dayOf(new Date(marks[0] * 1000)).slice(0, { year: 4, month: 7 }[kind])}.csv`, sheetOf(Ledger.within(hours, marks[0], marks.at(-1))));
});
$("export-all").addEventListener("click", () => download(`wattscope ${today()}.csv`, sheetOf(hours)));
$("backup").addEventListener("click", (e) => { e.currentTarget.download = L(`wattscope, respaldo ${today()}.txt`, `wattscope, backup ${today()}.txt`); });

function sayData(state, text) {
  $("data-status").dataset.state = state;
  setText($("data-status"), text);
}
async function sendData(path, body, done) {
  sayData("wait", L("Un momento", "One moment"));
  const res = await fetch(path, { method: "POST", body }).catch(() => null);
  sayData(res?.ok ? "ok" : "error", res?.ok ? done : res ? await res.text() : NO_ANSWER);
}
$("restore").addEventListener("click", () => $("restore-file").click());
$("restore-file").addEventListener("change", async (e) => {
  const [file] = e.target.files, text = await file?.text();
  e.target.value = ""; // so that the same file can be chosen again
  if (!text) return;
  if (await ask(L("¿Restaurar este respaldo?", "Restore this backup?"), L(`El historial, las sesiones y la configuración de ahora se reemplazan por los de «${file.name}».`, `The history, the sessions and the settings of now are replaced by the ones of “${file.name}”.`), L("Restaurar", "Restore"))) {
    sendData("/restore", text, L("Listo: ya se ve lo del respaldo.", "Done: what you see is the backup."));
  }
});
$("forget").addEventListener("click", async () => {
  const text = L(`Se borran el historial desde el ${firstDay()}, sus marcas y ${sessionCount()}. No se puede deshacer: si dudás, guardá antes un respaldo.`, `The history since ${firstDay()}, its flags and ${sessionCount()} will be deleted. It cannot be undone: if in doubt, save a backup first.`);
  if (await ask(L("¿Borrar todo lo medido?", "Delete everything measured?"), text, L("Borrar", "Delete"))) sendData("/forget", "", L("Listo: el historial empieza de nuevo.", "Done: the history starts again."));
});
function renderData() {
  setText($("data-say"), !hours.length ? L("Todavía no hay nada guardado.", "Nothing is saved yet.")
    : L(`Hay historial desde el ${firstDay()} y ${sessionCount()}. Todo está en tu PC, en %LOCALAPPDATA%\\wattscope, y wattscope no lo manda a ningún lado.`, `There is history since ${firstDay()}, and ${sessionCount()}. All of it is on your PC, in %LOCALAPPDATA%\\wattscope, and wattscope does not send it anywhere.`));
}

/* ---------- the plate of the PC ---------- */
const plateTitle = () => [plainCpu(meta.cpu), ...meta.gpus.map(shortName)].filter(Boolean).join(L(" y ", " and ")) || L("Tu PC", "Your PC");
function renderPlate(s) {
  setText($("plate-title"), plateTitle());
  $("card-open").disabled = !s || hoursState === "loading"; // it needs the last 30 days
  const total = sessions.parts.total, psu = psuTitle();
  const rows = [...parts(s).filter((p) => p.model).map((p) => [p.name, p.model]), meta.desktop && [PART_NAMES.psu, psu ?? L("Sin elegir", "Not chosen")], meta.desktop && meta.config.case_name && [L("Gabinete", "Case"), [meta.config.case_name, caseSize() && sizeText(caseSize())].filter(Boolean).join(", ")], total?.[0] && [L("Lo más alto", "The highest"), L(`${fmtW(total[0])} medidos, ${momentSince(total[1])}`, `${fmtW(total[0])} measured, ${momentSince(total[1])}`)]].filter(Boolean);
  const list = $("plate-parts"), text = JSON.stringify(rows);
  if (list.dataset.drawn === text) return;
  list.dataset.drawn = text;
  list.replaceChildren(...rows.map(([name, value]) => el("div", {}, el("dt", {}, name), el("dd", {}, value))));
}
