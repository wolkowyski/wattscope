/* ---------- chart recorder ---------- */
// Up to 5 minutes, the readings that this page remembers. For longer, averages from the collector,
// which keeps 24 hours.
const TICKS = { 300: 60, 1800: 300, 3600: 600, 10800: 1800, 86400: 10800 }; // seconds between marks
let span = Number(localStorage.getItem("wattscope.span"));
if (!(span in TICKS)) span = LIVE_S;
let trend = null, hoverX = null, gaps = []; // `gaps`: the whiles without a figure, `[from, to, what the PC was doing]` in seconds
const canvas = $("canvas"), ctx = canvas.getContext("2d");
const stackOf = (series) => Object.values(series).reduce((sum, w) => sum + (w ?? 0), 0);
async function loadTrend() {
  loadFronts();
  if (span === LIVE_S) return;
  loadUptime(); // it names the whiles without a figure
  const asked = span;
  let points = [], step = 10, failed = false;
  try {
    const res = await fetch(`/trend?${asked}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const answer = await res.json();
    step = answer.step;
    points = answer.points.map(([t, cpu, gpu, ram, others, lo, hi, ...heat]) => {
      const series = { cpu, gpu, ram, others };
      return { t: Math.min((t + step / 2) * 1000, Date.now()), from: t * 1000, series, heat, stack: stackOf(series), lo, hi };
    });
  } catch { failed = true; }
  if (asked !== span) return; // another one was chosen meanwhile
  if (failed && trend?.span === asked) return; // what was already drawn is still true
  const fresh = trend?.span !== asked;
  trend = { span: asked, at: Date.now(), step, points, failed };
  if (fresh) unroll();
  else drawChart();
  renderStats(samples.at(-1));
}
setInterval(() => {
  if (!document.hidden && span !== LIVE_S && (!trend || trend.failed || Date.now() - trend.at >= trend.step * 1000)) loadTrend();
}, 10_000);
$("span-chart").querySelector(`[value="${span}"]`).checked = true;
$("span-chart").addEventListener("change", (e) => {
  span = Number(e.target.value);
  localStorage.setItem("wattscope.span", span);
  hoverX = null;
  chooseStretch(null);
  loadTrend();
  unroll();
  renderStats(samples.at(-1));
});
/** The parts whose temperature goes under the power, on the same time axis. */
const WARM = [SERIES[0], SERIES[1]];
/** The points to draw and the seconds that each one covers. */
function charted() {
  if (span !== LIVE_S) return trend?.span === span ? trend : { step: 10, points: [], loading: true };
  return { step: Math.max(Number(meta?.config.every ?? 1), remote ? LIGHT_S : 1), points: samples.map((s) => ({ t: s.t, from: s.t, series: s.series, heat: s.heat, stack: s.stack, lo: s.stack, hi: s.stack })) };
}

function niceMax(v) {
  const steps = [50, 100, 150, 200, 300, 400, 500, 600, 800, 1000, 1200, 1500];
  return steps.find((s) => s >= v * 1.1) ?? Math.ceil(v / 500) * 500;
}
/** Hatching says "estimated" without a colour, like the dashed wires. */
function hatch(color) {
  const tile = el("canvas", { width: 6, height: 6 }), t = tile.getContext("2d");
  t.strokeStyle = color;
  t.lineWidth = 1.6;
  t.beginPath();
  for (const d of [-6, 0, 6]) { t.moveTo(d - 1, 7); t.lineTo(d + 7, -1); }
  t.stroke();
  return ctx.createPattern(tile, "repeat");
}
const isEstimated = (ser, s) => ser.key === "others" ? s?.plug == null
  : ser.key === "gpu" ? !!s?.gpus.some((g) => g[1] === "est") : s?.[ser.key][1] === "est";
/* The paper comes out of the recorder: `unrolled` is the share of the chart that is already drawn. */
let unrolled = 0;
function unroll() {
  if (!seen("chart")) return;
  const start = performance.now(), ms = reducedMotion.matches ? 1 : 1100;
  unrolled = 0;
  (function step() {
    const k = Math.min((performance.now() - start) / ms, 1);
    unrolled = 1 - (1 - k) ** 3;
    drawChart();
    if (k < 1) requestAnimationFrame(step);
  })();
}
function drawChart() {
  const { step, points, loading, failed } = charted(), live = span === LIVE_S, latest = samples.at(-1), warm = WARM.map((_, k) => points.some((p) => p.heat?.[k] != null));
  chartBox.classList.toggle("warm", warm.includes(true));
  chartBox.classList.toggle("named", fronts.spans.length > 0);
  const { w: W, h: H } = rectOf(canvas), style = getComputedStyle(canvas), tone = (name) => style.getPropertyValue(name).trim();
  const dpr = (window.devicePixelRatio || 1) * U;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const pad = { l: 60, r: 72, t: 8, b: 26 };
  const band = fronts.spans.length ? 22 : 0, base = H - pad.b - (band && band + 8); // the strip of the programs goes below everything
  const low = warm.includes(true) ? Math.round(H * 0.26) : 0, gap = low && 26; // the strip of the temperatures
  const pw = W - pad.l - pad.r, ph = base - pad.t - low - gap;
  ctx.clearRect(0, 0, W, H);

  const now = live && latest ? latest.t : Date.now();
  const t0 = now - span * 1000;
  const vis = points.filter((p) => p.t >= t0);
  const yMax = niceMax(Math.max(90, ...vis.map((p) => p.hi)));
  const x = (t) => pad.l + ((t - t0) / (span * 1000)) * pw;
  const y = (w) => pad.t + ph - (w / yMax) * ph;
  const font = style.fontFamily;

  // Recorder paper: time marks and labelled watt lines.
  const sparse = pw < 420 ? 2 : 1; // narrow screens cannot fit every label
  const every = TICKS[span] * sparse * 1000, marks = [];
  if (live) for (let ago = 0; ago <= span * 1000; ago += every) marks.push([now - ago, ago ? L(`hace ${ago / 60000} min`, `${ago / 60000} min ago`) : L("ahora", "now")]);
  else {
    const zone = new Date().getTimezoneOffset() * 60000; // so that the marks fall on round local times
    for (let t = Math.ceil((t0 - zone) / every) * every + zone; t <= now; t += every) marks.push([t, clock(t)]);
  }
  ctx.lineWidth = 1;
  ctx.font = `${12 * TEXT}px ${font}`;
  ctx.fillStyle = tone("--ink-2");
  ctx.textBaseline = "top";
  for (const [t, label] of marks) {
    const at = x(t), half = ctx.measureText(label).width / 2;
    ctx.strokeStyle = tone("--chart-grid");
    for (const [top, bottom] of [[pad.t, pad.t + ph], ...(low ? [[base - low, base]] : [])]) {
      ctx.beginPath(); ctx.moveTo(Math.round(at) + 0.5, top); ctx.lineTo(Math.round(at) + 0.5, bottom); ctx.stroke();
    }
    ctx.textAlign = "center";
    ctx.fillText(label, Math.min(Math.max(at, half + 4), W - half - 4), H - pad.b + 8);
  }
  ctx.textBaseline = "middle";
  ctx.textAlign = "right";
  const rise = [10, 20, 25, 50, 100, 200, 250, 500].find((st) => yMax / st <= 5) ?? yMax / 4;
  for (let w = 0; w <= yMax + 0.001; w += rise) {
    const yy = Math.round(y(w)) + 0.5;
    ctx.strokeStyle = tone(w ? "--chart-grid" : "--rule");
    ctx.beginPath(); ctx.moveTo(pad.l, yy); ctx.lineTo(W - pad.r, yy); ctx.stroke();
    ctx.fillText(`${nf0.format(w)} W`, pad.l - 8, yy);
  }
  // The whiles without a figure: hatched if the PC was on and nobody was measuring, and only its name if it was off.
  gaps = live || loading || failed ? [] : holesOf(vis.map((p) => ({ from: p.from / 1000, to: p.from / 1000 + step })), t0 / 1000, now / 1000, Math.max(3 * step, 120));
  ctx.textAlign = "center";
  for (const [from, to, how] of gaps) {
    const [a, b] = [x(from * 1000), x(to * 1000)];
    if (how === "on") { ctx.fillStyle = hatch(tone("--rule")); ctx.fillRect(a, pad.t, b - a, base - pad.t); }
    if (b - a < ctx.measureText(HOLES[how]).width + 12) continue;
    ctx.strokeStyle = tone("--paper");
    ctx.lineWidth = 5;
    ctx.lineJoin = "round";
    ctx.strokeText(HOLES[how], (a + b) / 2, pad.t + ph / 2);
    ctx.fillStyle = tone("--ink-2");
    ctx.fillText(HOLES[how], (a + b) / 2, pad.t + ph / 2);
  }
  blindItem.hidden = !gaps.some(([, , how]) => how === "on");
  const silent = !vis.some((p) => p.stack);
  if (vis.length < 2 || silent) {
    ctx.textAlign = "center";
    ctx.font = `${15 * TEXT}px ${font}`;
    ctx.fillText(loading ? L("Cargando", "Loading") : failed ? L("No se pudo leer lo guardado", "What was saved could not be read")
      : vis.length < 2 ? L("Juntando lecturas", "Gathering readings") : L("Sin sensores para graficar", "No sensors to chart"), pad.l + pw / 2, pad.t + ph / 2);
    $("tip").style.display = "none";
    return;
  }

  // While the PC was off or asleep there is nothing to draw, so each stretch goes on its own.
  const stretches = [];
  vis.forEach((p, i) => {
    if (!i || p.t - vis[i - 1].t > Math.max(2.5 * step, 3) * 1000) stretches.push([]);
    stretches.at(-1).push(p);
  });
  const half = (step * 1000) / 2;
  for (const s of stretches) if (s.length === 1) s.unshift({ ...s[0], t: s[0].t - half });
  const trace = (list, value) => list.forEach((p, i) => (i ? ctx.lineTo : ctx.moveTo).call(ctx, x(p.t), y(value(p))));

  // Stacked areas, bottom to top. The 2px gap between layers is vertical: a line of paper along the
  // edge would hide whole peaks where many readings share a few pixels. Thin layers get a smaller one.
  if (band) {
    ctx.fillStyle = tone("--ink-2");
    ctx.textAlign = "right";
    ctx.fillText(L("En uso", "In use"), pad.l - 8, base + 8 + band / 2 + 0.5);
    drawFronts({ top: base + 8, height: band, from: t0, to: now, x, tone, font });
  }
  if (low) drawHeat({ W, top: base - low, height: low, pad, x, stretches, warm, tone, fresh: now - vis.at(-1).t < 3 * step * 1000 });
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, pad.l + pw * unrolled, H);
  ctx.clip();
  const last = vis.at(-1), below = (p, k) => bands.slice(0, k).reduce((sum, ser) => sum + (p.series[ser.key] ?? 0), 0);
  const bands = SERIES.filter((ser) => vis.some((p) => p.series[ser.key]));
  bands.forEach((ser, k) => {
    ctx.fillStyle = isEstimated(ser, latest) ? hatch(tone(ser.color)) : tone(ser.color);
    for (const s of stretches) {
      ctx.beginPath();
      trace(s, (p) => below(p, k + 1));
      for (const p of s.toReversed()) {
        const top = y(below(p, k + 1)), bottom = y(below(p, k));
        ctx.lineTo(x(p.t), bottom - (k ? Math.min(2, (bottom - top) / 3) : 0));
      }
      ctx.closePath();
      ctx.fill();
    }
  });
  if (!live) { // an average hides the peaks, so they get their own line
    ctx.strokeStyle = tone("--ink");
    ctx.lineWidth = 1;
    for (const s of stretches) { ctx.beginPath(); trace(s, (p) => p.hi); ctx.stroke(); }
  }
  ctx.restore();
  if (unrolled < 1) return;
  if (stretch) {
    if (stretch.to < t0) chooseStretch(null);
    else {
      const [a, b] = [stretch.from, stretch.to].map((t) => Math.min(Math.max(x(t), pad.l), W - pad.r));
      ctx.save();
      ctx.fillStyle = ctx.strokeStyle = tone("--ink");
      ctx.globalAlpha = 0.14;
      ctx.fillRect(a, pad.t, b - a, H - pad.b - pad.t);
      ctx.globalAlpha = 1;
      ctx.lineWidth = 1.5;
      for (const at of [a, b]) { ctx.beginPath(); ctx.moveTo(at, pad.t); ctx.lineTo(at, H - pad.b); ctx.stroke(); }
      ctx.restore();
    }
  }

  // The highest one has its name on the chart, as on a day up close.
  const best = vis.reduce((a, b) => b.hi > a.hi ? b : a), px = x(best.t), py = y(best.hi), words = `${aboutNow()}${wholeW(best.hi)}, ${clock(best.t)}`;
  ctx.font = `600 ${12 * TEXT}px ${font}`;
  const roomy = ctx.measureText(words).width / 2 + 4;
  ctx.textAlign = "center";
  ctx.lineJoin = "round";
  ctx.lineWidth = 4;
  ctx.strokeStyle = tone("--paper");
  ctx.fillStyle = tone("--ink");
  const wordsAt = [Math.min(Math.max(px, pad.l + roomy), W - pad.r - roomy), Math.max(py - 13, pad.t + 6)];
  ctx.strokeText(words, ...wordsAt);
  ctx.fillText(words, ...wordsAt);
  ctx.beginPath();
  ctx.arc(px, py, 4, 0, 2 * Math.PI);
  ctx.strokeStyle = tone("--ink");
  ctx.fillStyle = tone("--paper");
  ctx.lineWidth = 2;
  ctx.fill();
  ctx.stroke();

  // Direct labels at the pen end, only where the band is tall enough to point at.
  ctx.font = `${13 * TEXT}px ${font}`;
  ctx.fillStyle = tone("--ink");
  ctx.textAlign = "left";
  if (now - last.t < 3 * step * 1000) bands.forEach((ser, k) => {
    const top = y(below(last, k + 1)), bottom = y(below(last, k));
    if (bottom - top >= 14) ctx.fillText(ser.name, W - pad.r + 6, (top + bottom) / 2);
  });

  // Hover crosshair + tooltip.
  frameOf = { t0, now, from: pad.l, width: pw, step };
  const tip = $("tip"), at = timeAt(hoverX);
  const p = hoverX == null || hoverX < pad.l - 6 || hoverX > W - pad.r + 6 ? null : vis.reduce((a, b) => Math.abs(b.t - at) < Math.abs(a.t - at) ? b : a);
  if (!p || Math.abs(p.t - at) > Math.max(3 * step * 1000, (span * 1000 * 8) / pw)) { tip.style.display = "none"; return; }
  const [inFront] = fronts.spans.length ? namesBetween(p.t - Math.max(step * 500, 500), p.t + Math.max(step * 500, 500)) : [];
  const xx = Math.round(x(p.t)) + 0.5, ago = Math.round((now - p.t) / 1000);
  ctx.strokeStyle = tone("--ink");
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(xx, pad.t); ctx.lineTo(xx, H - pad.b); ctx.stroke();
  const about = latest?.whole == null && p.series.others ? "≈ " : "", totalW = (w) => about ? roughW(w) : fmtW(w);
  const row = (name, value, className = "") => el("div", { className }, el("span", {}, ...[name].flat()), el("span", {}, value));
  tip.replaceChildren(
    el("div", {}, !live ? step < 60 ? clock(p.from) : `${clock(p.from)} ${L("a", "to")} ${clock(p.from + step * 1000)}` : ago ? L(`hace ${ago} s`, `${ago} s ago`) : L("ahora", "now")),
    ...bands.toReversed().map((ser) => row([swatch(ser), ser.name], [(isEstimated(ser, latest) ? roughW : fmtW)(p.series[ser.key]), p.heat?.[WARM.indexOf(ser)] != null && celsius(p.heat[WARM.indexOf(ser)])].filter(Boolean).join(", "))),
    row(latest?.whole == null && p.series.others ? L("Total sin la fuente", "Total without the supply") : L("Total", "Total"), totalW(p.stack), "total"),
    ...(live ? [] : [row(L("Pico", "Peak"), totalW(p.hi))]),
    ...(inFront ? [row(L("En uso", "In use"), inFront[0])] : []),
  );
  tip.style.display = "block";
  const tw = tip.offsetWidth / U;
  tip.style.left = `${(xx + 12 + tw > W ? xx - 12 - tw : xx + 12) * U}px`;
}
function swatch(ser) {
  const i = el("i", { className: "sw" });
  i.style.setProperty("--c", `var(${ser.color})`);
  return i;
}
/** The temperatures under the power: a line for the processor and another one for the hottest video card. */
function drawHeat({ W, top, height, pad, x, stretches, warm, tone, fresh }) {
  const all = stretches.flat(), degrees = all.flatMap((p) => p.heat ?? []).filter((c) => c != null);
  if (!degrees.length) return;
  const lo = Math.floor((Math.min(...degrees) - 2) / 10) * 10, hi = Math.max(Math.ceil((Math.max(...degrees) + 2) / 10) * 10, lo + 20), y = (c) => top + height - (c - lo) / (hi - lo) * height;
  ctx.save();
  ctx.fillStyle = tone("--ink-2");
  ctx.textAlign = "right";
  ctx.lineWidth = 1;
  for (let c = lo; c <= hi; c += hi - lo > 40 ? 20 : 10) {
    const yy = Math.round(y(c)) + 0.5;
    ctx.strokeStyle = tone(c === lo ? "--rule" : "--chart-grid");
    ctx.beginPath(); ctx.moveTo(pad.l, yy); ctx.lineTo(W - pad.r, yy); ctx.stroke();
    ctx.fillText(`${c} °C`, pad.l - 8, yy);
  }
  ctx.beginPath();
  ctx.rect(pad.l, 0, (W - pad.l - pad.r) * unrolled + 1, top + height);
  ctx.save();
  ctx.clip();
  ctx.lineWidth = 2;
  ctx.lineJoin = "round";
  WARM.forEach((ser, k) => {
    if (!warm[k]) return;
    ctx.strokeStyle = tone(ser.color);
    for (const s of stretches) {
      let drawing = false;
      ctx.beginPath();
      for (const p of s) {
        const c = p.heat?.[k];
        if (c != null) (drawing ? ctx.lineTo : ctx.moveTo).call(ctx, x(p.t), y(c));
        drawing = c != null;
      }
      ctx.stroke();
    }
  });
  ctx.restore();
  // At the end of each line, its part and its degrees. Two of them never go one over the other.
  const ends = WARM.map((ser, k) => ({ ser, c: all.at(-1).heat?.[k] })).filter(({ c }) => c != null).map((one) => ({ ...one, at: y(one.c) })).sort((a, b) => a.at - b.at);
  if (ends.length > 1 && ends[1].at - ends[0].at < 15) { const middle = (ends[0].at + ends[1].at) / 2; ends[0].at = middle - 7.5; ends[1].at = middle + 7.5; }
  ctx.textAlign = "left";
  ctx.fillStyle = tone("--ink");
  if (unrolled === 1 && fresh) for (const { ser, c, at } of ends) ctx.fillText(`${ser.name} ${nf0.format(c)}°`, W - pad.r + 6, at);
  ctx.restore();
}

/* ---------- a stretch of the chart ---------- */
// Dragging over the chart, or shift and the arrows, chooses a while, and below it says what it used.
let stretch = null, frameOf = null, pressedAt = null; // `frameOf`: where the time axis was drawn
const chartBox = $("chart");
function timeAt(x) { return frameOf.t0 + ((x - frameOf.from) / frameOf.width) * (frameOf.now - frameOf.t0); }
/** What the parts used between two moments. Of the last minutes there are the exact totals; of the rest, the averages of each point. */
function usedBetween(from, to) {
  if (span === LIVE_S) {
    const inside = samples.filter((s) => s.t >= from && s.t <= to);
    return inside.length < 2 ? null : { from: inside[0].t, to: inside.at(-1).t, row: inside.at(-1).used.map((wh, i) => wh - inside[0].used[i]) };
  }
  const { step, points } = charted(), inside = points.filter((p) => p.from + step * 1000 > from && p.from < to);
  if (!inside.length) return null;
  const [cpu, gpu, ram, others] = SERIES.map(({ key }) => inside.reduce((sum, p) => sum + (p.series[key] ?? 0) * step / 3600, 0));
  return { from: inside[0].from, to: Math.min(inside.at(-1).from + step * 1000, Date.now()), row: [cpu + gpu + ram + (samples.at(-1)?.plug != null ? others : 0), 0, 0, 0, cpu, gpu, ram, others] };
}
function chooseStretch(from, to) {
  const found = from == null ? null : usedBetween(Math.min(from, to), Math.max(from, to));
  stretch = found && { from: found.from, to: found.to };
  $("stretch").hidden = !found;
  $("stretch-hint").hidden = !!found;
  if (!found) return;
  const { row } = found, all = Ledger.sum([[found.from / 1000, ...row]], rates), ms = found.to - found.from, [energy, cost] = amountOf(all), at = (t) => new Date(t).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit", ...(ms < 600_000 ? { second: "2-digit" } : {}), hourCycle: "h23" });
  setText($("stretch-when"), L(`De ${at(found.from)} a ${at(found.to)}, ${duration(ms)}`, `From ${at(found.from)} to ${at(found.to)}, ${duration(ms)}`));
  const rest = !all.estimated && samples.at(-1)?.plug == null ? row[7] : 0;
  const say = [[energy, cost].filter(Boolean).join(", "), all.estimated ? L(" en el enchufe.", " at the outlet.") : L(" medidos", " measured"), rest >= 0.05 ? L(`, más ≈ ${fmtWh(rest)} del resto sin contar la fuente.`, `, plus ≈ ${fmtWh(rest)} of the rest, without the supply.`) : all.estimated ? "" : ".",
    L(` Promedio medido de ${averageOf(all, ms)}: `, ` Measured average of ${averageOf(all, ms)}: `), SERIES.slice(0, 3).map(({ name }, k) => row[4 + k] >= 0.05 && `${name} ${fmtWh(row[4 + k])}`).filter(Boolean).join(", ") || "—", ".",
    fronts.spans.length ? namesBetween(found.from, found.to).slice(0, 3).map(([name, time]) => `${name} ${duration(time)}`).join(", ").replace(/^(?=.)/, L(" En uso: ", " In use: ")).replace(/(?<=.)$/, ".") : ""];
  setText($("stretch-say"), say.join(""));
}
const placeOnChart = (e) => e.clientX / U - rectOf(chartBox).l;
chartBox.addEventListener("pointerdown", (e) => { if (e.button === 0 && frameOf) pressedAt = placeOnChart(e); });
chartBox.addEventListener("pointermove", (e) => {
  hoverX = placeOnChart(e);
  if (pressedAt != null && Math.abs(hoverX - pressedAt) > 6) {
    if (!chartBox.hasPointerCapture(e.pointerId)) chartBox.setPointerCapture(e.pointerId);
    chooseStretch(timeAt(pressedAt), timeAt(hoverX));
  }
  drawChart();
});
chartBox.addEventListener("pointerup", (e) => {
  if (pressedAt != null && Math.abs(placeOnChart(e) - pressedAt) <= 6) { chooseStretch(null); drawChart(); } // a click takes it out
  pressedAt = null;
});
chartBox.addEventListener("pointercancel", () => { pressedAt = null; });
chartBox.addEventListener("pointerleave", () => { hoverX = null; drawChart(); });
canvas.addEventListener("keydown", (e) => {
  const way = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (e.key === "Escape") chooseStretch(null);
  else if (!way || !frameOf) return;
  else {
    e.preventDefault();
    const { from, width } = frameOf, next = Math.min(Math.max((hoverX ?? from + width) + way * width / 60, from), from + width);
    if (e.shiftKey) { stretchFrom ??= timeAt(hoverX ?? from + width); chooseStretch(stretchFrom, timeAt(next)); }
    else stretchFrom = null;
    hoverX = next;
  }
  drawChart();
});
canvas.addEventListener("blur", () => { hoverX = stretchFrom = null; drawChart(); });
let stretchFrom = null; // where the keyboard began it
$("stretch-out").addEventListener("click", () => { chooseStretch(null); drawChart(); });
new ResizeObserver(drawChart).observe(chartBox);
for (const ser of SERIES) {
  ser.swatch = swatch(ser);
  ser.value = el("span", {}, "—");
  ser.item = el("li", {}, ser.swatch, ser.name, ser.value);
  $("legend").append(ser.item);
}
const peakItem = el("li", {}, el("i", { className: "sw line" }), L("Pico de cada momento", "Peak of each moment"));
const blindItem = el("li", { hidden: true }, el("i", { className: "sw blind" }), HOLES.on);
$("legend").append(peakItem, blindItem);
const SPANS = { 300: L("los últimos 5 minutos", "the last 5 minutes"), 1800: L("la última media hora", "the last half hour"), 3600: L("la última hora", "the last hour"), 10800: L("las últimas 3 horas", "the last 3 hours"), 86400: L("las últimas 24 horas", "the last 24 hours") };
/** A plug or the battery of a laptop see all of it: without them, the total has something estimated. */
const aboutNow = () => { const s = samples.at(-1); return s?.whole == null && s?.total ? "≈ " : ""; };
function renderStats(s) {
  for (const ser of SERIES) {
    ser.item.hidden = s?.series[ser.key] == null;
    ser.swatch.classList.toggle("hatched", !!isEstimated(ser, s));
    setText(ser.value, (isEstimated(ser, s) ? roughW : fmtW)(s?.series[ser.key]));
  }
  peakItem.hidden = span === LIVE_S;
  const { points, step } = charted();
  if (points.length < 2 || !points.some((p) => p.stack)) return setText($("chart-say"), "");
  const about = aboutNow(), average = points.reduce((sum, p) => sum + p.stack, 0) / points.length, best = points.reduce((a, b) => b.hi > a.hi ? b : a), covered = Math.min((points.at(-1).t - points[0].from) / 1000, points.length * step);
  const when = covered > 0.9 * span ? L(`en ${SPANS[span]}`, `in ${SPANS[span]}`) : L(`en ${duration(covered * 1000)} medidos de ${SPANS[span]}`, `over the ${duration(covered * 1000)} measured in ${SPANS[span]}`);
  const text = tied(L(`Promedio de ${about}${wholeW(average)} ${when}. Lo más alto fue a las ${clock(best.t)}, con ${about}${wholeW(best.hi)}.`, `Average of ${about}${wholeW(average)} ${when}. The highest was at ${clock(best.t)}, with ${about}${wholeW(best.hi)}.`));
  setText($("chart-say"), text);
  canvas.setAttribute("aria-label", `${L("Potencia de cada componente en el tiempo.", "Power of each part over time.")} ${text}`);
}
