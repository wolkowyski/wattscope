/* ---------- languages ---------- */
/** Each text is written in both languages, side by side. Changing the language loads the page again. */
const L = (es, en) => (lang === "en" ? en : es);
if (lang === "en") {
  // The fixed texts carry their translation in data-en, and the one of an attribute in data-en-attribute.
  for (const node of document.querySelectorAll("[data-en]")) node.innerHTML = node.dataset.en;
  for (const node of document.querySelectorAll("*"))
    for (const { name, value } of [...node.attributes]) {
      if (name.startsWith("data-en-")) node.setAttribute(name.slice(8), value);
    }
}
document.body.classList.add("ready");
const LOCALE = L("es-AR", "en-US");

const SERIES = [
  { key: "cpu", name: "CPU", color: "--cpu" },
  { key: "gpu", name: "GPU", color: "--gpu" },
  { key: "ram", name: "RAM", color: "--ram" },
  { key: "others", name: L("Resto", "Rest"), color: "--others" }, // estimated, unless a smart plug sees it
];
/** Pixels in a sixteenth of a rem, the unit of every drawing: they grow with the text. */
let U = 1,
  TEXT = 1; // `TEXT`: how much bigger the letters were chosen
const measureUnit = () => {
  const style = getComputedStyle(document.documentElement);
  U = parseFloat(style.fontSize) / 16;
  TEXT = Number(style.getPropertyValue("--text"));
};
measureUnit();
addEventListener("resize", measureUnit); // before the observers below draw again
/** Where a node is, in those units. */
function rectOf(node) {
  const r = node.getBoundingClientRect();
  return { l: r.left / U, r: r.right / U, t: r.top / U, b: r.bottom / U, w: r.width / U, h: r.height / U };
}
const LIVE_S = 300; // what the browser itself remembers
const LIGHT_S = 3; // how often another device gets a reading
const REV_PER_KWH = 600; // a typical household meter constant, for the disc
const RIM = 960; // must match --rim
const number = (digits) =>
  new Intl.NumberFormat(LOCALE, { minimumFractionDigits: digits, maximumFractionDigits: digits });
const nf0 = number(0),
  nf1 = number(1),
  nf2 = number(2),
  nf3 = number(3);

const $ = (id) => document.getElementById(id);
const fmtW = (v) => (v == null ? "—" : `${nf1.format(v)} W`);
/** An estimate of a single figure: whole watts, because nobody knows their decimals. */
const roughW = (v) => (v == null ? "—" : `≈ ${(v < 10 ? nf1 : nf0).format(v)} W`);
const clock = (ms) => new Date(ms).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
/** What the PC uses, measured or in the middle of its estimate if nothing measures it. Blank if nothing is known. */
const wattsNow = (s) =>
  s?.measured > 0 ? `${nf0.format(s.measured)} W` : s?.guess ? `≈ ${nf0.format(s.guess)} W` : "";
const half = ([lo, hi]) => (lo + hi) / 2;
/** "0,8 a 6,0 W": decimals only where they mean something. */
function fmtRange([lo, hi], unit = "W") {
  const f = hi < 10 ? nf1 : nf0,
    from = f.format(lo),
    to = f.format(hi);
  return `${from === to ? to : `${from} ${L("a", "to")} ${to}`} ${unit}`;
}
const fmtWh = (wh) => (wh < 1000 ? `${nf1.format(wh)} Wh` : `${nf2.format(wh / 1000)} kWh`);
/** A number never goes on one line and its unit on the next one. */
const tied = (text) => text.replace(/(\d) (?=°|%|k?Wh?\b|[hVA]\b|m³|min\b)|([≈$]) (?=\S)/g, "$1$2\u00a0");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

/** Creates an element; strings become text nodes, so device names can never inject markup. */
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
function setText(node, text) {
  const whole = tied(String(text ?? ""));
  if (node.textContent !== whole) node.textContent = whole;
}
/** A line of what appears over a chart: its name, which can have a mark before, and its figure. */
const tipRow = (name, value, className = "") =>
  el("div", { className }, el("span", {}, ...[name].flat()), el("span", {}, value));
/** The diagonal lines that fill what is estimated or was not measured. */
const stripes = (id, gap, thick) =>
  svg(
    "pattern",
    { id, width: gap, height: gap, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" },
    svg("rect", { width: thick, height: gap }),
  );

/** A line drawing of the ones at the top of the page. */
const icon = (name) => svg("svg", { class: "icon", "aria-hidden": "true" }, svg("use", { href: `#i-${name}` }));

/** What to look at when HWiNFO is open and its data does not come. */
const HWINFO_SILENT = L(
  "HWiNFO está abierto, pero no comparte sus datos. Fijate que su ventana de sensores siga abierta y que «Shared Memory Support» esté tildado en su configuración. Si ya lo estaba, destildalo, tocá OK y volvé a tildarlo: la versión gratuita lo apaga a las 12 horas. wattscope no se reinicia: lo encuentra solo.",
  "HWiNFO is open but it does not share its data. Check that its sensors window is still open and that “Shared Memory Support” is ticked in its settings. If it already was, untick it, press OK and tick it again: the free version turns it off after 12 hours. wattscope does not have to restart: it finds it by itself.",
);

let meta = null;
let samples = [];
let watts = 0; // the latest total, for what moves with it
let gone = null; // while the PC does not answer: `{ why, at, watts }`, the last one that it measured

/* ---------- theme ---------- */
// applyTheme lives in <head>, so the first paint already has the right colours.
const THEMES = { auto: L("Como Windows", "Like Windows"), light: L("Claro", "Light"), dark: L("Oscuro", "Dark") };
const windowsDark = matchMedia("(prefers-color-scheme: dark)"),
  themeNow = () => localStorage.getItem("wattscope.theme") ?? "auto";
/** The one that the button puts next: first the one that is not on the screen, and then the other one. */
function nextTheme() {
  const order = windowsDark.matches ? ["auto", "light", "dark"] : ["auto", "dark", "light"];
  return order[(order.indexOf(themeNow()) + 1) % 3];
}
function showTheme() {
  const now = themeNow(),
    button = $("theme");
  button.dataset.mode = now;
  button.title = button.ariaLabel = L(
    `Tema: ${THEMES[now].toLowerCase()}. Cambiar a: ${THEMES[nextTheme()].toLowerCase()}`,
    `Theme: ${THEMES[now].toLowerCase()}. Change to: ${THEMES[nextTheme()].toLowerCase()}`,
  ).replace("windows", "Windows");
}
let saidTimer = 0;
$("theme").addEventListener("click", () => {
  localStorage.setItem("wattscope.theme", nextTheme());
  recolour($("theme"));
  showLooks();
  const said = $("theme-said");
  setText(said, THEMES[themeNow()]);
  said.classList.add("shows");
  clearTimeout(saidTimer);
  saidTimer = setTimeout(() => said.classList.remove("shows"), 1600);
});
showTheme();
/** Draws everything with the colours that are chosen now, which open as a circle from `origin`. */
function recolour(origin) {
  const change = () => {
    applyTheme();
    showTheme();
    measureUnit();
    scene.tones = scene.cpuInk = null;
    const paper = getComputedStyle(document.body).backgroundColor;
    for (const bar of document.querySelectorAll('meta[name="theme-color"]')) bar.content = paper; // the bar of the browser of a phone
    if (mini) Object.assign(mini.document.documentElement.dataset, document.documentElement.dataset, { view: "mini" });
    drawChart();
    ground.paint(0);
    relief.paint(0);
    render();
    animate();
  };
  if (!origin) return change();
  const button = origin.getBoundingClientRect(),
    x = button.left + button.width / 2,
    y = button.top + button.height / 2;
  const reach = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)); // until the farthest corner
  for (const [name, value] of Object.entries({ x, y, reach }))
    document.documentElement.style.setProperty(`--${name}`, `${value}px`);
  if (document.startViewTransition)
    document.startViewTransition(change).ready.catch(() => {}); // another change came before it ended
  else change();
}
windowsDark.addEventListener("change", () => themeNow() === "auto" && recolour($("theme")));

$("lang").addEventListener("click", async () => {
  // The tray icon and the errors speak it too, so the collector keeps it with the other settings.
  const chosen = lang === "es" ? "en" : "es";
  try {
    if (meta && !remote) await saveConfig({ lang: chosen });
  } catch {
    /* without the collector, at least this page changes */
  }
  localStorage.setItem("wattscope.lang", chosen);
  location.reload();
});

/* ---------- moving figures ---------- */
const shown = new Map();
function rollTo(id, value) {
  const node = $(id),
    from = shown.get(id);
  shown.set(id, value);
  if (from == null || reducedMotion.matches || document.hidden || Math.round(from) === Math.round(value)) {
    setText(node, nf0.format(value));
    return;
  }
  const start = performance.now();
  (function step() {
    if (shown.get(id) !== value) return; // a newer reading took over
    const k = Math.min((performance.now() - start) / 400, 1);
    setText(node, nf0.format(from + (value - from) * k * (2 - k)));
    if (k < 1) setTimeout(step, FRAME_MS);
  })();
}
