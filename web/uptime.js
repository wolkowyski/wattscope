/* ---------- when it was on ---------- */
// Windows writes down when it starts, sleeps and stops, so this also knows the times when wattscope
// was not open, and the weeks before it was installed.
let uptime = null, uptimeAt = 0, awakeDrawn = "";
async function loadUptime() {
  if (Date.now() - uptimeAt < 300_000) return;
  uptimeAt = Date.now();
  try {
    const res = await fetch("/uptime");
    if (res.ok) uptime = await res.json();
  } catch { uptimeAt = 0; /* the status at the top already says that wattscope is closed */ }
  if (page === "history") { renderAwake(); renderChanges(); redrawDay(); }
}
const HOW = { on: L("Prendida", "On"), asleep: L("Suspendida", "Asleep"), off: L("Apagada", "Off"), cut: L("Corte de luz o cuelgue", "Power cut or freeze"), unknown: L("Sin datos", "No data") };
/** What the PC did between two moments, one stretch after the other: `[from, to, kind]`. */
function stretchesOf(from, to) {
  const now = Date.now() / 1000, end = Math.min(to, now), found = [];
  const add = (a, b, kind) => { if (b > a) found.push([a, b, kind]); };
  let at = from;
  if (uptime.since > at) { add(at, Math.min(uptime.since, end), "unknown"); at = Math.min(uptime.since, end); }
  for (const [a, b, kind] of uptime.gaps) {
    if (b <= at || a >= end) continue;
    add(at, a, "on");
    add(Math.max(a, at), Math.min(b, end), kind);
    at = Math.max(at, Math.min(b, end));
  }
  add(at, end, "on");
  return found;
}
function renderAwake() {
  loadUptime();
  const marks = sightMarks(), none = !uptime || kind === "year", days = kind === "day" ? [marks[0], marks.at(-1)] : marks;
  $("times").dataset.kind = none ? "" : kind;
  $("times-on").hidden = $("times-say").hidden = none;
  if (none) return;
  const now = `${uptimeAt}|${days}|${Math.floor(Date.now() / 60_000)}|${meta.config.lang}`;
  if (now === awakeDrawn) return;
  awakeDrawn = now;
  const single = days.length === 2, whole = days.slice(0, -1).filter((from) => from <= Date.now() / 1000).map((from, i) => ({ from, to: days[i + 1], list: stretchesOf(from, days[i + 1]) }));
  $("awake-rows").classList.toggle("single", single);
  $("awake-rows").replaceChildren(...whole.map(({ from, to, list }) => {
    const name = dateText(from, { weekday: "short", day: "numeric" }), long = upper(dateText(from, { weekday: "long", day: "numeric", month: "long" }));
    const bar = el("div", { className: "awake-bar" }, ...list.map(([a, b, how]) => {
      const one = el("i", { className: how === "off" ? "down" : how, title: `${HOW[how]}, ${L("de", "from")} ${clock(a * 1000)} ${L("a", "to")} ${clock(b * 1000)} (${duration((b - a) * 1000)})` });
      Object.assign(one.style, { left: `${(a - from) / (to - from) * 100}%`, width: `${(b - a) / (to - from) * 100}%` });
      return one;
    }));
    const on = list.filter(([, , how]) => how === "on").reduce((sum, [a, b]) => sum + b - a, 0), row = el("div", { className: "awake-row", role: "img", ariaLabel: `${long}: ${L(`prendida ${duration(on * 1000)}`, `on for ${duration(on * 1000)}`)}` }, ...(single ? [] : [el("span", {}, name)]), bar, ...(single ? [] : [el("span", {}, on >= 60 ? duration(on * 1000) : "—")]));
    return row;
  }), el("div", { className: "awake-hours", ariaHidden: "true" }, ...(single ? [] : [el("span")]), el("p", {}, ...[0, 6, 12, 18, 24].map((h) => { const mark = el("span", {}, `${h} h`); mark.style.left = `${h / 24 * 100}%`; return mark; })), ...(single ? [] : [el("span")])));
  const all = stretchesOf(days[0], days.at(-1)), of = (how) => all.filter(([, , each]) => each === how), long = (list) => list.reduce((sum, [a, b]) => sum + b - a, 0);
  // It started as many times as it came back from being off, also from the night before.
  const starts = all.filter(([, , how], i) => how === "on" && ["off", "cut"].includes(all[i - 1]?.[2])), cuts = of("cut"), on = long(of("on")), when = (t) => single ? clock(t * 1000) : `${dateText(t, { weekday: "long" })} ${clock(t * 1000)}`;
  const measured = used(days[0], days.at(-1)).on, missed = hours.length ? on - measured - Math.max(Math.min(hours[0][0], Date.now() / 1000) - days[0], 0) : 0;
  setText($("awake-say"), [
    L(`Prendida ${duration(on * 1000)}${starts.length ? `, y arrancó ${starts.length === 1 ? "una vez" : `${starts.length} veces`}` : ""}.`, `On for ${duration(on * 1000)}${starts.length ? `, and it started ${starts.length === 1 ? "once" : `${starts.length} times`}` : ""}.`),
    of("asleep").length && L(`Suspendida ${duration(long(of("asleep")) * 1000)}.`, `Asleep for ${duration(long(of("asleep")) * 1000)}.`),
    cuts.length && L(`${cuts.length === 1 ? "Se apagó de golpe una vez" : `Se apagó de golpe ${cuts.length} veces`}: ${cuts.slice(0, 4).map(([a]) => when(a)).join(", ")}${cuts.length > 4 ? ` y ${cuts.length - 4} más` : ""}.`, `It went off all of a sudden ${cuts.length === 1 ? "once" : `${cuts.length} times`}: ${cuts.slice(0, 4).map(([a]) => when(a)).join(", ")}${cuts.length > 4 ? ` and ${cuts.length - 4} more` : ""}.`),
    missed > 1800 && L(`wattscope no midió ${duration(missed * 1000)} de ese tiempo porque estaba cerrado: con «Iniciar con Windows», en el ícono de al lado del reloj, no se pierde nada.`, `wattscope did not measure ${duration(missed * 1000)} of that time because it was closed: with “Start with Windows”, on the icon next to the clock, nothing is missed.`),
  ].filter(Boolean).join(" "));
}
