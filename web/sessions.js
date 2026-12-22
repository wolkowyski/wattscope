/* ---------- sessions ---------- */
// The collector keeps them, so one goes on with the page closed and a phone sees the same ones.
let sessions = { since: 0, parts: {}, running: null, edition: 0 }, saved = [], savedAt = null, wholeLog = false;
const starters = document.querySelectorAll("[data-session]"); // the button is on two pages
function duration(ms) {
  const min = Math.floor(ms / 60000);
  if (min < 1) return `${Math.floor(ms / 1000)} s`;
  return min < 60 ? `${min} min` : min < 6000 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${nf0.format(min / 60)} h`;
}
/** What it used, at the price of the day when it began. */
const usedBy = ({ start, energy }) => Ledger.sum([[start / 1000, ...energy]], rates);
const averageOf = (all, ms) => ms > 0 ? `${nf0.format(all.measured / (ms / 3.6e6))} W` : "—";
async function askSession(...lines) {
  const res = await fetch("/session", { method: "POST", body: lines.join("\n") }).catch(() => null);
  if (!res?.ok) setText($("session-text"), NO_ANSWER);
  return res?.ok;
}
for (const button of starters) button.addEventListener("click", () => {
  for (const each of starters) each.disabled = true; // the answer comes with the next reading
  askSession(sessions.running ? "finish" : "start");
});
function takeSessions(fresh) {
  sessions = fresh;
  if (savedAt !== fresh.edition) loadSessions(fresh.edition);
}
async function loadSessions(edition) {
  try {
    const res = await fetch("/sessions");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    saved = (await res.json()).toReversed(); // the latest one first
    savedAt = edition;
    render();
  } catch { /* it is asked for again with the next news */ }
}
/** The running one until now: how long and how much. */
function runningNow(s) {
  const { start, before } = sessions.running, ms = Math.max(s.t - start, 0);
  return { ms, all: usedBy({ start, energy: s.used.map((wh, i) => Math.max(wh - before[i], 0)) }) };
}
function renderStarters(s) {
  for (const button of starters) {
    button.disabled = !s.measured && !sessions.running;
    setText(button, sessions.running ? L("Terminar", "Finish") : L("Empezar", "Start"));
  }
}
/** On the first page, in two lines. */
function renderBrief(s) {
  renderStarters(s);
  if (sessions.running) {
    const { ms, all } = runningNow(s);
    setText($("brief-main"), duration(ms));
    setText($("brief-second"), [`${averageOf(all, ms)} ${L("de promedio", "on average")}`, fmtWh(all.measured), rates.price && fmtCost(all.cost.measured)].filter(Boolean).join(", "));
  } else {
    setText($("brief-main"), L("Ninguna", "None"));
    setText($("brief-second"), L("Mide aparte una partida, un render o una descarga.", "Measures a game, a render or a download on its own."));
  }
}
function renderSession(s) {
  const { running } = sessions;
  renderStarters(s);
  $("session-card").dataset.state = running ? "running" : "done";
  setText($("session-text"), running ? L(`Empezó ${momentSince(running.start)}. Sigue aunque cierres la página.`, `It started ${momentSince(running.start)}. It goes on even if you close the page.`)
    : L("Para saber cuánto gasta una partida, un render o una noche de descargas.", "To know how much a game, a render or a night of downloads uses."));
  const marks = $("marks");
  marks.hidden = !running;
  if (!running) return;
  const { ms, all } = runningNow(s);
  const facts = [[L("Duración", "Duration"), duration(ms)], [L("Energía medida", "Measured energy"), fmtWh(all.measured)], [L("Promedio", "Average"), averageOf(all, ms)], [L("Costo", "Cost"), rates.price ? fmtCost(all.cost.measured) : "—"]];
  if (!marks.children.length) marks.append(...facts.map(() => el("div", {}, el("dt"), el("dd"))));
  facts.forEach(([name, value], i) => { setText(marks.children[i].firstChild, name); setText(marks.children[i].lastChild, value); });
}

/* The finished ones: each can have a name, and the rows are only built again when something changed. */
const LOG_ROWS = 5;
let logDrawn = "";
function logRow(one) {
  const all = usedBy(one), ms = one.end - one.start, [outlet, outletCost] = amountOf(all);
  const name = el("input", { type: "text", value: one.name, maxLength: 60, placeholder: L("Sin nombre", "No name"), readOnly: remote, ariaLabel: L("Nombre de la sesión", "Name of the session") });
  name.addEventListener("change", () => askSession("name", one.start, name.value));
  name.addEventListener("keydown", (e) => { if (e.key === "Enter") name.blur(); });
  const drop = el("button", { type: "button", className: "only-pc" }, L("Borrar", "Delete"));
  drop.addEventListener("click", () => {
    if (drop.dataset.sure) return askSession("delete", one.start);
    drop.dataset.sure = "yes";
    setText(drop, L("¿Seguro?", "Sure?"));
    setTimeout(() => { delete drop.dataset.sure; setText(drop, L("Borrar", "Delete")); }, 4000);
  });
  const when = new Date(one.start).toLocaleDateString(LOCALE, { weekday: "short", day: "numeric", month: "numeric" });
  const fact = (title, value, small = "") => el("div", {}, el("dt", {}, title), el("dd", {}, value, ...(small ? [el("small", {}, small)] : [])));
  return el("li", {}, el("div", { className: "log-name" }, name, el("span", {}, `${when}, ${clock(one.start)} ${L("a", "to")} ${clock(one.end)}`)), el("dl", {},
    fact(L("Duración", "Duration"), duration(ms)), fact(L("Promedio", "Average"), averageOf(all, ms)), fact(L("Medido", "Measured"), fmtWh(all.measured), rates.price ? fmtCost(all.cost.measured) : ""),
    ...(all.estimated && !all.exact ? [fact(L("En el enchufe", "At the outlet"), outlet, outletCost)] : [])), drop);
}
function renderLog() {
  const drawn = JSON.stringify([saved.map((one) => [one.start, one.name]), rates, currencyInput.value, wholeLog]);
  if (drawn === logDrawn || !money || $("log").contains(document.activeElement)) return;
  logDrawn = drawn;
  $("log-box").hidden = !saved.length;
  $("log").replaceChildren(...saved.slice(0, wholeLog ? undefined : LOG_ROWS).map(logRow));
  $("log-all").hidden = saved.length <= LOG_ROWS || wholeLog;
  setText($("log-all"), L(`Ver las ${saved.length}`, `See all ${saved.length}`));
}
$("log-all").addEventListener("click", () => { wholeLog = true; renderLog(); });
$("log").addEventListener("focusout", () => setTimeout(renderLog));

/* ---------- records ---------- */
/** The highest watts and temperature of a part, each as `[text, when]`. */
function recordOf(key, { parts } = sessions) {
  const [watts, wattsAt, degrees, degreesAt] = parts[key] ?? [];
  return [watts == null ? ["", 0] : [fmtW(watts), wattsAt], degrees == null ? ["", 0] : [celsius(degrees), degreesAt]];
}
const isToday = (ms) => ms / 1000 >= dayStart(0);
const moment = (ms) => isToday(ms) ? clock(ms) : `${new Date(ms).toLocaleDateString(LOCALE, { day: "numeric", month: "numeric" })} ${clock(ms)}`;
/** "a las 21:04", or with its date if it was not today. */
const momentSince = (ms) => isToday(ms) ? L(`a las ${clock(ms)}`, `at ${clock(ms)}`) : L(`el ${moment(ms)}`, `on ${moment(ms)}`);
function renderRecords(s) {
  const { running } = sessions, from = running ?? sessions;
  const named = [["total", L("Toda la PC, lo medido", "The whole PC, as measured"), "--ink", "outlet"], ...parts(s).map((p) => [p.key, PART_NAMES[p.key] ?? p.name, p.color, p.sign])];
  const rows = named.filter(([key]) => from.parts[key]).map(([key, name, color, sign]) => {
    const [watts, degrees] = recordOf(key, from).map(([text, at]) => text ? [text, moment(at)] : ["—"]);
    return [name, { color, sign }, watts, degrees];
  });
  $("records").hidden = !rows.length;
  if (!rows.length) return;
  setText($("records-title"), running ? L("Lo más alto de esta sesión", "The highest of this session")
    : L(`Lo más alto desde que se abrió wattscope, ${momentSince(sessions.since)}`, `The highest since wattscope was opened, ${momentSince(sessions.since)}`));
  fillTable($("records-body"), rows);
}
