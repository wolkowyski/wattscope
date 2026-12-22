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

/* ---------- energy, tariff & texts ---------- */
let hourly = [];      // [unix hour, Wh] from the collector
let hourlyAt = null;  // total_wh when they were fetched; what came later is added live
async function loadHistory() {
  try {
    const res = await fetch("/history");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    hourly = await res.json();
    hourlyAt = null;
    $("bars-note").hidden = true;
  } catch {
    setText($("bars-note"), L("No se pudo leer el historial. Se vuelve a intentar en unos minutos.", "The history could not be read. It will be tried again in a few minutes."));
    $("bars-note").hidden = false;
  }
}
setInterval(loadHistory, 5 * 60 * 1000);

const unix = (date) => date.getTime() / 1000;
const dayStart = (daysAgo) => {
  const d = new Date();
  return unix(new Date(d.getFullYear(), d.getMonth(), d.getDate() - daysAgo));
};
const whBetween = (from, to = Infinity) =>
  hourly.reduce((sum, [t, wh]) => t >= from && t < to ? sum + wh : sum, 0);

/* The rate is saved with the other settings, so that a phone knows it too. */
const tariffInput = $("tariff"), currencyInput = $("currency");
const currencyNames = new Intl.DisplayNames(LOCALE, { type: "currency" });
currencyInput.append(...Intl.supportedValuesOf("currency").map((code) => [code, currencyNames.of(code)]).filter(([code, name]) => name !== code)
  .map(([code, name]) => el("option", { value: code }, `${name[0].toUpperCase()}${name.slice(1)} (${code})`)).sort((a, b) => a.text.localeCompare(b.text, LOCALE)));
let money = null, wholeMoney = null, rateTimer = 0, rateError = "";
const tariff = () => parseFloat(tariffInput.value) || 0;
/** An estimate goes without cents, unless they are all there is. */
const costOf = (wh, rough = false) => { const cost = (wh / 1000) * tariff(); return (rough && cost >= 10 ? wholeMoney : money).format(cost); };
function useCurrency() {
  [money, wholeMoney] = [2, 0].map((digits) => new Intl.NumberFormat(LOCALE, { style: "currency", currency: currencyInput.value, maximumFractionDigits: digits }));
}
function renderRate() {
  if (rateTimer) return; // still being typed
  const old = localStorage.getItem("wattscope.tariff"); // up to version 0.4 only this browser knew it
  if (!remote && old > 0 && !meta.config.tariff) {
    saveConfig({ ...meta.config, tariff: old }).then(() => localStorage.removeItem("wattscope.tariff")).catch(() => {});
  }
  tariffInput.value = meta.config.tariff || old || "";
  currencyInput.value = meta.config.currency || L("ARS", "USD");
  useCurrency();
}
for (const input of [tariffInput, currencyInput]) input.addEventListener("input", () => {
  useCurrency();
  render();
  clearTimeout(rateTimer);
  rateTimer = setTimeout(async () => {
    rateError = await saveConfig({ ...meta.config, tariff: tariff() || "", currency: currencyInput.value }).then(() => "", reasonOf);
    rateTimer = 0;
    render();
  }, 600);
});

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

function renderMeter(s) {
  if (!s) return;
  setRegister(s.total_wh / 1000);
  hourlyAt ??= s.total_wh;
  const live = s.total_wh - hourlyAt;
  const now = new Date();
  const today = whBetween(dayStart(0)) + live;
  const month = whBetween(unix(new Date(now.getFullYear(), now.getMonth(), 1))) + live;
  const pace = (s.outlet ?? [s.measured, s.measured]).map((w) => w * 24);
  const cost = (...wh) => tariff() > 0 ? [...new Set(wh.map((x) => costOf(x, wh.length > 1)))].join(L(" a ", " to ")) : "—";
  fillTable($("bill"), [
    [L("Hoy", "Today"), null, fmtWh(today), cost(today)],
    [L("Este mes", "This month"), null, fmtWh(month), cost(month)],
    [L("24 horas a este ritmo", "24 hours at this pace"), null, !s.measured ? "—"
      : s.outlet ? `≈ ${nf1.format(pace[0] / 1000)} ${L("a", "to")} ${nf1.format(pace[1] / 1000)} kWh` : fmtWh(pace[0]), s.measured ? cost(...pace) : "—"],
  ]);
  setText($("bill-note"), [
    !s.measured ? L("Ahora no hay ningún dato en watts para sumar.", "Right now there is no figure in watts to add up.")
      : s.plug == null && L("Hoy y este mes suman solo lo que miden los sensores: es lo mínimo que gastó la PC.", "Today and this month only add up what the sensors measure: it is the least that the PC used."),
    !tariff() && (remote ? L("Cargá en la PC lo que te cuesta un kWh para ver también el costo.", "Fill in on the PC what one kWh costs you to see the cost too.") : L("Cargá lo que te cuesta un kWh para ver también el costo.", "Fill in what one kWh costs you to see the cost too.")),
    rateError,
  ].filter(Boolean).join(" "));
  const perRev = s.measured > 0 ? 3600 / ((s.measured / 1000) * REV_PER_KWH) : Infinity;
  setText($("disc"), !isFinite(perRev) ? L("Sin lecturas, el disco se queda quieto.", "Without readings, the disc stands still.")
    : perRev < 120 ? L(`El disco da una vuelta cada ${nf0.format(perRev)} segundos, como en un medidor de luz de ${REV_PER_KWH} vueltas por kWh.`, `The disc takes ${nf0.format(perRev)} seconds per turn, like in a household meter of ${REV_PER_KWH} turns per kWh.`)
    : L(`El disco da una vuelta cada ${nf1.format(perRev / 60)} minutos, como en un medidor de luz de ${REV_PER_KWH} vueltas por kWh.`, `The disc takes ${nf1.format(perRev / 60)} minutes per turn, like in a household meter of ${REV_PER_KWH} turns per kWh.`));
  renderSession(s);
  renderRecords(s);
  renderBars(live);
}

/* ---------- one-off session ---------- */
// The collector keeps it, so it goes on with the page closed and a phone sees the same one.
let session = { peaks: { since: 0, parts: {} }, start: null, end: null, last: null };
const running = () => session.start && !session.end;
function duration(ms) {
  const min = Math.floor(ms / 60000);
  if (min < 1) return `${Math.floor(ms / 1000)} s`;
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
}
$("session").addEventListener("click", async () => {
  $("session").disabled = true; // the answer comes with the next reading
  const res = await fetch("/session", { method: "POST", body: running() ? "finish" : "start" }).catch(() => null);
  if (!res?.ok) setText($("session-text"), NO_ANSWER);
});
function renderSession(s) {
  $("session").disabled = !s.measured && !running();
  if (!session.start) return;
  const [from, before] = session.start, [to, after] = session.end ?? [s.t, s.total_wh];
  const ms = Math.max(to - from, 0), wh = Math.max(after - before, 0);
  $("session-card").dataset.state = running() ? "running" : "done";
  setText($("session-text"), running() ? L(`Empezó ${momentSince(from)}. Sigue aunque cierres la página.`, `It started ${momentSince(from)}. It goes on even if you close the page.`)
    : L(`La última empezó ${momentSince(from)}.`, `The last one started ${momentSince(from)}.`));
  setText($("session"), running() ? L("Terminar", "Finish") : L("Empezar otra", "Start another"));
  const facts = [[L("Duración", "Duration"), duration(ms)], [L("Energía", "Energy"), fmtWh(wh)],
    [L("Promedio", "Average"), ms > 0 ? `${nf0.format(wh / (ms / 3.6e6))} W` : "—"], [L("Costo", "Cost"), tariff() > 0 ? costOf(wh) : "—"]];
  const marks = $("marks");
  marks.hidden = false;
  if (!marks.children.length) marks.append(...facts.map(() => el("div", {}, el("dt"), el("dd"))));
  facts.forEach(([name, value], i) => { setText(marks.children[i].firstChild, name); setText(marks.children[i].lastChild, value); });
}

/* ---------- records ---------- */
/** The highest watts and temperature of a part, each as `[text, when]`. */
function recordOf(key, { parts } = session.peaks) {
  const [watts, wattsAt, degrees, degreesAt] = parts[key] ?? [];
  return [watts == null ? ["", 0] : [fmtW(watts), wattsAt], degrees == null ? ["", 0] : [celsius(degrees), degreesAt]];
}
const isToday = (ms) => ms / 1000 >= dayStart(0);
const moment = (ms) => isToday(ms) ? clock(ms) : `${new Date(ms).toLocaleDateString(LOCALE, { day: "numeric", month: "numeric" })} ${clock(ms)}`;
/** "a las 21:04", or with its date if it was not today. */
const momentSince = (ms) => isToday(ms) ? L(`a las ${clock(ms)}`, `at ${clock(ms)}`) : L(`el ${moment(ms)}`, `on ${moment(ms)}`);
function renderRecords(s) {
  const { peaks, last, start } = session, from = last ?? peaks;
  const named = [["total", L("Toda la PC, lo medido", "The whole PC, as measured"), "--ink", "outlet"], ...parts(s).map((p) => [p.key, PART_NAMES[p.key] ?? p.name, p.color, p.sign])];
  const rows = named.filter(([key]) => from.parts[key]).map(([key, name, color, sign]) => {
    const [watts, degrees] = recordOf(key, from).map(([text, at]) => text ? [text, moment(at)] : ["—"]);
    return [name, { color, sign }, watts, degrees];
  });
  $("records").hidden = !rows.length;
  if (!rows.length) return;
  setText($("records-title"), last ? L("Lo más alto de la última sesión", "The highest of the last session")
    : running() && peaks.since === start[0] ? L("Lo más alto de esta sesión", "The highest of this session")
    : L(`Lo más alto desde que se abrió wattscope, ${momentSince(peaks.since)}`, `The highest since wattscope was opened, ${momentSince(peaks.since)}`));
  fillTable($("records-body"), rows);
}

/* ---------- bars by hour or day ---------- */
let bars = { span: null, nodes: [] };
$("span").addEventListener("change", render);
function renderBars(live) {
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
  const thisHour = Math.floor(Date.now() / 3.6e6) * 3600;
  const items = bars.nodes.map((_, i) => {
    const ago = count - 1 - i;
    const from = span === "hours" ? thisHour - ago * 3600 : dayStart(ago);
    const to = span === "hours" ? from + 3600 : dayStart(ago - 1);
    const at = new Date(from * 1000);
    return {
      wh: whBetween(from, to) + (ago ? 0 : live),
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
