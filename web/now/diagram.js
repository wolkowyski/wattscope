/* ---------- cables ---------- */
// One strand per part leaves the supply, side by side, and each one turns towards its part.
// Thicker and faster means more power; the square root keeps a 2 W RAM visible next to a 350 W GPU.
const SVG = "http://www.w3.org/2000/svg";
const STRAND_GAP = 3,
  TIP = 9,
  BUNDLE = 48;
const narrow = matchMedia("(max-width: 860px)"),
  upright = matchMedia("(max-width: 1100px)"); // how the diagram stands
const cables = new Map();
let wiring = null; // what drawCables has to draw: { feed, parts }
const cableWidth = (c) => (c.kind === "none" ? 2 : Math.min(12, 2.5 + Math.sqrt(Math.max(c.watts, 0)) * 0.55));

function cable(key) {
  let c = cables.get(key);
  if (!c) {
    const path = (name) => {
      const node = document.createElementNS(SVG, "path");
      node.setAttribute("class", name);
      return node;
    };
    c = {
      group: document.createElementNS(SVG, "g"),
      core: path("core"),
      dots: path("dots"),
      head: path("head"),
      at: cables.size * 7,
    }; // out of step with its neighbour
    c.group.append(c.core, c.dots, c.head);
    $("cables").append(c.group);
    cables.set(key, c);
  }
  return c;
}
/** `w`: how thick. `line` is the path without its arrowhead, whose point is at `x`, `y`. `way`: where it points, 1 for down and -1 for up. */
function layCable(key, part, w, line, x, y, way = 0) {
  const c = cable(key),
    h = w / 2 + 3.5;
  c.kind = part.kind;
  c.speed = 6 + Math.sqrt(Math.max(part.watts ?? 0, 0)) * 3;
  c.group.dataset.kind = part.kind;
  c.group.style.setProperty("--c", `var(${part.kind === "none" ? "--ink-2" : part.color})`);
  c.core.setAttribute("d", line);
  c.dots.setAttribute("d", line);
  c.core.style.strokeWidth = w;
  c.core.style.strokeDashoffset = "";
  c.dots.style.strokeWidth = w * 0.4;
  c.head.setAttribute("d", way ? `M${x} ${y}l${-h} ${-TIP * way}h${2 * h}z` : `M${x} ${y}l${-TIP} ${-h}v${2 * h}z`);
}
/* A rise is seen to travel: from the outlet to the supply, along its strand and to the part, which
   lights up for a moment. Only what stands out: a card that goes up and down all the time does not. */
const RISE = { watts: 10, share: 0.25, rest: 6000 }; // how much over its usual, and the least time between two
const usualOf = new Map();
function watchRises(list) {
  const now = performance.now();
  for (const { key, watts: value } of list) {
    if (value == null) continue;
    const last = usualOf.get(key),
      fresh = !last || now - last.at > 15_000; // the page was away meanwhile
    const rises =
      !fresh && value - last.usual >= Math.max(RISE.watts, last.usual * RISE.share) && now - last.pulsed > RISE.rest;
    usualOf.set(key, {
      at: now,
      usual: fresh || rises ? value : last.usual + (value - last.usual) * 0.2,
      pulsed: rises ? now : (last?.pulsed ?? 0),
    });
    if (rises && goesByItself()) sendPulse(key);
  }
}
function sendPulse(key) {
  const LONG = 30,
    along = (c, delay) => {
      const length = c.core.getTotalLength(),
        node = c.core.cloneNode(),
        ms = 160 + length * 1.1;
      node.setAttribute("class", "pulse");
      Object.assign(node.style, {
        strokeWidth: parseFloat(c.core.style.strokeWidth) + 1,
        strokeDasharray: `${LONG} ${length + LONG}`,
      });
      c.group.append(node);
      node
        .animate([{ strokeDashoffset: LONG }, { strokeDashoffset: -length }], {
          duration: ms,
          delay,
          fill: "both",
          easing: "linear",
        })
        .finished.finally(() => node.remove());
      return delay + ms;
    };
  const feed = cables.get("feed"),
    strand = cables.get(key),
    arrives = along(strand, feed.kind === "none" ? 0 : along(feed, 0) + 140); // what the supply takes
  branches
    .get(key)
    .spot.animate([{ transform: "none" }, { transform: "scale(1.3)", offset: 0.3 }, { transform: "none" }], {
      duration: 700,
      delay: arrives,
      easing: "ease-out",
    });
  scene.flares.set(key, performance.now() + arrives);
}
function drawCables() {
  if (!wiring) return;
  const { feed, parts } = wiring,
    vertical = upright.matches,
    origin = rectOf($("diagram"));
  $("cables").setAttribute("viewBox", `0 0 ${origin.w} ${origin.h}`);
  // With several cards at full work, all of them get thinner to fit in the same bundle.
  const wide = parts.map(cableWidth),
    sum = (list) => list.reduce((a, b) => a + b, 0),
    thin = Math.min(1, BUNDLE / sum(wide)),
    widths = wide.map((w) => w * thin);
  const total = sum(widths) + STRAND_GAP * (parts.length - 1);
  $("out-run").style.setProperty("--run", `${Math.max(40, Math.ceil(total / 8) * 8 + 8) / 16}rem`); // in steps, to keep it still

  const box = (node) => {
    const b = rectOf(node);
    return { l: b.l - origin.l, r: b.r - origin.l, t: b.t - origin.t, b: b.b - origin.t };
  };
  const outlet = box($("src").querySelector("svg")),
    psu = box($("psu-box")),
    run = box($("out-run"));
  const spine = (outlet.l + outlet.r) / 2;
  // Where the bundle leaves the supply: its middle, across the direction of travel.
  const middle = vertical ? Math.max(spine, psu.l + total / 2 + 8) : (run.t + run.b) / 2;
  if (vertical) layCable("feed", feed, cableWidth(feed), `M${spine} ${outlet.b + 2}V${psu.t - TIP}`, spine, psu.t, 1);
  else layCable("feed", feed, cableWidth(feed), `M${outlet.r + 2} ${middle}H${psu.l - TIP}`, psu.l, middle);

  // The monitor hangs from the outlet too, and not from the supply. On a narrow window its figure is enough.
  const { screen } = wiring;
  if (screen && !vertical) {
    const end = box($("screen-box")).b + 6;
    layCable("screen", screen, cableWidth(screen), `M${spine} ${outlet.t - 2}V${end + TIP}`, spine, end, -1);
  }

  // Going down, the first part takes the outer strand on the right, so none cross.
  let edge = vertical ? middle + total / 2 : middle - total / 2;
  const strands = parts.map((part, i) => {
    const at = vertical ? edge - widths[i] / 2 : edge + widths[i] / 2;
    edge += (widths[i] + STRAND_GAP) * (vertical ? -1 : 1);
    const sign = box(branch(part).spot);
    return { part, at, w: widths[i], x: sign.l - 6, y: (sign.t + sign.b) / 2 };
  });
  // The outer strands turn first, so neighbours do not touch where they run steep.
  const turn = (list) => {
    const room = (Math.min(...list.map((k) => k.x)) - TIP - run.r) / 2,
      near = Math.min(1, room / sum(list.map((k) => k.w + STRAND_GAP)));
    list.reduce((from, k) => ((k.from = from), from + (k.w + STRAND_GAP) * near), run.r);
  };
  turn(strands.filter((k) => k.y < k.at));
  turn(strands.filter((k) => k.y >= k.at).reverse());
  for (const { part, at, w, x, y, from } of strands) {
    const end = x - TIP,
      bend = (end - from) / 2;
    layCable(
      part.key,
      part,
      w,
      vertical
        ? `M${at} ${psu.b}V${y - 10}Q${at} ${y} ${at + 10} ${y}H${end}`
        : `M${psu.r} ${at}H${from}C${from + bend} ${at} ${from + bend} ${y} ${end} ${y}`,
      x,
      y,
    );
  }
  const socket = cable("socket");
  socket.kind = "none";
  socket.group.style.setProperty("--c", "var(--ink)");
  socket.head.setAttribute("class", "socket");
  const half = total / 2 + 4;
  socket.head.setAttribute(
    "d",
    vertical
      ? `M${middle - half} ${psu.b - 1}h${2 * half}v6h${-2 * half}z`
      : `M${psu.r - 1} ${middle - half}h6v${2 * half}h-6z`,
  );
  for (const [key, c] of cables) {
    if (
      key === "feed" ||
      key === "socket" ||
      (key === "screen" && screen && !vertical) ||
      parts.some((p) => p.key === key)
    )
      continue;
    c.group.remove();
    cables.delete(key);
  }
}
new ResizeObserver(drawCables).observe($("diagram"));

/* ---------- diagram ---------- */
/** Groups equal names: "SSD NVMe x3, USB". */
function grouped(names) {
  const count = new Map();
  for (const n of names) count.set(n, (count.get(n) ?? 0) + 1);
  return [...count].map(([n, c]) => (c > 1 ? `${n} x${c}` : n)).join(", ");
}
/** Names as people say them: without the legal ones or what the figures already tell. */
const plainCpu = (name) =>
  name
    ?.replace(/\((R|TM)\)/gi, "")
    .replace(/^\d+th Gen /i, "")
    .replace(/\s+(CPU\b.*|@.*|\d+-Core.*|(with|w\/) Radeon.*)$/i, "")
    .replace(/\s+/g, " ")
    .trim();
const plainBoard = (name) =>
  name
    ?.replace(/^ASUSTeK COMPUTER INC\.?/i, "ASUS")
    .replace(/^Micro-Star International Co\.,? ?Ltd\.?/i, "MSI")
    .replace(/\s*\b(Technology|Co\.,? ?Ltd\.?|Inc\.?|Corporation|Corp\.?)(?=\s|,|$)/gi, "")
    .trim();

/** One entry per cable of the tree: the figure, where it comes from in a few words (`origin`) and in full (`note`). */
function parts(s) {
  const none = [null, "none", null];
  const list = [];
  const add = (key, name, color, part = none, model, origin, note, said) => {
    if (part[1] === "meas") {
      origin = part[2] === "NVIDIA" ? L("Medido por NVIDIA", "Measured by NVIDIA") : part[2];
      note = "";
    }
    list.push({
      key,
      sign: key.replace(/\d+$/, ""),
      name,
      color,
      watts: part[0],
      kind: part[1],
      range: part.slice(3),
      model,
      origin,
      note,
      said,
    });
  };

  const guessed = s?.cpu[1] === "est",
    { cpu_w: own } = meta.config;
  add(
    "cpu",
    "CPU",
    "--cpu",
    s?.cpu,
    plainCpu(meta.cpu),
    guessed
      ? L("Estimado por su uso", "Estimated by its usage")
      : L("Windows no lo informa", "Windows does not report it"),
    !guessed
      ? L(
          "Windows no informa su consumo en esta PC. Con sus watts de fábrica se puede estimar: se cargan en Tu PC.",
          "Windows does not report its consumption on this PC. With the watts of its specifications it can be estimated: they are filled in in Your PC.",
        )
      : `${L("Nada lo mide en esta PC: se estima por cuánto trabaja", "Nothing measures it on this PC: it is estimated by how much it works")} ${own ? L(`y los ${own} W que cargaste.`, `and the ${own} W you filled in.`) : L(`y los ${fmtRange(meta.tdp)} de fábrica que sugiere su nombre. Con el dato exacto, que se carga en Tu PC, el margen se achica.`, `and the ${fmtRange(meta.tdp)} that its name suggests. With the exact figure, filled in in Your PC, the margin gets smaller.`)}`,
  );
  meta.gpus.forEach((name, i) => {
    const gpu = s?.gpus[i],
      limit = meta.gpu_needs_limit && !meta.config.gpu_w,
      nap = s?.naps[i];
    if (nap === "off")
      return add(
        `gpu${i}`,
        meta.gpus.length > 1 ? `GPU ${i + 1}` : "GPU",
        "--gpu",
        gpu,
        name,
        L("Apagada por Windows", "Turned off by Windows"),
        L(
          "Windows la apagó porque nadie la usa: así casi no gasta. Se prende sola cuando un programa la necesita.",
          "Windows turned it off because nobody uses it: like that it hardly uses anything. It turns on by itself when a program needs it.",
        ),
      );
    if (nap === "resting")
      return add(
        `gpu${i}`,
        meta.gpus.length > 1 ? `GPU ${i + 1}` : "GPU",
        "--gpu",
        gpu,
        name,
        L("Descansando", "Resting"),
        L(
          "No tiene trabajo, así que se la deja en paz: preguntarle a cada rato no la dejaría apagarse. Los watts son de la última vez que se le preguntó.",
          "It has no work, so it is left alone: asking it all the time would not let it turn off. The watts are from the last time it was asked.",
        ),
      );
    add(
      `gpu${i}`,
      meta.gpus.length > 1 ? `GPU ${i + 1}` : "GPU",
      "--gpu",
      gpu,
      name,
      gpu?.[1] === "est"
        ? L("Estimado con su límite", "Estimated with its limit")
        : limit
          ? L("Cargá su límite en Tu PC", "Fill in its limit in Your PC")
          : L("Su driver no lo informa", "Its driver does not report it"),
      gpu?.[1] === "est"
        ? L(
            "Estimado con el porcentaje que informa Windows y el límite que cargaste.",
            "Estimated with the share that Windows reports and the limit you filled in.",
          )
        : limit
          ? L(
              "Solo informa un porcentaje: cargá su límite en Tu PC.",
              "It only reports a percentage: fill in its limit in Your PC.",
            )
          : L("Su driver no informa el consumo.", "Its driver does not report its consumption."),
    );
  });
  const ddr5 = meta.ram.some((m) => m.kind === "DDR5"),
    kinds = [...new Set(meta.ram.map((m) => m.kind))].join(L(" y ", " and "));
  const size = meta.ram.reduce((sum, m) => sum + m.gb, 0),
    remembered = (s?.memory ?? 0) >= LEARNS;
  add(
    "ram",
    L("Memoria RAM", "RAM"),
    "--ram",
    s?.ram,
    size ? `${size} GB ${kinds}` : null,
    remembered
      ? L("Lo que ya midió HWiNFO", "What HWiNFO already measured")
      : L("Estimado por tipo y tamaño", "Estimated by type and size"),
    `${
      remembered
        ? L(
            `Ahora nadie la mide, así que va lo habitual de tu memoria: sale de ${nf0.format(s.memory)} minutos en que HWiNFO la midió.`,
            `Nobody measures it now, so this is what is usual in your memory: it comes from ${nf0.format(s.memory)} minutes when HWiNFO measured it.`,
          )
        : L("Estimado por tipo y tamaño.", "Estimated by type and size.")
    } ${
      !ddr5
        ? L("Esta memoria no trae medidor.", "This memory has no meter.")
        : s?.hwinfo === "on"
          ? L(
              "HWiNFO no informa el consumo de estos módulos.",
              "HWiNFO does not report the consumption of these modules.",
            )
          : s?.hwinfo === "silent"
            ? HWINFO_SILENT
            : L(
                "Trae medidor propio: abrí HWiNFO con «Shared Memory Support» activado y se mide.",
                "It has its own meter: open HWiNFO with “Shared Memory Support” on and it is measured.",
              )
    }`,
  );
  if (meta.disks.length) {
    add(
      "disks",
      L("Discos", "Disks"),
      "--others",
      s?.disks,
      grouped(meta.disks.map((d) => d.kind)),
      L("Estimado por su actividad", "Estimated by their activity"),
      L("Estimado por su actividad y lo que declaran.", "Estimated by their activity and what they declare."),
    );
  }
  const fans = s ? fanGroups(s) : [],
    count = countFans(fans),
    wired = fanHeaders(fans).filter((g) => g.rpm),
    chains = wired.filter((g) => !g.pump).length;
  const spin = fans.some((f) => f.rpm);
  if (!meta.desktop) {
    // The small ones go with the motherboard. If HWiNFO sees them, at least how fast they spin.
    if (fans.length)
      add(
        "fans",
        L("Ventiladores", "Fans"),
        "--others",
        none,
        L(`${count} en total`, `${count} in total`),
        L("Contados con la placa", "Counted with the board"),
        L(
          "Son chicos y giran mucho más rápido que los de un gabinete, así que su cuenta no sirve para ellos: su consumo va con el de la placa.",
          "They are small and spin much faster than the ones of a case, so the same sums are of no use for them: what they use goes with the board.",
        ),
        L("Con la placa", "With the board"),
      );
  } else
    add(
      "fans",
      meta.config.cooler === "water" ? L("Ventiladores y bomba", "Fans and pump") : L("Ventiladores", "Fans"),
      "--others",
      s?.fans,
      count
        ? `${chains > 1 ? L(`${count} en ${chains} conectores`, `${count} on ${chains} headers`) : L(`${count} en total`, `${count} in total`)}${wired.length > chains ? L(", más la bomba", ", plus the pump") : ""}`
        : L("Sin contar", "Not counted"),
      s?.fans[1] === "none"
        ? L("Sin sensor", "No sensor")
        : spin
          ? L("Estimado por su velocidad", "Estimated by their speed")
          : fans.length
            ? L("A una velocidad normal", "At an ordinary speed")
            : L("Rango para 1 a 6", "Range for 1 to 6"),
      s?.fans[1] === "none"
        ? L("Con HWiNFO abierto se ve a cuánto giran.", "With HWiNFO open you can see how fast they spin.")
        : spin
          ? L("Estimado por su velocidad.", "Estimated by their speed.")
          : fans.length
            ? L(
                "Estimado a una velocidad normal. Con HWiNFO abierto se usa la real.",
                "Estimated at an ordinary speed. With HWiNFO open, the real one is used.",
              )
            : s?.hwinfo === "silent"
              ? L(
                  "Rango para 1 a 6 ventiladores. HWiNFO está abierto, pero no comparte los datos.",
                  "Range for 1 to 6 fans. HWiNFO is open but does not share its data.",
                )
              : L(
                  "Rango para 1 a 6 ventiladores. Poné los tuyos en «Armar», o abrí HWiNFO.",
                  "Range for 1 to 6 fans. Add yours in “Build”, or open HWiNFO.",
                ),
    );
  const screen = meta.portable || meta.form === "aio",
    learned = s?.learned ?? 0,
    away = s?.battery?.[0] != null;
  add(
    "board",
    screen ? L("Pantalla y placa", "Screen and board") : L("Placa madre", "Motherboard"),
    "--others",
    s?.board,
    plainBoard(meta.board),
    ...(!meta.portable
      ? [
          meta.desktop
            ? L("Mediciones publicadas", "Published measurements")
            : meta.form === "aio"
              ? L("Rango para todo en uno", "Range for all-in-ones")
              : L("Rango para mini PC", "Range for mini PCs"),
          meta.form === "aio"
            ? L(
                "Estimado con mediciones publicadas de PC todo en uno, con su pantalla.",
                "Estimated with published measurements of all-in-one PCs, with their screen.",
              )
            : L("Estimado con mediciones publicadas.", "Estimated with published measurements."),
        ]
      : away
        ? [
            L("Por diferencia, con la batería", "By difference, with the battery"),
            L(
              "La batería mide todo lo que usa la notebook: esto es lo que queda al restar las demás partes.",
              "The battery measures all that the laptop uses: this is what is left without the other parts.",
            ),
          ]
        : learned >= LEARNS
          ? [
              L("Aprendido de tu batería", "Learned from your battery"),
              L(
                `Sale de ${nf0.format(learned)} minutos en que tu notebook anduvo a batería, que mide todo: es lo que usaron la pantalla, la placa, el wifi y los ventiladores.`,
                `It comes from ${nf0.format(learned)} minutes of your laptop on its battery, which measures everything: it is what the screen, the board, the wifi and the fans used.`,
              ),
            ]
          : [
              L("Rango para notebooks", "Range for laptops"),
              L(
                `Sirve para cualquier notebook, y por eso es ancho. Usala ${LEARNS - learned} minutos desenchufada y wattscope aprende el de la tuya: la batería mide todo.`,
                `It covers any laptop, and that is why it is wide. Use yours unplugged for ${LEARNS - learned} minutes and wattscope learns its own: the battery measures everything.`,
              ),
            ]),
  );
  return list;
}
const LEARNS = 10; // minutes of measuring before a figure is the one of this PC
const ramName = (m) => L(`${m.kind} de ${m.gb} GB`, `${m.gb} GB ${m.kind}`);

/* ---------- instruments ---------- */
// Every part shows its own units with the same drawing: cores, engines, disks, sensors and fans.
/** One bar per item, `[fraction, label, what it is]`. Without items, `invite` says how to get them. */
function meters(box, invite = "") {
  const cells = [],
    text = el("p", {}, invite);
  return (items) => {
    sync(cells, items.length, () => {
      const c = { bar: el("i"), label: el("small") };
      c.node = el("span", {}, el("b", {}, c.bar), c.label);
      box.append(c.node);
      return c;
    });
    box.classList.toggle("dense", items.length > 8);
    items.forEach(([fraction, label, title], i) => {
      cells[i].bar.style.transform = `scaleY(${Math.min(Math.max(fraction || 0, 0.03), 1).toFixed(3)})`;
      setText(cells[i].label, String(label));
      if (cells[i].node.title !== title) cells[i].node.title = title;
    });
    if (items.length) text.remove();
    else if (!text.parentNode) box.append(text);
  };
}
const ENGINES = {
  "3d": L("Gráficos 3D", "3D graphics"),
  compute: L("Cómputo e IA", "Compute and AI"),
  copy: L("Copia de datos", "Data copy"),
  decode: L("Reproducir video", "Video playback"),
  encode: L("Grabar o transmitir", "Recording or streaming"),
  codec: "Video",
};
let treeRotors = [];
const MINIS = {
  cpu(box) {
    const show = meters(box);
    return (s) => {
      const list = coreList(s),
        graphics = detail?.graphics,
        inside = graphics ? busiest(graphics) : null;
      show([
        ...list.map((c) => [
          (c.use ?? 0) / 100,
          c.label,
          `${c.name}: ${[pct(c.use), c.watts != null && fmtW(c.watts)].filter(Boolean).join(", ")}`,
        ]),
        ...(graphics
          ? [[inside / 100, "GPU", `${L("Gráficos integrados", "Integrated graphics")}: ${pct(inside)}`]]
          : []),
      ]);
    };
  },
  gpu(box, index) {
    const show = meters(box),
      short = {
        "3d": "3D",
        compute: L("IA", "AI"),
        copy: L("Copia", "Copy"),
        decode: "Video",
        encode: L("Graba", "Rec"),
        codec: "Video",
      };
    return (s) => {
      const g = detail?.gpus[index];
      if (g && s.naps[index] !== "off")
        show([
          ...g.engines.map(([kind, use]) => [use / 100, short[kind] ?? kind, `${ENGINES[kind] ?? kind}: ${pct(use)}`]),
          [
            g.vram[0] / g.vram[1],
            "VRAM",
            `${L("Memoria de video", "Video memory")}: ${gb(g.vram[0])} ${L("de", "of")} ${gb(g.vram[1])}`,
          ],
        ]);
    };
  },
  ram(box) {
    const BLOCKS = 16,
      say = el("small");
    let groups = [],
      made = "";
    box.classList.add("blocks");
    return () => {
      const ram = detail?.ram;
      if (!ram) return;
      // A group for each module, as long as its size, if it is known how full each one is.
      const known = ram.fill.length > 1,
        sizes = known ? meta.ram.map((m) => m.gb) : [1],
        all = sizes.reduce((a, b) => a + b, 0);
      if (made !== sizes.join()) {
        made = sizes.join();
        groups = sizes.map((size) =>
          Array.from({ length: Math.max(Math.round((size / all) * BLOCKS), 1) }, () => el("i")),
        );
        box.replaceChildren(
          ...groups.flatMap((group, g) => group.map((i, k) => el("span", { className: g && !k ? "next" : "" }, i))),
          say,
        );
      }
      groups.forEach((group, g) => {
        const share = known ? ram.fill[g][0] : ram.used / ram.total,
          title = known
            ? `${slotName(meta.ram[g], g)}: ${nf1.format(share * sizes[g])} ${L("de", "of")} ${sizes[g]} GB`
            : "";
        group.forEach((node, i) => {
          node.style.transform = `scaleY(${Math.min(Math.max(share * group.length - i, 0), 1).toFixed(2)})`;
          if (node.parentNode.title !== title) node.parentNode.title = title;
        });
      });
      setText(say, L(`${gb(ram.used)} de ${gb(ram.total)} en uso`, `${gb(ram.used)} of ${gb(ram.total)} in use`));
    };
  },
  disks(box) {
    const show = meters(box);
    return (s) =>
      show(
        meta.disks.map((disk, i) => {
          const letter = detail?.disks[i]?.letters.split(/[ ,]/)[0];
          return [
            s.busy[i],
            letter || "–",
            `${disk.name || disk.kind}: ${s.busy[i] == null ? "—" : `${pct(s.busy[i] * 100)} ${L("de actividad", "busy")}`}`,
          ];
        }),
      );
  },
  fans(box) {
    const rotors = [],
      invite = el("p", {}, L("Con HWiNFO abierto se ven girar.", "With HWiNFO open you see them spin."));
    return (s) => {
      const groups = fanHeaders(fanGroups(s))
        .sort((a, b) => b.count - a.count || (b.rpm ?? 0) - (a.rpm ?? 0))
        .slice(0, 5);
      sync(rotors, groups.length, () => {
        const r = { art: shape("0 0 64 64", ROTOR, "rotor"), rpm: el("small"), at: 0 };
        r.blades = r.art.querySelector(".blades");
        r.node = el("span", {}, r.art, r.rpm);
        box.append(r.node);
        return r;
      });
      rotors.forEach((r, i) => {
        const g = groups[i],
          speed = g.rpm ? `${nf0.format(g.rpm)} RPM` : L("velocidad sin datos", "unknown speed");
        r.turns = (g.rpm ?? 0) / 60 / SLOWED;
        setText(r.rpm, g.rpm ? nf0.format(g.rpm) : "–");
        r.art.classList.toggle("pump", g.pump);
        r.node.title = `${g.header || L("Sin conector", "No header")}: ${g.pump ? L("la bomba", "the pump") : L(g.count === 1 ? "un ventilador" : `${g.count} ventiladores`, g.count === 1 ? "one fan" : `${g.count} fans`)}, ${speed}`;
      });
      treeRotors = rotors;
      if (groups.length) invite.remove();
      else box.append(invite);
    };
  },
  board(box) {
    const show = meters(
      box,
      L("Con HWiNFO abierto se ven sus temperaturas.", "With HWiNFO open you see its temperatures."),
    );
    return () =>
      show(
        (detail?.board ?? [])
          .slice(0, 6)
          .map(([name, t]) => [(t - 20) / 80, `${nf0.format(t)}°`, `${name}: ${celsius(t)}`]),
      );
  },
};

const branches = new Map();
function branch(p) {
  let b = branches.get(p.key);
  if (!b) {
    b = {
      spot: icon(p.sign),
      name: el("b"),
      watts: el("span"),
      model: el("p"),
      origin: el("p", { className: "origin" }),
    };
    const mini = el("div", { className: "mini" });
    b.node = el(
      "li",
      { className: "br" },
      b.spot,
      el("p", { className: "br-head" }, b.name, b.watts),
      el("div", { className: "about" }, b.model, b.origin),
      mini,
    );
    b.node.style.setProperty("--c", `var(${p.color})`);
    b.update = MINIS[p.sign](mini, Number(p.key.match(/\d+$/)));
    // Pointing at a part singles out its cable.
    const pick = (on) => () => {
      $("cables").classList.toggle("pick", on);
      cables.get(p.key)?.group.classList.toggle("on", on);
    };
    b.node.addEventListener("pointerenter", pick(true));
    b.node.addEventListener("pointerleave", pick(false));
    b.node.addEventListener("click", () => {
      if (isFolded("inside")) fold("inside", true);
      choosePart(p.key);
      $("inside").scrollIntoView();
    });
    b.node.dataset.key = p.key;
    branches.set(p.key, b);
  }
  return b;
}
function renderTree(s) {
  const list = parts(s),
    tree = $("tree");
  if ([...tree.children].map((n) => n.dataset.key).join() !== list.map((p) => p.key).join()) {
    tree.replaceChildren(...list.map((p) => branch(p).node));
  }
  for (const p of list) {
    const b = branch(p);
    b.node.dataset.kind = p.kind;
    setText(b.name, p.name);
    setText(b.watts, s ? partWatts(p) : "");
    setText(b.model, p.model || L("Modelo sin detectar", "Model not detected"));
    b.origin.hidden = !s;
    setText(b.origin, p.origin);
    if (s) b.update(s);
  }
  return list;
}
/** From the worst to the best that the supply can be doing now. */
const efficiency = (s) => fmtRange(s.efficiency, "%");
const psuTitle = () =>
  !meta.psu
    ? null
    : meta.psu.source !== "tier"
      ? meta.psu.name
      : L(`${meta.psu.name} de ${meta.psu.watts} W`, `${meta.psu.watts} W ${meta.psu.name}`);
function renderPsu(s) {
  const charge = s?.battery,
    title = $("psu-box").querySelector("h3 span");
  setText(
    title,
    charge?.[0] != null ? L("Batería", "Battery") : meta.portable ? L("Cargador", "Charger") : L("Fuente", "Supply"),
  );
  if (charge)
    setText(
      $("psu-model"),
      charge[0] != null
        ? L(`Le queda el ${charge[1]} %`, `${charge[1]} % left`)
        : charge[2]
          ? L(
              `Carga la batería a ${fmtW(charge[2])}. Va por el ${charge[1]} %`,
              `Charging the battery at ${fmtW(charge[2])}. It is at ${charge[1]} %`,
            )
          : L(`Batería al ${charge[1]} %`, `Battery at ${charge[1]} %`),
    );
  else if (meta.psu) setText($("psu-model"), psuTitle());
  else if (!meta.desktop)
    setText($("psu-model"), meta.form === "aio" ? L("La propia", "Its own") : L("Externa", "External"));
  else if (!$("psu-model").firstElementChild)
    $("psu-model").replaceChildren(el("a", { href: "#setup" }, L("Decime cuál es", "Tell me which one it is")));
  const loss = s?.loss,
    load = meta.psu && s?.total?.map((w) => w / meta.psu.watts);
  $("psu-loss").hidden = $("psu-note").hidden = !loss;
  $("load").hidden = $("load-row").hidden = !load;
  if (load) {
    $("load").firstElementChild.style.transform = `scaleX(${Math.min((load[0] + load[1]) / 2, 1).toFixed(3)})`;
    setText(
      $("load-text"),
      `≈ ${fmtRange(
        load.map((k) => k * 100),
        "%",
      )}`,
    );
  }
  setText(
    $("psu-note"),
    !meta.desktop
      ? L("Rango para cargadores", "Range for chargers")
      : !meta.psu
        ? L("Rango para cualquier fuente", "Range for any supply")
        : {
            tier: L("Fuentes de tu certificación", "Supplies of your certification"),
            lab115: L("80 PLUS, a 115\u00a0V", "80 PLUS, at 115\u00a0V"),
            lab230: L("80 PLUS, a 230\u00a0V", "80 PLUS, at 230\u00a0V"),
            datasheet: L("Ficha del fabricante, 230\u00a0V", "Maker's datasheet, 230\u00a0V"),
          }[meta.psu.source],
  );
  if (!loss) return;
  setText($("eff"), `≈ ${efficiency(s)}`);
  setText($("loss"), `≈ ${fmtRange(loss)}`);
}
/** A sentence whose figures, given inside a list, never break in the middle of a line. */
function setLines(node, ...pieces) {
  if (node.textContent !== pieces.flat().join(""))
    node.replaceChildren(...pieces.map((piece) => (Array.isArray(piece) ? el("span", {}, ...piece) : piece)));
}
function renderDiagram(s) {
  const list = renderTree(s);
  renderPsu(s);
  const plugged = s?.plug != null,
    estimate = s?.outlet,
    screens = s?.monitor,
    away = s?.battery?.[0],
    charging = s?.battery?.[2];
  wiring = {
    parts: list,
    feed: {
      kind: plugged ? "meas" : estimate ? "est" : "none",
      color: "--ink",
      watts: s?.plug ?? (estimate && half(estimate) - (screens ? half(screens) : 0)),
    },
    screen: screens && { kind: "est", color: "--ink", watts: half(screens) },
  };
  $("screen-box").hidden = !screens;
  if (screens) setText($("screen-watts"), `≈ ${fmtRange(screens)}`);
  if (!s) return drawCables();
  const anything = s.sum > 0 || away > 0;
  $("no-sensors").hidden = plugged || anything || !!s.total;
  $("diagram").dataset.hero = plugged ? "outlet" : "parts";

  $("ac-fig").hidden = !plugged;
  $("ac-range").hidden = plugged || !estimate;
  $("ac-none").hidden = plugged || !!estimate;
  setText($("ac-none"), away ? L("Desenchufada", "Unplugged") : L("Sin medir", "Not measured"));
  if (plugged) rollTo("ac", s.plug);
  if (estimate) setText($("ac-range"), `≈ ${fmtRange(estimate)}`);
  setText(
    $("ac-note"),
    plugged
      ? s.plug < s.sum * 0.9
        ? L(
            "menos que los sensores: ¿la PC está conectada a ese enchufe?",
            "less than the sensors: is the PC connected to that plug?",
          )
        : L("medidos en el enchufe", "measured at the outlet")
      : s.plug_error
        ? L(`el enchufe inteligente ${s.plug_error}`, `the smart plug ${s.plug_error}`)
        : estimate
          ? `${screens ? L("estimados, con la fuente y el monitor", "estimated, with the supply and the monitor") : meta.portable ? L("estimados, con el cargador incluido", "estimated, with the charger included") : L("estimados, con la fuente incluida", "estimated, with the supply included")}${charging ? L(`, y aparte ${fmtW(charging)} que entran a la batería`, `, and apart from that ${fmtW(charging)} go into the battery`) : ""}`
          : anything && !away
            ? L("es más que lo que ven los sensores", "it is more than the sensors see")
            : "",
  );

  $("dc-fig").hidden = !anything;
  if (anything) rollTo("dc", away ?? s.sum);
  $("dc-none").hidden = anything || !!s.total;
  $("dc-range").hidden = anything || !s.total;
  if (!anything && s.total) setText($("dc-range"), `≈ ${fmtRange(s.total)}`);
  const extra = s.rest ?? (s.total && s.total.map((w) => w - s.sum));
  if (!anything)
    setText(
      $("dc-note"),
      s.total
        ? L("estimados: ningún sensor informa watts", "estimated: no sensor reports watts")
        : L("ningún sensor informa watts", "no sensor reports watts"),
    );
  else if (away)
    setText(
      $("dc-note"),
      L("medidos por la batería, con la pantalla incluida", "measured by the battery, with the screen included"),
    );
  else
    setLines(
      $("dc-note"),
      L("medidos por los sensores", "measured by the sensors"),
      ...(!extra
        ? []
        : plugged
          ? [L(", más ", ", plus "), [fmtRange(extra)], L(" del resto", " of the rest")]
          : [L(", más ", ", plus "), [`≈ ${fmtRange(extra)}`], L(" estimados", " estimated")]),
    );
  drawCables(); // last: it reads where everything ended up
  watchRises(list);
}
