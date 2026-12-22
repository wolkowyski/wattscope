/* ---------- languages ---------- */
/** Each text is written in both languages, side by side. Changing the language loads the page again. */
const L = (es, en) => lang === "en" ? en : es;
if (lang === "en") {
  // The fixed texts carry their translation in data-en, and the one of an attribute in data-en-attribute.
  for (const node of document.querySelectorAll("[data-en]")) node.innerHTML = node.dataset.en;
  for (const node of document.querySelectorAll("*")) for (const { name, value } of [...node.attributes]) {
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
let U = 1;
const measureUnit = () => { U = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16; };
measureUnit();
addEventListener("resize", measureUnit); // before the observers below draw again
/** Where a node is, in those units. */
function rectOf(node) {
  const r = node.getBoundingClientRect();
  return { l: r.left / U, r: r.right / U, t: r.top / U, b: r.bottom / U, w: r.width / U, h: r.height / U };
}
const LIVE_S = 300; // what the browser itself remembers
const REV_PER_KWH = 600; // a typical household meter constant, for the disc
const RIM = 960;         // must match --rim
const number = (digits) => new Intl.NumberFormat(LOCALE, { minimumFractionDigits: digits, maximumFractionDigits: digits });
const nf0 = number(0), nf1 = number(1), nf2 = number(2), nf3 = number(3);

const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const $ = (id) => document.getElementById(id);
const fmtW = (v) => v == null ? "—" : `${nf1.format(v)} W`;
const clock = (ms) => new Date(ms).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
/** "0,8 a 6,0 W": decimals only where they mean something. */
function fmtRange([lo, hi], unit = "W") {
  const f = hi < 10 ? nf1 : nf0, from = f.format(lo), to = f.format(hi);
  return `${from === to ? to : `${from} ${L("a", "to")} ${to}`} ${unit}`;
}
const fmtWh = (wh) => wh < 1000 ? `${nf1.format(wh)} Wh` : `${nf2.format(wh / 1000)} kWh`;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

/** Creates an element; strings become text nodes, so device names can never inject markup. */
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

/** A line drawing of the ones at the top of the page. */
const icon = (name) => svg("svg", { class: "icon", "aria-hidden": "true" }, svg("use", { href: `#i-${name}` }));

let meta = null;
let samples = [];
let watts = 0; // the latest total, for what moves with it

/* ---------- theme ---------- */
// applyTheme lives in <head>, so the first paint already has the right colours.
const savedTheme = localStorage.getItem("wattscope.theme") ?? "auto";
for (const input of $("theme").querySelectorAll("input")) input.checked = input.value === savedTheme;
$("theme").addEventListener("change", (e) => {
  localStorage.setItem("wattscope.theme", e.target.value);
  const change = () => { applyTheme(); drawChart(); ground.paint(0); };
  const button = e.target.closest("label").getBoundingClientRect();
  document.documentElement.style.setProperty("--x", `${button.left + button.width / 2}px`);
  document.documentElement.style.setProperty("--y", `${button.top + button.height / 2}px`);
  if (document.startViewTransition) document.startViewTransition(change);
  else change();
});
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { applyTheme(); drawChart(); ground.paint(0); });

$("lang").querySelector(`[value="${lang}"]`).checked = true;
$("lang").addEventListener("change", async (e) => {
  // The tray icon and the errors speak it too, so the collector keeps it with the other settings.
  const chosen = e.target.value;
  try {
    if (meta && !remote) await saveConfig({ ...meta.config, lang: chosen });
  } catch { /* without the collector, at least this page changes */ }
  localStorage.setItem("wattscope.lang", chosen);
  location.reload();
});

/* ---------- menu ---------- */
const links = new Map([...document.querySelectorAll("nav a")].map((a) => [a.hash.slice(1), a]));
const inView = new Set(), nav = document.querySelector("nav");
function markSection() {
  const a = nav.querySelector("[aria-current]");
  nav.style.setProperty("--mark-x", `${a?.offsetLeft ?? 0}px`);
  nav.style.setProperty("--mark-w", a?.offsetWidth ?? 0);
}
addEventListener("resize", markSection);
document.fonts.ready.then(markSection);
const spy = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) inView[isIntersecting ? "add" : "delete"](target.id);
  const current = [...links.keys()].find((id) => inView.has(id));
  if (!current) return;
  for (const [id, a] of links) {
    if (id !== current) a.removeAttribute("aria-current");
    else if (!a.hasAttribute("aria-current")) {
      a.setAttribute("aria-current", "true");
      markSection();
      a.parentNode.scrollTo({ left: a.offsetLeft - 40 }); // on a phone the menu slides sideways
    }
  }
}, { rootMargin: "-25% 0px -60% 0px" }); // a band in the upper part of the window
for (const id of links.keys()) spy.observe($(id));
/* What draws itself waits until it is seen: the rule under each title, the chart, the meter and the bars. */
const firstSight = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) {
    if (!isIntersecting) continue;
    firstSight.unobserve(target);
    target.classList.add("seen");
    if (target.id === "chart") unroll();
    else if (meta) render();
  }
}, { rootMargin: "0px 0px -12% 0px" });
for (const node of document.querySelectorAll("section, #chart, #meter, #bars")) firstSight.observe(node);
const seen = (id) => $(id).classList.contains("seen");

/* ---------- moving figures ---------- */
const shown = new Map();
function rollTo(id, value) {
  const node = $(id), from = shown.get(id);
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
