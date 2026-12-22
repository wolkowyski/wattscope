/* ---------- meter register ---------- */
const INT_DRUMS = 4, FRAC_DRUMS = 3;
const strips = [];
(function buildRegister() {
  const reg = $("register");
  for (let i = 0; i < INT_DRUMS + FRAC_DRUMS; i++) {
    if (i === INT_DRUMS) reg.append(el("span", { className: "comma" }, L(",", ".")));
    const strip = el("div", { className: "strip" }, ...Array.from({ length: 10 }, (_, n) => el("b", {}, String(n))));
    reg.append(el("div", { className: "drum" + (i >= INT_DRUMS ? " frac" : "") }, strip));
    strips.push(strip);
  }
})();
function setRegister(kwh) {
  if (!seen("meter")) kwh = 0; // the drums roll up when they come into sight
  const scaled = Math.floor(kwh * 10 ** FRAC_DRUMS) % 10 ** (INT_DRUMS + FRAC_DRUMS);
  const digits = String(scaled).padStart(INT_DRUMS + FRAC_DRUMS, "0");
  strips.forEach((s, i) => { s.style.transform = `translateY(${-10 * Number(digits[i])}%)`; });
  $("register").setAttribute("aria-label", `${nf3.format(kwh)} kWh ${L("en total", "in total")}`);
}

/* ---------- history ---------- */
// The hours come once, and each sample brings the one that is still being added up.
const hours = new Map(); // each one as Ledger wants it, by its start
async function loadHistory() {
  const latest = Math.max(0, ...hours.keys()); // after losing the connection, only what is missing
  try {
    const res = await fetch(`/history?${latest}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    for (const hour of await res.json()) hours.set(hour[0], hour);
    $("bars-note").hidden = true;
    render();
  } catch {
    setText($("bars-note"), L("No se pudo leer el historial. Se vuelve a intentar en un minuto.", "The history could not be read. It will be tried again in a minute."));
    $("bars-note").hidden = false;
    clearTimeout(historyTimer);
    historyTimer = setTimeout(loadHistory, 60_000);
  }
}
let historyTimer = 0;

const unix = (date) => date.getTime() / 1000;
const dayStart = (daysAgo) => {
  const d = new Date();
  return unix(new Date(d.getFullYear(), d.getMonth(), d.getDate() - daysAgo));
};
const used = (from, to) => Ledger.sum(hours.values(), rates, from, to);

/* ---------- prices ---------- */
/* They are saved with the other settings, so that a phone knows them too. */
const tariffInput = $("tariff"), currencyInput = $("currency"), sinceInput = $("tariff-since");
const currencyNames = new Intl.DisplayNames(LOCALE, { type: "currency" });
currencyInput.append(...Intl.supportedValuesOf("currency").map((code) => [code, currencyNames.of(code)]).filter(([code, name]) => name !== code)
  .map(([code, name]) => el("option", { value: code }, `${name[0].toUpperCase()}${name.slice(1)} (${code})`)).sort((a, b) => a.text.localeCompare(b.text, LOCALE)));
let money = null, wholeMoney = null, rateTimer = 0, rateError = "";
let rates = { price: 0, old: [] }, typing = null; // `typing`: the prices before the field was touched
const today = () => Ledger.dayOf(new Date());
/** An estimate goes without cents, unless they are all there is. */
const fmtCost = (cost, rough = false) => (rough && cost >= 10 ? wholeMoney : money).format(cost);
const fmtDay = (day) => new Date(Ledger.startOf(day) * 1000).toLocaleDateString(LOCALE, { day: "numeric", month: "numeric", year: "numeric" });
function useCurrency() {
  [money, wholeMoney] = [2, 0].map((digits) => new Intl.NumberFormat(LOCALE, { style: "currency", currency: currencyInput.value, maximumFractionDigits: digits }));
}
function renderRates() {
  const old = rates.old.toSorted(([a], [b]) => a < b ? -1 : 1), list = $("old-prices");
  $("tariff-since-field").hidden = !old.length || remote;
  if (old.length && document.activeElement !== sinceInput) sinceInput.value = old.at(-1)[0];
  sinceInput.min = old.at(-2)?.[0] ?? "";
  sinceInput.max = today();
  list.hidden = !old.length;
  list.replaceChildren(...old.toReversed().map(([day, price]) => {
    const last = new Date(Ledger.startOf(day) * 1000);
    last.setDate(last.getDate() - 1);
    const say = L(`Hasta el ${fmtDay(Ledger.dayOf(last))}`, `Until ${fmtDay(Ledger.dayOf(last))}`), drop = el("button", { type: "button", className: "only-pc", title: L("Esos días pasan a costar lo que dice el precio siguiente", "Those days will cost what the next price says") }, L("Quitar", "Remove"));
    drop.addEventListener("click", () => changeRates({ ...rates, old: rates.old.filter(([other]) => other !== day) }));
    return el("li", {}, el("span", {}, say), el("span", {}, money.format(price)), drop);
  }));
}
function takeRates() {
  if (rateTimer || typing) return; // still being typed
  const { tariff, old_tariffs: old, currency } = meta.config, former = localStorage.getItem("wattscope.tariff"); // up to version 0.4 only this browser knew it
  if (!remote && former > 0 && !tariff) {
    saveConfig({ ...meta.config, tariff: former }).then(() => localStorage.removeItem("wattscope.tariff")).catch(() => {});
  }
  rates = { price: Number(tariff || former) || 0, old: (old || "").split(";").filter(Boolean).map((each) => each.split("|")).map(([day, price]) => [day, Number(price)]) };
  tariffInput.value = rates.price || "";
  currencyInput.value = currency || L("ARS", "USD");
  useCurrency();
  renderRates();
}
/** Shows them right away and saves them a moment later. */
function changeRates(next) {
  rates = next;
  useCurrency();
  renderRates();
  render();
  clearTimeout(rateTimer);
  rateTimer = setTimeout(async () => {
    const values = { tariff: rates.price || "", old_tariffs: rates.old.map((each) => each.join("|")).join(";"), currency: currencyInput.value };
    rateError = await saveConfig({ ...meta.config, ...values }).then(() => "", reasonOf);
    rateTimer = 0;
    render();
  }, 600);
}
tariffInput.addEventListener("input", () => {
  typing ??= rates;
  const price = parseFloat(tariffInput.value) || 0, before = [...hours.keys()].some((t) => t < dayStart(0));
  // What was used until yesterday keeps its price; without anything from before, there is nothing to keep.
  changeRates(before ? Ledger.reprice(typing, price, today()) : { price, old: typing.old });
});
tariffInput.addEventListener("change", () => { typing = null; });
sinceInput.addEventListener("change", () => {
  const day = sinceInput.value, old = rates.old.toSorted(([a], [b]) => a < b ? -1 : 1), last = old.pop();
  if (!sinceInput.validity.valid || !day || day === old.at(-1)?.[0]) { sinceInput.value = last[0]; return; }
  changeRates({ ...rates, old: [...old, [day, last[1]]] });
});
currencyInput.addEventListener("input", () => changeRates(rates));

/** Rows of `[name, look, ...cells]`: `look` is its icon and colour, and a cell is a text or `[text, small text]`. */
function fillTable(body, rows) {
  while (body.children.length > rows.length) body.lastChild.remove();
  rows.forEach(([name, look, ...cells], i) => {
    const row = body.children[i] ?? body.appendChild(el("tr", {}, el("th", { scope: "row" }, el("span")), ...cells.map(() => el("td", {}, el("span"), el("small")))));
    if (look && row.dataset.sign !== look.sign) {
      row.dataset.sign = look.sign;
      row.firstChild.querySelector(".icon")?.remove();
      row.firstChild.prepend(icon(look.sign));
      row.firstChild.style.setProperty("--c", `var(${look.color})`);
    }
    setText(row.firstChild.lastChild, name);
    cells.forEach((cell, k) => {
      const [text, small = ""] = [cell].flat(), node = row.children[k + 1];
      setText(node.firstChild, text);
      setText(node.lastChild, small);
    });
  });
}

/** "2,8 a 3,4 kWh" */
const fmtWhRange = (ends) => ends[1] < 1000 ? fmtRange(ends, "Wh") : `${[...new Set(ends.map((wh) => nf2.format(wh / 1000)))].join(L(" a ", " to "))} kWh`;
const fmtCosts = (ends) => rates.price ? [...new Set(ends.map((cost) => fmtCost(cost, true)))].join(L(" a ", " to ")) : "";
/** What an amount measured and its outlet say, each as `[energy, cost]`. */
const measuredCell = ({ measured, cost }) => [fmtWh(measured), rates.price ? fmtCost(cost.measured) : ""];
function outletCell({ measured, least, most, cost, estimated }) {
  if (!estimated) return "—";
  if (most == null) return [L(`Más de ${fmtWh(least)}`, `Over ${fmtWh(least)}`), rates.price ? L(`más de ${fmtCost(cost.least)}`, `over ${fmtCost(cost.least)}`) : ""];
  if (most - least < 0.01) return measuredCell({ measured, cost });
  return [`≈ ${fmtWhRange([least, most])}`, rates.price ? `≈ ${fmtCosts([cost.least, cost.most])}` : ""];
}
function renderMeter(s) {
  if (!s) return;
  setRegister(s.used[0] / 1000);
  if (s.hour) hours.set(s.hour[0], s.hour);
  const now = new Date(), day = used(dayStart(0)), month = used(unix(new Date(now.getFullYear(), now.getMonth(), 1)));
  // A whole day like this instant, at the price of today.
  const [least, most] = s.plug != null ? [s.plug, s.plug] : s.outlet ?? [0, 0];
  const pace = Ledger.sum([[Date.now() / 1000, s.measured * 24, s.plug != null || s.outlet ? s.measured * 24 : 0, least * 24, most * 24, 0, 0, 0, 0]], rates);
  // With a smart plug the outlet is what is measured, and a laptop has no estimate of it.
  const both = [day, month, pace].some((all) => all.estimated && (all.most == null || all.most - all.measured > 1));
  $("bill-table").classList.toggle("single", !both);
  fillTable($("bill"), [
    [L("Hoy", "Today"), null, measuredCell(day), outletCell(day)],
    [L("Este mes", "This month"), null, measuredCell(month), outletCell(month)],
    [L("24 horas a este ritmo", "24 hours at this pace"), null, s.measured ? measuredCell(pace) : "—", s.measured ? outletCell(pace) : "—"],
  ]);
  setText($("bill-note"), [
    !s.measured ? L("Ahora no hay ningún dato en watts para sumar.", "Right now there is no figure in watts to add up.")
      : both ? L("Lo medido es lo que ven los sensores. En el enchufe se suman lo que no tiene sensor y lo que pierde la fuente: es lo que cobra la boleta.", "Measured is what the sensors see. The outlet adds the parts without a sensor and what the supply loses: it is what the bill charges.")
      : s.plug == null && L("Suma solo lo que miden los sensores: es lo mínimo que gastó la PC.", "It only adds up what the sensors measure: it is the least that the PC used."),
    both && month.most == null && L("El estimado se guarda desde la versión 0.7, así que de lo anterior solo se sabe el mínimo.", "The estimate is kept since version 0.7, so only the least is known of what came before."),
    !rates.price && (remote ? L("Cargá en la PC lo que te cuesta un kWh para ver también el costo.", "Fill in on the PC what one kWh costs you to see the cost too.") : L("Cargá lo que te cuesta un kWh para ver también el costo.", "Fill in what one kWh costs you to see the cost too.")),
    rateError,
  ].filter(Boolean).join(" "));
  const perRev = s.measured > 0 ? 3600 / ((s.measured / 1000) * REV_PER_KWH) : Infinity;
  setText($("disc"), !isFinite(perRev) ? L("Sin lecturas, el disco se queda quieto.", "Without readings, the disc stands still.")
    : perRev < 120 ? L(`El disco da una vuelta cada ${nf0.format(perRev)} segundos, como en un medidor de luz de ${REV_PER_KWH} vueltas por kWh.`, `The disc takes ${nf0.format(perRev)} seconds per turn, like in a household meter of ${REV_PER_KWH} turns per kWh.`)
    : L(`El disco da una vuelta cada ${nf1.format(perRev / 60)} minutos, como en un medidor de luz de ${REV_PER_KWH} vueltas por kWh.`, `The disc takes ${nf1.format(perRev / 60)} minutes per turn, like in a household meter of ${REV_PER_KWH} turns per kWh.`));
  renderSession(s);
  renderRecords(s);
  renderLog();
  renderBars();
}

/* ---------- sessions ---------- */
// The collector keeps them, so one goes on with the page closed and a phone sees the same ones.
let sessions = { since: 0, parts: {}, running: null, edition: 0 }, saved = [], savedAt = null, wholeLog = false;
function duration(ms) {
  const min = Math.floor(ms / 60000);
  if (min < 1) return `${Math.floor(ms / 1000)} s`;
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
}
/** What it used, at the price of the day when it began. */
const usedBy = ({ start, energy }) => Ledger.sum([[start / 1000, ...energy]], rates);
const averageOf = (all, ms) => ms > 0 ? `${nf0.format(all.measured / (ms / 3.6e6))} W` : "—";
async function askSession(...lines) {
  const res = await fetch("/session", { method: "POST", body: lines.join("\n") }).catch(() => null);
  if (!res?.ok) setText($("session-text"), NO_ANSWER);
  return res?.ok;
}
$("session").addEventListener("click", () => {
  $("session").disabled = true; // the answer comes with the next reading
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
    renderLog();
  } catch { /* it is asked for again with the next news */ }
}
function renderSession(s) {
  const { running } = sessions;
  $("session").disabled = !s.measured && !running;
  $("session-card").dataset.state = running ? "running" : "done";
  setText($("session"), running ? L("Terminar", "Finish") : L("Empezar", "Start"));
  setText($("session-text"), running ? L(`Empezó ${momentSince(running.start)}. Sigue aunque cierres la página.`, `It started ${momentSince(running.start)}. It goes on even if you close the page.`)
    : L("Para saber cuánto gasta una partida, un render o una noche de descargas.", "To know how much a game, a render or a night of downloads uses."));
  const marks = $("marks");
  marks.hidden = !running;
  if (!running) return;
  const ms = Math.max(s.t - running.start, 0), all = usedBy({ start: running.start, energy: s.used.map((wh, i) => Math.max(wh - running.before[i], 0)) });
  const facts = [[L("Duración", "Duration"), duration(ms)], [L("Energía medida", "Measured energy"), fmtWh(all.measured)], [L("Promedio", "Average"), averageOf(all, ms)], [L("Costo", "Cost"), rates.price ? fmtCost(all.cost.measured) : "—"]];
  if (!marks.children.length) marks.append(...facts.map(() => el("div", {}, el("dt"), el("dd"))));
  facts.forEach(([name, value], i) => { setText(marks.children[i].firstChild, name); setText(marks.children[i].lastChild, value); });
}

/* The finished ones: each can have a name, and the rows are only built again when something changed. */
const LOG_ROWS = 5;
let logDrawn = "";
function logRow(one) {
  const all = usedBy(one), ms = one.end - one.start, [energy, cost] = measuredCell(all), [outlet, outletCost] = [outletCell(all)].flat();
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
    fact(L("Duración", "Duration"), duration(ms)), fact(L("Promedio", "Average"), averageOf(all, ms)), fact(L("Medido", "Measured"), energy, cost),
    ...(outlet === "—" || outlet === energy ? [] : [fact(L("En el enchufe", "At the outlet"), outlet, outletCost)])), drop);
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

/* ---------- bars by hour or day ---------- */
let bars = { span: null, nodes: [] };
$("span").addEventListener("change", render);
function renderBars() {
  const span = $("span").querySelector(":checked").value;
  const count = span === "hours" ? 24 : 14;
  if (bars.span !== span) {
    bars = { span, nodes: Array.from({ length: count }, () => {
      const n = { value: el("span"), bar: el("i"), label: el("span") };
      n.item = el("li", {}, n.value, el("div", {}, n.bar), n.label);
      return n;
    }) };
    $("bars").replaceChildren(...bars.nodes.map((n) => n.item));
    $("bars").dataset.span = span;
    setText($("bars-title"), span === "hours" ? L("Wh por hora", "Wh per hour") : L("kWh por día", "kWh per day"));
  }
  const thisHour = unix(new Date(new Date().setMinutes(0, 0, 0)));
  const items = bars.nodes.map((_, i) => {
    const ago = count - 1 - i;
    const from = span === "hours" ? thisHour - ago * 3600 : dayStart(ago);
    const to = span === "hours" ? from + 3600 : dayStart(ago - 1);
    const at = new Date(from * 1000);
    return {
      wh: used(from, to).measured,
      label: !ago ? (span === "hours" ? L("ahora", "now") : L("hoy", "today"))
        : span === "hours" ? `${at.getHours()} h` : at.toLocaleDateString(LOCALE, { day: "numeric", month: "numeric" }),
    };
  });
  const max = Math.max(...items.map((d) => d.wh), 1), up = seen("bars");
  items.forEach(({ wh, label }, i) => {
    const n = bars.nodes[i];
    setText(n.value, !wh ? "–" : span === "hours" ? (wh < 1 ? "<1" : nf0.format(wh)) : wh < 10 ? `<${nf2.format(0.01)}` : nf2.format(wh / 1000));
    n.bar.style.transitionDelay = up && !n.up ? `${i * 18}ms` : ""; // the first time they rise one after the other
    n.up = up;
    n.bar.style.transform = `scaleY(${up ? (wh / max).toFixed(2) : 0})`;
    setText(n.label, label);
    n.item.title = `${label}: ${wh ? fmtWh(wh) : L("sin datos", "no data")}`;
  });
}
