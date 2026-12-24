// The drawings of the README, with the ink and the icons of the page: `node scripts/drawings.js`.
// Each one comes out in both languages, for light and for dark. A solid line is something measured or
// sent, and a dashed one is an estimate, as in the page.
const { mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");

const INKS = {
  light: {
    sheet: "#f5f7f4",
    ink: "#18283a",
    soft: "#4c5a68",
    rule: "#b6c0c2",
    wash: "#e3e8e6",
    cpu: "#2f7fd8",
    gpu: "#d9601f",
    ram: "#00957a",
    others: "#66727d",
  },
  dark: {
    sheet: "#182129",
    ink: "#dde4e8",
    soft: "#98a6b1",
    rule: "#33404a",
    wash: "#202c35",
    cpu: "#338ced",
    gpu: "#e76624",
    ram: "#00a888",
    others: "#7d8b96",
  },
};
const page = readFileSync(join(__dirname, "..", "web", "index.html"), "utf8");
const icon = (name) => page.match(new RegExp(`<symbol id="i-${name}"[^>]*>(.*?)</symbol>`))[1];
const place = (name, x, y, size, color) =>
  `<g transform="translate(${x} ${y}) scale(${size / 48})" fill="none" stroke="${color}" stroke-width="${(1.7 * 48) / size}" stroke-linecap="round" stroke-linejoin="round">${icon(name)}</g>`;
const text = (x, y, words, kind = "", rest = "") => `<text x="${x}" y="${y}" class="${kind}" ${rest}>${words}</text>`;
const lines = (x, y, all, kind, rest) => all.map((words, i) => text(x, y + i * 19, words, kind, rest)).join("");
const MIDDLE = 'text-anchor="middle"',
  END = 'text-anchor="end"';

/** The sheet where everything is drawn. What moves stops for whoever asked for less motion. */
const sheet = (
  ink,
  wide,
  high,
  title,
  body,
) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${wide} ${high}" role="img" aria-label="${title}">
<style>
text { font: 15px Bahnschrift, "DIN Alternate", "Arial Narrow", system-ui, sans-serif; fill: ${ink.ink}; }
.soft { fill: ${ink.soft}; font-size: 14px; }
.name { font-size: 17px; font-weight: 600; }
.big { font-size: 21px; font-weight: 600; }
.line { fill: none; stroke-width: 3; stroke-linecap: round; }
.about { stroke-width: 2.5; stroke-linecap: butt; stroke-dasharray: 8 6; animation: go 1.4s linear infinite; }
.dots { fill: none; stroke: ${ink.sheet}; stroke-width: 1.6; stroke-linecap: round; stroke-dasharray: 0 14; animation: go 1.4s linear infinite; }
@keyframes go { from { stroke-dashoffset: 28; } to { stroke-dashoffset: 0; } }
@media (prefers-reduced-motion: reduce) { .about, .dots { animation: none; } }
</style>
<rect x="1" y="1" width="${wide - 2}" height="${high - 2}" fill="${ink.sheet}" stroke="${ink.rule}" stroke-width="1.5"/>
${body}
</svg>
`;
const solid = (d, color) => `<path d="${d}" class="line" stroke="${color}"/><path d="${d}" class="dots"/>`;
const dashed = (d, color) => `<path d="${d}" class="line about" stroke="${color}"/>`;
const head = (x, y, color, back) =>
  `<path d="M${x} ${y}l${back ? 11 : -11} -6v12z" fill="${color}" stroke="${color}" stroke-linejoin="round"/>`;

/** Where each reading comes from, and what it ends up in. */
function sources(ink, L) {
  const parts = [
    ["cpu", ink.cpu, true, L("Procesador", "Processor"), L("Energy Meter de Windows", "Energy Meter of Windows")],
    [
      "gpu",
      ink.gpu,
      true,
      L("Placa de video", "Video card"),
      L("El driver de NVIDIA o AMD", "The NVIDIA or AMD driver"),
    ],
    ["ram", ink.ram, true, L("Memoria DDR5", "DDR5 memory"), L("HWiNFO, si está abierto", "HWiNFO, if it is open")],
    ["disks", ink.others, false, L("Discos", "Disks"), L("Su ficha y su actividad", "Their specs and activity")],
    [
      "fans",
      ink.others,
      false,
      L("Ventiladores", "Fans"),
      L("Su velocidad y sus luces", "Their speed and their lights"),
    ],
    ["board", ink.others, false, L("Placa madre", "Motherboard"), L("Mediciones publicadas", "Published measurements")],
    ["psu", ink.others, false, L("Fuente", "Power supply"), L("La curva de tu modelo", "The curve of your model")],
  ];
  const top = 66,
    step = 50,
    outlet = 312;
  let body =
    text(28, 34, L("De dónde sale", "Where it comes from"), "soft") +
    text(330, 34, L("Cada parte", "Each part"), "soft") +
    text(690, 34, L("Lo que ves", "What you see"), "soft");
  parts.forEach(([name, color, measured, part, source], i) => {
    const y = top + i * step,
      draw = measured ? solid : dashed;
    body += text(28, y + 5, source) + draw(`M262 ${y}H318`, color) + place(name, 330, y - 14, 28, color);
    body += text(370, y + 6, part, "name");
    const end = outlet - 21 + i * 7;
    body += draw(`M508 ${y}H540C600 ${y} 590 ${end} 650 ${end}H676`, color);
    // What is measured also counts on its own.
    if (measured) body += solid(`M508 ${y}H560C600 ${y} 610 ${y} 676 ${top + 26 + i * 7 + 17}`, color);
  });
  const box = (y, high) =>
    `<rect x="678" y="${y}" width="246" height="${high}" fill="${ink.wash}" stroke="${ink.ink}" stroke-width="1.5"/>`;
  body +=
    box(62, 98) +
    text(696, 92, L("Medido", "Measured"), "big") +
    lines(
      696,
      118,
      L(
        ["Lo que informan los sensores,", "sumado y sin agregar nada."],
        ["What the sensors report,", "added up and nothing else."],
      ),
      "soft",
    ) +
    box(258, 122) +
    text(696, 288, L("≈ En el enchufe", "≈ At the outlet"), "big") +
    lines(
      696,
      314,
      L(
        ["Todo, con lo estimado: siempre", "un rango, de mínimo a máximo.", "Y con tu precio, lo que cuesta."],
        ["All of it, with the estimates:", "always a range. And with your", "price, what it costs."],
      ),
      "soft",
    );
  return sheet(ink, 948, 400, L("De dónde sale cada dato", "Where each reading comes from"), body);
}

/** How a phone gets in, and what whoever listens on the network can see. */
function phone(ink, L) {
  const [left, right] = [190, 758],
    steps = [
      [
        118,
        "code",
        L(
          "El código de la pantalla trae una invitación que sirve una sola vez",
          "The code on the screen has an invitation that works once",
        ),
        L("Entra por la cámara: no pasa por la red", "It goes in by the camera, not by the network"),
      ],
      [
        198,
        "left",
        L("Un pedido cerrado con la invitación", "A request sealed with the invitation"),
        L("Alcanza para demostrar que la tiene", "Enough to prove that it has it"),
      ],
      [
        278,
        "right",
        L("Una clave propia, solo para ese teléfono", "A key of its own, only for that phone"),
        L("Viaja cerrada, y la invitación deja de servir", "It travels sealed, and the invitation stops working"),
      ],
      [
        358,
        "right",
        L("Los watts, cifrados con esa clave", "The watts, encrypted with that key"),
        L("Quien escucha ve que se hablan, no qué se dicen", "Whoever listens sees that they talk, not what they say"),
      ],
    ];
  let body =
    `<rect x="${left + 36}" y="150" width="${right - left - 72}" height="244" fill="${ink.wash}"/>` +
    text(left + 48, 172, L("Tu red", "Your network"), "soft") +
    `<path d="M${left} 84V404M${right} 84V404" stroke="${ink.rule}" stroke-width="2"/>` +
    place("monitor", left - 24, 26, 48, ink.ink) +
    place("phone", right - 24, 26, 48, ink.ink) +
    text(left - 36, 56, L("Tu PC", "Your PC"), "name", END) +
    text(right + 36, 56, L("Tu celular", "Your phone"), "name");
  for (const [y, way, what, why] of steps) {
    const toLeft = way === "left",
      [from, to] = toLeft ? [right, left] : [left, right],
      color = way === "code" ? ink.soft : ink.cpu,
      d = `M${from} ${y + 6}H${to + (toLeft ? 14 : -14)}`;
    body +=
      way === "code"
        ? `<path d="${d}" class="line" stroke="${color}" stroke-width="2" stroke-dasharray="1 7"/>`
        : solid(d, color);
    body += head(to + (toLeft ? 3 : -3), y + 6, color, toLeft);
    body += text((left + right) / 2, y - 8, what, "", MIDDLE) + text((left + right) / 2, y + 28, why, "soft", MIDDLE);
  }
  return sheet(ink, 948, 420, L("Cómo entra un celular", "How a phone gets in"), body);
}

/** From the code to the PC of whoever uses it. */
function release(ink, L) {
  const steps = [
      [
        "tag",
        L("El código", "The code"),
        L(["Cada versión sale de una", "etiqueta pública."], ["Each version comes from", "a public tag."]),
      ],
      [
        "cloud",
        L("GitHub compila", "GitHub builds it"),
        L(
          ["Prueba, arma el ejecutable", "y publica su SHA-256."],
          ["It tests, builds the program", "and publishes its SHA-256."],
        ),
      ],
      [
        "lock",
        L("Se firma aparte", "Signed elsewhere"),
        L(
          ["Con una clave que está en una", "sola PC, no en GitHub."],
          ["With a key that is on one", "PC, and not on GitHub."],
        ),
      ],
      [
        "monitor",
        L("Tu PC comprueba", "Your PC checks"),
        L(["Sin esa firma, wattscope", "no se actualiza."], ["Without that signature,", "wattscope does not update."]),
      ],
    ],
    wide = 232;
  let body = "";
  steps.forEach(([name, what, why], i) => {
    const x = 30 + i * wide,
      color = name === "lock" ? ink.gpu : ink.ink;
    body += place(name, x, 26, 44, color) + text(x, 102, what, "name") + lines(x, 128, why, "soft");
    if (i < steps.length - 1)
      body += solid(`M${x + 62} 48H${x + wide - 28}`, ink.others) + head(x + wide - 14, 48, ink.others);
  });
  return sheet(ink, 948, 168, L("Cómo llega una versión a tu PC", "How a version gets to your PC"), body);
}

/** A button for the top: GitHub takes away the styles, but not the pictures. */
const button =
  (words, wide, main) =>
  (
    ink,
  ) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${wide} 44" width="${wide}" height="44" role="img" aria-label="${words}">
<rect x="1" y="1" width="${wide - 2}" height="42" rx="3" fill="${main ? ink.ink : "none"}" stroke="${ink.ink}" stroke-width="1.5"/>
<text x="${wide / 2}" y="28" text-anchor="middle" font-size="17" font-weight="600" font-family="Bahnschrift, 'DIN Alternate', 'Arial Narrow', system-ui, sans-serif" fill="${main ? ink.sheet : ink.ink}">${words}</text>
</svg>
`;

const img = join(__dirname, "..", "docs", "img");
for (const lang of ["es", "en"]) {
  const L = (es, en) => (lang === "es" ? es : en),
    drawings = {
      sources: (ink) => sources(ink, L),
      sealed: (ink) => phone(ink, L),
      release: (ink) => release(ink, L),
      download: button(L("Descargar para Windows 11", "Download for Windows 11"), 256, true),
      demo: button(L("Probar la demo", "Try the demo"), 164, false),
    };
  mkdirSync(join(img, lang), { recursive: true });
  for (const [name, draw] of Object.entries(drawings))
    for (const [theme, ink] of Object.entries(INKS)) writeFileSync(join(img, lang, `${name}-${theme}.svg`), draw(ink));
}

/* The icons of the parts, in inks that are read on white and on black. */
const { cpu, gpu, ram } = INKS.light,
  others = "#76838f";
mkdirSync(join(img, "icons"), { recursive: true });
for (const [name, color] of Object.entries({
  cpu,
  gpu,
  ram,
  disks: others,
  fans: others,
  board: others,
  psu: others,
  monitor: others,
  outlet: others,
}))
  writeFileSync(
    join(img, "icons", `${name}.svg`),
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="24" height="24" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${icon(name)}</svg>\n`,
  );
writeFileSync(
  join(img, "icons", "wattscope.svg"),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="96" height="96" role="img" aria-label="wattscope"><rect width="48" height="48" rx="11" fill="#18283a"/><path d="M19 13 14.5 22M29 13 33.5 22" stroke="#f5f7f4" stroke-width="4.6" stroke-linecap="round"/><path d="M24 28v7" stroke="#e76624" stroke-width="4.6" stroke-linecap="round"/></svg>\n`,
);
