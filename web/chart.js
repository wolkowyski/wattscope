/* ---------- chart recorder ---------- */
// Up to 5 minutes, the readings that this page remembers. For longer, averages from the collector,
// which keeps 24 hours.
const TICKS = { 300: 60, 1800: 300, 3600: 600, 10800: 1800, 86400: 10800 }; // seconds between marks
let span = Number(localStorage.getItem("wattscope.span"));
if (!(span in TICKS)) span = LIVE_S;
let trend = null, hoverX = null;
const canvas = $("canvas"), ctx = canvas.getContext("2d");
const stackOf = (series) => Object.values(series).reduce((sum, w) => sum + (w ?? 0), 0);
async function loadTrend() {
  if (span === LIVE_S) return;
  const asked = span;
  let points = [], step = 10, failed = false;
  try {
    const res = await fetch(`/trend?${asked}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const answer = await res.json();
    step = answer.step;
    points = answer.points.map(([t, cpu, gpu, ram, others, lo, hi]) => {
      const series = { cpu, gpu, ram, others };
      return { t: Math.min((t + step / 2) * 1000, Date.now()), from: t * 1000, series, stack: stackOf(series), lo, hi };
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
  loadTrend();
  unroll();
  renderStats(samples.at(-1));
});
/** The points to draw and the seconds that each one covers. */
function charted() {
  if (span !== LIVE_S) return trend?.span === span ? trend : { step: 10, points: [], loading: true };
  return { step: Number(meta?.config.every ?? 1), points: samples.map((s) => ({ t: s.t, from: s.t, series: s.series, stack: s.stack, lo: s.stack, hi: s.stack })) };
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
  const { w: W, h: H } = rectOf(canvas), style = getComputedStyle(canvas), tone = (name) => style.getPropertyValue(name).trim();
  const dpr = (window.devicePixelRatio || 1) * U;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const pad = { l: 60, r: 72, t: 8, b: 26 };
  const pw = W - pad.l - pad.r, ph = H - pad.t - pad.b;
  ctx.clearRect(0, 0, W, H);

  const { step, points, loading, failed } = charted(), live = span === LIVE_S, latest = samples.at(-1);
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
  ctx.font = `12px ${font}`;
  ctx.fillStyle = tone("--ink-2");
  ctx.textBaseline = "top";
  for (const [t, label] of marks) {
    const at = x(t), half = ctx.measureText(label).width / 2;
    ctx.strokeStyle = tone("--chart-grid");
    ctx.beginPath(); ctx.moveTo(Math.round(at) + 0.5, pad.t); ctx.lineTo(Math.round(at) + 0.5, pad.t + ph); ctx.stroke();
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
  const silent = !vis.some((p) => p.stack);
  if (vis.length < 2 || silent) {
    ctx.textAlign = "center";
    ctx.font = `15px ${font}`;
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

  // Direct labels at the pen end, only where the band is tall enough to point at.
  ctx.font = `13px ${font}`;
  ctx.fillStyle = tone("--ink");
  ctx.textAlign = "left";
  if (now - last.t < 3 * step * 1000) bands.forEach((ser, k) => {
    const top = y(below(last, k + 1)), bottom = y(below(last, k));
    if (bottom - top >= 14) ctx.fillText(ser.name, W - pad.r + 6, (top + bottom) / 2);
  });

  // Hover crosshair + tooltip.
  const tip = $("tip"), at = t0 + ((hoverX - pad.l) / pw) * span * 1000;
  const p = hoverX == null || hoverX < pad.l - 6 || hoverX > W - pad.r + 6 ? null : vis.reduce((a, b) => Math.abs(b.t - at) < Math.abs(a.t - at) ? b : a);
  if (!p || Math.abs(p.t - at) > Math.max(3 * step * 1000, (span * 1000 * 8) / pw)) { tip.style.display = "none"; return; }
  const xx = Math.round(x(p.t)) + 0.5, ago = Math.round((now - p.t) / 1000);
  ctx.strokeStyle = tone("--ink");
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(xx, pad.t); ctx.lineTo(xx, pad.t + ph); ctx.stroke();
  const about = latest?.plug == null && p.series.others ? "≈ " : "";
  const row = (name, value, className = "") => el("div", { className }, el("span", {}, ...[name].flat()), el("span", {}, value));
  tip.replaceChildren(
    el("div", {}, !live ? step < 60 ? clock(p.from) : `${clock(p.from)} ${L("a", "to")} ${clock(p.from + step * 1000)}` : ago ? L(`hace ${ago} s`, `${ago} s ago`) : L("ahora", "now")),
    ...bands.toReversed().map((ser) => row([swatch(ser), ser.name], fmtW(p.series[ser.key]))),
    row(latest?.plug == null && p.series.others ? L("Total sin la fuente", "Total without the supply") : L("Total", "Total"), `${about}${fmtW(p.stack)}`, "total"),
    ...(live ? [] : [row(L("Pico", "Peak"), `${about}${fmtW(p.hi)}`)]),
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
const chartBox = $("chart");
chartBox.addEventListener("pointermove", (e) => { hoverX = e.clientX / U - rectOf(chartBox).l; drawChart(); });
chartBox.addEventListener("pointerleave", () => { hoverX = null; drawChart(); });
new ResizeObserver(drawChart).observe(chartBox);
for (const ser of SERIES) {
  ser.swatch = swatch(ser);
  ser.value = el("span", {}, "—");
  ser.item = el("li", {}, ser.swatch, ser.name, ser.value);
  $("legend").append(ser.item);
}
const peakItem = el("li", {}, el("i", { className: "sw line" }), L("Pico de cada momento", "Peak of each moment"));
$("legend").append(peakItem);
function renderStats(s) {
  for (const ser of SERIES) {
    ser.item.hidden = s?.series[ser.key] == null;
    ser.swatch.classList.toggle("hatched", !!isEstimated(ser, s));
    setText(ser.value, fmtW(s?.series[ser.key]));
  }
  peakItem.hidden = span === LIVE_S;
  const { points } = charted();
  if (points.length < 2 || !points.some((p) => p.stack)) return setText($("stats"), "");
  const about = s?.plug == null && s?.total ? "≈ " : "";
  const average = fmtW(points.reduce((sum, p) => sum + p.stack, 0) / points.length), lo = fmtW(Math.min(...points.map((p) => p.lo))), hi = fmtW(Math.max(...points.map((p) => p.hi)));
  const text = L(`Promedio de ${about}${average}, mínimo de ${lo} y máximo de ${hi}.`, `Average of ${about}${average}, lowest ${lo} and highest ${hi}.`);
  setText($("stats"), text);
  canvas.setAttribute("aria-label", `${L("Potencia de cada componente en el tiempo.", "Power of each part over time.")} ${text}`);
}
