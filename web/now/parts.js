/* ---------- each part from the inside ---------- */
let detail = null; // latest usage and temperatures from the collector
const PART_NAMES = { cpu: L("Procesador", "Processor"), psu: L("Fuente", "Power supply") }; // the rest are as in the diagram
const longName = (p) => PART_NAMES[p.key] ?? p.name.replace("GPU", L("Placa de video", "Video card"));
const tabs = new Map();
let openPart = localStorage.getItem("wattscope.part") ?? "cpu",
  panel = null;

const pct = (v) => (v == null ? "—" : `${nf0.format(v)} %`);
const celsius = (v) => (v == null ? "—" : `${nf0.format(v)} °C`);
const ghz = (mhz) => (mhz == null ? "—" : `${nf2.format(mhz / 1000)} GHz`);
const gb = (mb) => (mb < 1024 ? `${nf0.format(mb)} MB` : `${nf1.format(mb / 1024)} GB`);
const partWatts = (p) =>
  p.said ??
  (p.kind === "none" ? L("Sin sensor", "No sensor") : p.kind === "est" ? `≈ ${fmtRange(p.range)}` : fmtW(p.watts));

/** "P0 CHANNEL A/DIMM 1" or "ChannelA-DIMM1", as the firmware writes it. Both count from 0. */
const slotOf = (module) => module.slot.match(/^(?!Controller).*CHANNEL ?([A-H]).*DIMM ?(\d)/i);
function slotName(module, i) {
  const slot = slotOf(module);
  return slot
    ? `${L("Canal", "Channel")} ${slot[1].toUpperCase()}, DIMM ${slot[2]}`
    : module.slot || `${L("Módulo", "Module")} ${i + 1}`;
}

/** A labelled bar. `set` takes the filled fraction and the text of the value. */
function gauge(label) {
  const bar = el("i"),
    value = el("span"),
    name = el("span", {}, label);
  const node = el("div", { className: "gauge" }, name, el("div", { className: "track" }, bar), value);
  return {
    node,
    set(fraction, text, title = label) {
      bar.style.transform = `scaleX(${Math.min(Math.max(fraction || 0, 0), 1).toFixed(3)})`;
      setText(value, text);
      setText(name, title);
    },
  };
}
/** Keeps as many children as items, reusing the ones that are there. */
function sync(list, count, make) {
  while (list.length > count) list.pop().node.remove();
  while (list.length < count) list.push(make(list.length));
}
function shape(viewBox, markup, name) {
  // `markup` is always one of the constants below, never text from a device.
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", viewBox);
  svg.setAttribute("class", name);
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = markup;
  return svg;
}
/** A fan seen from the front: the frame with its screws, nine swept blades that the ring cuts, and the hub. */
const ROTOR = (() => {
  const N = 9,
    step = (2 * Math.PI) / N,
    at = (r, t) => `${(32 + r * Math.cos(t)).toFixed(2)} ${(32 + r * Math.sin(t)).toFixed(2)}`;
  const lead = `Q${at(18, 0.1)} ${at(26, 0.62)}`,
    wide = step * 0.84;
  const blade = `<path d="M${at(8, 0)}${lead}A26 26 0 0 1 ${at(26, 0.62 + wide)}Q${at(16, 0.02 + wide)} ${at(8, wide)}Z"/><path class="lead" d="M${at(8, 0)}${lead}"/>`;
  const screws = [
    [7, 7],
    [57, 7],
    [7, 57],
    [57, 57],
  ]
    .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.4"/>`)
    .join("");
  return `<rect class="frame" x="1" y="1" width="62" height="62" rx="8"/><g class="screws">${screws}</g><circle class="ring" cx="32" cy="32" r="28"/><g class="blades">${Array.from(
    { length: N },
    (_, i) => `<g transform="rotate(${(i * 360) / N} 32 32)">${blade}</g>`,
  ).join("")}</g><circle class="hub" cx="32" cy="32" r="9.5"/><circle class="cap" cx="32" cy="32" r="5.5"/>`;
})();
const DISK_SHAPES = {
  "SSD NVMe": [
    "0 0 88 24",
    `<path class="card" d="M8 2h76a2 2 0 0 1 2 2v7a2.5 2.5 0 0 0 0 5v4a2 2 0 0 1-2 2H8z"/><path class="pins" d="M2 4h6v16H2z"/><path class="chip" d="M14 6h14v12H14zM33 6h20v12H33zM57 6h20v12H57z"/>`,
  ],
  "SSD SATA": [
    "0 0 88 58",
    `<rect class="card" x="2" y="2" width="84" height="54" rx="4"/><path class="chip" d="M12 12h40v18H12z"/><path class="pins" d="M58 50h20v6H58z"/>`,
  ],
  HDD: [
    "0 0 88 62",
    `<rect class="card" x="2" y="2" width="84" height="58" rx="4"/><circle class="chip" cx="36" cy="31" r="22"/><circle class="card" cx="36" cy="31" r="6"/><path class="arm" d="M76 50 46 34"/>`,
  ],
  eMMC: [
    "0 0 88 58",
    `<rect class="card" x="2" y="2" width="84" height="54" rx="4"/><rect class="chip" x="26" y="12" width="36" height="34" rx="2"/><path class="pins" d="M12 14h6v30h-6zM70 14h6v30h-6z"/>`,
  ],
  SD: [
    "0 0 88 62",
    `<path class="card" d="M24 2h34l10 10v44a4 4 0 0 1-4 4H24a4 4 0 0 1-4-4V6a4 4 0 0 1 4-4z"/><path class="pins" d="M28 7h5v10h-5zM37 7h5v10h-5zM46 7h5v10h-5z"/><path class="chip" d="M27 26h34v26H27z"/>`,
  ],
  USB: [
    "0 0 88 28",
    `<rect class="card" x="24" y="2" width="62" height="24" rx="5"/><path class="pins" d="M2 7h22v14H2z"/><path class="chip" d="M34 9h24v10H34z"/>`,
  ],
};

/** The kinds of cores of the processor, from the fastest. Only some mix more than one: Intel calls them P, E and, the ones that use the least, LP-E. */
function coreKinds() {
  const classes = [...new Set(meta.cores.map(([kind]) => kind))].sort((a, b) => b - a);
  return classes.length < 2 ? new Map() : new Map(classes.map((kind, i) => [kind, ["P", "E", "LP-E"][i] ?? "E"]));
}
/** Every core: `{ label, name, threads, use, watts, temp, slow }`. How much it works, from 0 to 100, is the average of its threads, so that all of them together give the usage of the processor. */
function coreList(s) {
  const threads = detail?.cpu.threads ?? [],
    temps = detail?.cpu.core_temps ?? [],
    kinds = coreKinds(),
    counted = new Map();
  const cores = meta.cores.length ? meta.cores : threads.map((_, i) => [0, [i]]),
    watts = s.cores.length === cores.length ? s.cores : [];
  return cores.map(([kind, own], i) => {
    const sign = kinds.get(kind) ?? "",
      n = (counted.get(sign) ?? 0) + 1,
      mine = own.map((k) => [k, ...(threads[k] ?? [])]).filter(([, use]) => use != null);
    counted.set(sign, n);
    return {
      label: `${sign}${n}`,
      name: `${L("Núcleo", "Core")} ${sign}${n}`,
      threads: mine,
      use: mine.length ? mine.reduce((sum, [, use]) => sum + Math.min(use, 100), 0) / mine.length : null,
      watts: watts[i],
      temp: temps.length === cores.length ? temps[i] : null,
      slow: !!sign && sign !== "P",
    };
  });
}

/** Why it is known how full each module is, or why not. */
function fillNote({ fill, nodes }) {
  const sizes = new Set(meta.ram.map((m) => m.gb));
  if (nodes.length > 1)
    return !fill.length
      ? L(
          `Windows ve ${nodes.length} nodos NUMA, pero no coinciden con tus módulos.`,
          `Windows sees ${nodes.length} NUMA nodes, but they do not match your modules.`,
        )
      : `${L("Tu BIOS separa la memoria en nodos NUMA, así que Windows sabe cuánto hay en cada módulo: llena primero uno y después el otro.", "Your BIOS splits the memory in NUMA nodes, so Windows knows how much there is in each module: it fills up one first and then the other.")}${sizes.size === 1 ? ` ${L("Como son iguales, no se sabe qué nodo es cuál: van en orden.", "As they are equal, nobody knows which node is which: they go in order.")}` : ""}`;
  if (meta.ram.length < 2) return "";
  return fill.length
    ? L(
        "Con módulos iguales en dos canales, el procesador reparte los datos en pedacitos entre todos: por eso siempre están igual de llenos.",
        "With equal modules on two channels, the processor deals the data out in small pieces among all of them: that is why they are always equally full.",
      )
    : L(
        "No se puede saber cuánto hay en cada módulo: el procesador los ve como una sola memoria.",
        "It cannot be known how much there is in each module: the processor sees them as a single memory.",
      );
}

/* Each builder draws its part once and returns the function that puts the readings in it. */
const PANELS = {
  cpu(stage) {
    const die = el("div", { className: "die" }),
      cells = [],
      inside = gauge(L("Gráficos integrados", "Integrated graphics"));
    stage.append(die, inside.node);
    const lane = (parent) => () => {
      const t = { bar: el("i") };
      t.node = el("div", { className: "lane" }, t.bar);
      parent.append(t.node);
      return t;
    };
    return (s) => {
      const cpu = detail?.cpu,
        list = coreList(s),
        graphics = detail?.graphics,
        kinds = [...new Set(coreKinds().values())],
        measured = list.some((c) => c.watts != null);
      die.classList.toggle("dense", list.length > 12);
      sync(cells, list.length, () => {
        const c = {
          fill: el("i", { className: "fill" }),
          title: el("span"),
          main: el("b"),
          rest: el("span"),
          lanes: el("div", { className: "lanes" }),
          threads: [],
        };
        c.node = el(
          "div",
          { className: "core" },
          c.fill,
          c.lanes,
          el("div", { className: "core-text" }, c.title, c.main, c.rest),
        );
        die.append(c.node);
        return c;
      });
      cells.forEach((c, i) => {
        const { label, name, threads, use, watts, temp, slow } = list[i];
        c.fill.style.transform = `scaleY(${((use ?? 0) / 100).toFixed(3)})`;
        c.node.classList.toggle("slow", slow);
        setText(c.title, list.length > 12 ? label : name);
        setText(c.main, watts != null ? fmtW(watts) : pct(use));
        setText(c.rest, [watts != null && pct(use), temp != null && celsius(temp)].filter(Boolean).join(", "));
        sync(c.threads, threads.length, lane(c.lanes));
        c.threads.forEach((t, k) => {
          t.bar.style.transform = `scaleY(${Math.min(threads[k][1] / 100, 1).toFixed(2)})`;
        });
        c.node.title = threads
          .map(
            ([k, use, mhz]) =>
              `${L("Hilo", "Thread")} ${k + 1}: ${pct(use)}${mhz ? ` ${L("a", "at")} ${ghz(mhz)}` : ""}`,
          )
          .join("\n");
      });
      inside.node.hidden = !graphics;
      if (graphics)
        inside.set(
          busiest(graphics) / 100,
          [
            pct(busiest(graphics)),
            s.graphics != null && fmtW(s.graphics),
            graphics.shared[0] >= 1 && `${gb(graphics.shared[0])} ${L("de RAM", "of RAM")}`,
          ]
            .filter(Boolean)
            .join(", "),
        );
      return {
        title: meta.cpu,
        facts: [
          [L("Uso", "Usage"), pct(cpu?.use)],
          [L("Frecuencia", "Clock"), ghz(cpu?.mhz)],
          [L("Temperatura", "Temperature"), celsius(cpu?.temp)],
        ],
        note: [
          s.cpu[1] === "est" && parts(s)[0].note,
          `${L("Cada bloque es un núcleo: se llena según cuánto trabaja, de 0 a 100 %. Las barras finas son sus hilos.", "Each block is a core: it fills up with how much it works, from 0 to 100 %. The thin bars are its threads.")}${measured ? "" : L(" Este procesador no informa los watts de cada uno.", " This processor does not report the watts of each one.")}`,
          kinds.length > 1 &&
            L(
              "Los P son los rápidos, para lo pesado, y los E los eficientes, que llevan lo de fondo con menos energía.",
              "The P ones are the fast ones, for the heavy work, and the E ones the efficient ones, which carry the background with less energy.",
            ) +
              (kinds.length > 2
                ? L(" Los LP-E son los que menos usan de todos.", " The LP-E ones use the least of all.")
                : ""),
          graphics &&
            L(
              `Sus gráficos son ${plainCpu(meta.graphics)}${s.graphics != null ? ". Lo que usan ya está en el total del procesador." : ": usan parte de los watts del procesador, sin decir cuántos."}`,
              `Its graphics are ${plainCpu(meta.graphics)}${s.graphics != null ? ". What they use is already in the total of the processor." : ": they use a part of the watts of the processor, without telling how many."}`,
            ),
          cpu &&
            cpu.temp == null &&
            L(
              "La temperatura aparece con HWiNFO abierto: Windows no da la del procesador.",
              "The temperature shows with HWiNFO open: Windows does not give the one of the processor.",
            ),
        ],
      };
    };
  },

  gpu(stage, index) {
    const engines = el("div", { className: "gauges" }),
      gauges = [],
      memory = el("div", { className: "vram" }),
      blocks = [];
    const vram = el("p", { className: "stage-label" }),
      shared = gauge(L("Memoria compartida", "Shared memory")),
      limit = gauge(L("Límite de consumo", "Power limit"));
    stage.append(el("div", { className: "split" }, engines, el("div", {}, vram, memory, shared.node, limit.node)));
    return (s, part) => {
      const g = detail?.gpus[index];
      const list = g?.engines ?? [];
      sync(gauges, list.length, () => {
        const one = gauge("");
        engines.append(one.node);
        return one;
      });
      list.forEach(([kind, use], i) => gauges[i].set(use / 100, pct(use), ENGINES[kind] ?? kind));
      const total = g ? Math.max(1, Math.round(g.vram[1] / 1024)) : 0;
      const step = Math.max(1, Math.ceil(total / 24)); // GB per block
      sync(blocks, Math.ceil(total / step), () => {
        const b = { node: el("i") };
        b.fill = el("b");
        b.node.append(b.fill);
        memory.append(b.node);
        return b;
      });
      blocks.forEach((b, i) => {
        const filled = Math.min(Math.max(g.vram[0] / 1024 / step - i, 0), 1);
        b.fill.style.transform = `scaleY(${filled.toFixed(2)})`;
      });
      setText(
        vram,
        gone
          ? L("Memoria de video", "Video memory")
          : g
            ? L(
                `Memoria de video: ${gb(g.vram[0])} de ${gb(g.vram[1])}`,
                `Video memory: ${gb(g.vram[0])} of ${gb(g.vram[1])}`,
              )
            : "",
      );
      shared.node.hidden = !g;
      if (g) shared.set(g.shared[0] / g.shared[1], gb(g.shared[0]));
      limit.node.hidden = !g?.limit || part.watts == null;
      if (g?.limit)
        limit.set(part.watts / g.limit, `${nf0.format(part.watts)} ${L("de", "of")} ${nf0.format(g.limit)} W`);
      const { maker, watts: factory } = meta.cards?.[index] ?? {};
      const nap = s.naps[index];
      return {
        title: maker ? `${meta.gpus[index]}, ${L("de", "by")} ${maker}` : meta.gpus[index],
        facts: [
          [L("Temperatura", "Temperature"), celsius(g?.temp)],
          [L("Frecuencia", "Clock"), g?.mhz ? `${nf0.format(g.mhz)} MHz` : "—"],
          g?.rpm && [L("Ventiladores", "Fans"), `${nf0.format(g.rpm)} RPM`],
          g?.limit && [L("Le queda", "Room to spare"), `${nf0.format(Math.max(g.limit - (part.watts ?? 0), 0))} W`],
          g?.hot && [L("Punto más caliente", "Hot spot"), celsius(g.hot)],
          g?.mem_temp && [L("Memoria de video", "Video memory"), celsius(g.mem_temp)],
        ],
        note: [
          part.note,
          g?.limit &&
            factory &&
            Math.round(g.limit) !== factory &&
            L(
              `Salió de fábrica con un límite de ${nf0.format(factory)} W y ahora tiene ${nf0.format(g.limit)} W.`,
              `It came with a limit of ${nf0.format(factory)} W and now it has ${nf0.format(g.limit)} W.`,
            ),
          g?.brake === "heat" &&
            L(
              "Ahora la frena la temperatura: con mejor refrigeración rendiría más.",
              "Right now the temperature holds it back: with better cooling it would do more.",
            ),
          g?.brake === "power" &&
            L(
              "Ahora la frena su límite de consumo, que es lo normal cuando trabaja a fondo.",
              "Right now its power limit holds it back, which is usual at full work.",
            ),
          L(
            `Cada bloque es ${step} GB de memoria. La compartida es RAM común que la placa toma prestada.`,
            `Each block is ${step} GB of memory. The shared one is ordinary RAM that the card borrows.`,
          ),
          nap === "awake" &&
            L(
              "Las placas no informan el uso de cada núcleo, sino el de cada motor.",
              "Cards do not report the usage of each core, but of each engine.",
            ),
        ],
      };
    };
  },

  ram(stage) {
    const use = gauge(L("En uso", "In use")),
      sticks = el("div", { className: "sticks" }),
      modules = [];
    stage.append(use.node, sticks);
    return (s, part) => {
      const ram = detail?.ram;
      if (ram) use.set(ram.used / ram.total, `${gb(ram.used)} ${L("de", "of")} ${gb(ram.total)}`);
      sync(modules, meta.ram.length, (i) => {
        const m = { text: el("span"), full: el("span"), node: null },
          info = meta.ram[i];
        m.chips = Array.from({ length: 8 }, () => el("b"));
        const chips = el("div", { className: "chips" }, ...m.chips.map((fill) => el("i", {}, fill)));
        m.node = el(
          "div",
          { className: "stick" },
          chips,
          el(
            "p",
            {},
            el("b", {}, slotName(info, i)),
            m.full,
            m.text,
            el(
              "span",
              { className: "dim" },
              [ramName(info), info.speed && `${info.speed} MT/s`, info.part].filter(Boolean).join(", "),
            ),
          ),
        );
        sticks.append(m.node);
        return m;
      });
      modules.forEach((m, i) => {
        const [watts, temp] = ram?.modules[i] ?? [],
          [share, node] = ram?.fill[i] ?? [],
          size = meta.ram[i].gb;
        m.chips.forEach((chip, k) => {
          chip.style.transform = `scaleX(${Math.min(Math.max((share ?? 0) * 8 - k, 0), 1).toFixed(2)})`;
        });
        setText(m.text, [watts != null && fmtW(watts), temp != null && celsius(temp)].filter(Boolean).join(", "));
        setText(
          m.full,
          share == null
            ? ""
            : `${node == null ? "" : `${L("Nodo", "Node")} ${node}: `}${nf1.format(share * size)} ${L("de", "of")} ${size} GB (${pct(share * 100)})`,
        );
      });
      return {
        title: grouped(meta.ram.map(ramName)),
        facts: [
          [L("Uso", "Usage"), ram ? pct((ram.used / ram.total) * 100) : "—"],
          ram?.nodes.length > 1 && [L("Nodos NUMA", "NUMA nodes"), String(ram.nodes.length)],
        ],
        note: [
          part.kind === "meas"
            ? L("Cada módulo DDR5 mide los watts que usa.", "Each DDR5 module measures the watts it uses.")
            : part.note,
          ram && fillNote(ram),
        ],
      };
    };
  },

  disks(stage) {
    const rows = [];
    const list = el("div", { className: "drives" });
    stage.append(list);
    return (s) => {
      sync(rows, meta.disks.length, () => {
        const r = {
          art: el("div", { className: "art" }),
          name: el("b"),
          kind: el("span", { className: "dim" }),
          busy: gauge(L("Actividad", "Activity")),
          rate: el("span"),
          temp: el("span"),
          drawn: null,
        };
        r.node = el("div", { className: "drive" }, r.art, el("div", {}, r.name, r.kind), r.busy.node, r.rate, r.temp);
        list.append(r.node);
        return r;
      });
      rows.forEach((r, i) => {
        const disk = meta.disks[i],
          d = detail?.disks[i];
        if (r.drawn !== disk.kind) {
          r.drawn = disk.kind;
          r.art.replaceChildren(shape(...(DISK_SHAPES[disk.kind] ?? DISK_SHAPES.eMMC), "disk")); // a UFS is a chip too
        }
        setText(r.name, disk.name || L("Disco", "Disk"));
        setText(r.kind, [disk.kind, d?.letters].filter(Boolean).join(" "));
        r.busy.set(s.busy[i], pct(s.busy[i] == null ? null : s.busy[i] * 100));
        setText(
          r.rate,
          d?.read == null
            ? ""
            : d.read + d.write < 0.05
              ? L("Sin mover datos", "Not moving data")
              : L(
                  `Lee ${nf1.format(d.read)} MB/s y escribe ${nf1.format(d.write)} MB/s`,
                  `Reads ${nf1.format(d.read)} MB/s and writes ${nf1.format(d.write)} MB/s`,
                ),
        );
        setText(r.temp, d?.temp == null ? "" : celsius(d.temp));
        r.node.classList.toggle("working", s.busy[i] > 0.02);
      });
      return {
        title: grouped(meta.disks.map((d) => d.kind)),
        facts: [],
        note: [
          L(
            "Ningún disco mide lo que usa. El rango sale de lo que cada NVMe declara para dormir y para trabajar a pleno, según cuánto trabaja ahora; para el resto, de fichas y mediciones publicadas.",
            "No disk measures what it uses. The range comes from what each NVMe declares asleep and at full work, according to how much it works now; for the rest, from datasheets and published measurements.",
          ),
        ],
      };
    };
  },

  fans(stage) {
    const list = el("div", { className: "rotors" }),
      rotors = [],
      empty = el("p", { className: "stage-label" });
    stage.append(empty, list);
    return (s, part) => {
      const groups = fanGroups(s),
        count = countFans(groups),
        own = fanHeaders(groups),
        headers = own.filter((g) => g.rpm && !g.pump).length;
      sync(rotors, own.length, () => {
        const r = {
          art: shape("0 0 64 64", ROTOR, "rotor"),
          name: el("b"),
          where: el("span"),
          rpm: el("span", { className: "dim" }),
          at: 0,
        };
        r.blades = r.art.querySelector(".blades");
        r.node = el("div", {}, r.art, r.name, r.where, r.rpm);
        list.append(r.node);
        return r;
      });
      rotors.forEach((r, i) => {
        const g = own[i];
        setText(r.name, g.header || L("Sin conector", "No header"));
        setText(
          r.where,
          !meta.desktop
            ? ""
            : g.pump
              ? L("Bomba", "Pump")
              : g.said
                ? g.places.join(", ")
                : L("Uno al menos: falta decir dónde va", "One at least: its place is missing"),
        );
        setText(r.rpm, g.rpm ? `${nf0.format(g.rpm)} RPM` : L("Velocidad sin datos", "Unknown speed"));
        r.turns = (g.rpm ?? 0) / 60 / SLOWED;
      });
      spinning = rotors;
      setText(empty, groups.length ? "" : part.note);
      return {
        title: !groups.length
          ? L("Windows no los ve", "Windows does not see them")
          : !headers
            ? L(`${count} ventiladores`, `${count} fans`)
            : headers === 1
              ? L(`${count} en un conector`, `${count} on one header`)
              : L(`${count} ventiladores en ${headers} conectores`, `${count} fans on ${headers} headers`),
        facts: [],
        note: [
          !meta.desktop && part.note,
          ...(!meta.desktop
            ? []
            : [
                !meta.config.fans &&
                  headers > 0 &&
                  L(
                    "Se cuenta uno por conector: si tenés varios en cadena, ponelos en «Armar».",
                    "One per header is counted: if you have several in a chain, add them in “Build”.",
                  ),
                L(
                  "El consumo de un ventilador crece con el cubo de su velocidad. El rango cubre las fichas de modelos comunes de 120 y 140 mm, y las luces según su color.",
                  "The consumption of a fan grows with the cube of its speed. The range covers the datasheets of common 120 and 140 mm models, and the lights by their colour.",
                ),
                !remote &&
                  !groups.some((g) => g.label?.some(Boolean)) &&
                  L(
                    "Para achicarlo, copiá en «Armar» lo que dice la etiqueta de los tuyos.",
                    "To make it smaller, copy in “Build” what the label of yours says.",
                  ),
              ]),
        ],
      };
    };
  },

  board(stage) {
    const [devices, most] = meta.usb ?? [0, 0],
      list = el("div", { className: "gauges" }),
      points = [],
      empty = el("p", { className: "stage-label" });
    stage.append(empty, list);
    return (s, part) => {
      const temps = detail?.board ?? [];
      sync(points, temps.length, () => {
        const g = gauge("");
        list.append(g.node);
        return g;
      });
      temps.forEach(([name, t], i) => points[i].set((t - 20) / 80, celsius(t), name));
      setText(
        empty,
        temps.length
          ? L("Temperaturas, en una escala de 20 a 100 °C", "Temperatures, on a scale from 20 to 100 °C")
          : L("Con HWiNFO abierto se ven sus temperaturas.", "With HWiNFO open you can see its temperatures."),
      );
      return {
        title: meta.board,
        facts: [],
        note: [
          part.kind === "none" || !meta.desktop
            ? part.note
            : L(
                "Ninguna placa informa lo que usa. El rango sale de mediciones publicadas de placas de escritorio (red, sonido, luces y chipset), más lo que pierde al alimentar al procesador.",
                "No motherboard reports what it uses. The range comes from published measurements of desktop boards (network, sound, lights and chipset), plus what it loses while feeding the processor.",
              ),
          meta.config.strips === "on" &&
            meta.config.lights !== "off" &&
            L(
              "Suma las tiras de luces que pusiste, según lo que declaran las de 5 V por metro.",
              "It adds the light strips that you put, by what 5 V ones declare for each metre.",
            ),
          !meta.portable &&
            devices > 0 &&
            L(
              `Suma lo que alimentan sus puertos USB: ${nf0.format(devices)} ${devices === 1 ? "aparato" : "aparatos"}, ≈ ${fmtRange([most / 10, most])}. Cada uno declara lo más que puede usar, y casi siempre usa menos.`,
              `It adds what its USB ports feed: ${nf0.format(devices)} ${devices === 1 ? "device" : "devices"}, ≈ ${fmtRange([most / 10, most])}. Each one declares the most that it can use, and it almost always uses less.`,
            ),
        ],
      };
    };
  },

  psu(stage) {
    const root = el("div", { className: "curve" }),
      say = el("p", { className: "stage-label" }),
      invite = el(
        "p",
        {},
        el("a", { href: "#setup" }, L("Elegí tu fuente", "Choose your supply")),
        L(" y acá se ve a qué carga rinde mejor.", " and here you will see at which load it is most efficient."),
      );
    const chart = svg("svg", { role: "img" });
    root.append(chart, say, invite);
    stage.append(root);
    let pointed = null; // load under the pointer, as a fraction
    const pad = { l: 44, r: 12, t: 10, b: 26 };
    chart.addEventListener("pointermove", (e) => {
      const r = rectOf(chart);
      pointed = Math.min(Math.max((e.clientX / U - r.l - pad.l) / (r.w - pad.l - pad.r), 0), 1);
      update(samples.at(-1));
    });
    chart.addEventListener("pointerleave", () => {
      pointed = null;
      update(samples.at(-1));
    });
    return update;
    function update(s) {
      if (!s) return null; // the pointer is over it while the connection comes back
      const psu = meta.psu,
        load = psu && s.total,
        W = stage.clientWidth / U,
        H = 220;
      chart.setAttribute("viewBox", `0 0 ${W} ${H}`);
      invite.hidden = !!psu || !meta.desktop;
      chart.style.display = psu ? "" : "none";
      if (psu) {
        const floor = Math.floor(Math.min(...psu.curve.map((p) => p[1])) * 10) * 10; // the axis starts at a round 10 %
        const x = (w) => pad.l + (w / psu.watts) * (W - pad.l - pad.r),
          y = (e) => pad.t + (((1 - e) * 100) / (100 - floor)) * (H - pad.t - pad.b);
        const line = (points) => points.map(([w, e]) => `${x(w).toFixed(1)} ${y(e).toFixed(1)}`).join("L");
        const lows = psu.curve.map(([w, lo]) => [w, lo]),
          highs = psu.curve.map(([w, , hi]) => [w, hi]);
        const ticks = [],
          step = W < 480 ? 0.5 : 0.25;
        for (let e = floor; e <= 100; e += 10)
          ticks.push(
            svg("path", { class: "line", d: `M${pad.l} ${y(e / 100)}H${W - pad.r}` }),
            svg("text", { x: pad.l - 8, y: y(e / 100) + 4, "text-anchor": "end" }, `${e} %`),
          );
        for (let k = 0; k <= 1; k += step)
          ticks.push(
            svg(
              "text",
              { x: x(k * psu.watts), y: H - 6, "text-anchor": k === 0 ? "start" : k === 1 ? "end" : "middle" },
              `${nf0.format(k * psu.watts)} W`,
            ),
          );
        const now = load
          ? [
              svg("rect", {
                class: "now",
                x: x(s.total[0]),
                y: pad.t,
                width: Math.max(2, x(s.total[1]) - x(s.total[0])),
                height: H - pad.t - pad.b,
              }),
            ]
          : [];
        const at =
          pointed == null
            ? null
            : psu.curve.reduce((a, b) =>
                Math.abs(b[0] - pointed * psu.watts) < Math.abs(a[0] - pointed * psu.watts) ? b : a,
              );
        if (at) now.push(svg("path", { class: "at", d: `M${x(at[0])} ${pad.t}V${H - pad.b}` }));
        chart.replaceChildren(
          ...ticks,
          ...now,
          svg("path", { class: "band", d: `M${line(lows)}L${line(highs.reverse())}Z` }),
          svg("path", { class: "middle", d: `M${line(psu.curve.map(([w, lo, hi]) => [w, (lo + hi) / 2]))}` }),
        );
        const [w, lo, hi] = at ?? psu.curve.reduce((a, b) => (b[1] + b[2] > a[1] + a[2] ? b : a));
        const rate = fmtRange([lo * 100, hi * 100], "%");
        setText(
          say,
          at
            ? L(
                `Entregando ${nf0.format(w)} W rinde ${rate}.`,
                `Delivering ${nf0.format(w)} W, it is ${rate} efficient.`,
              )
            : L(
                `Rinde mejor cerca de ${nf0.format(w)} W: ${rate}.`,
                `It is most efficient around ${nf0.format(w)} W: ${rate}.`,
              ) + (load ? L(" La franja clara es tu carga de ahora.", " The light band is your load right now.") : ""),
        );
        chart.setAttribute(
          "aria-label",
          `${L("Eficiencia de la fuente según la carga.", "Efficiency of the supply by load.")} ${say.textContent}`,
        );
      } else setText(say, "");
      return {
        title:
          psuTitle() ??
          (meta.portable
            ? L("Cargador externo", "External charger")
            : meta.desktop
              ? L("Modelo sin elegir", "Model not chosen")
              : L("Fuente propia de la PC", "The supply of the PC")),
        first: L("En calor", "As heat"),
        facts: [
          load && [L("Entrega", "Delivers"), `≈ ${fmtRange(s.total)}`],
          load && [
            L("Carga", "Load"),
            `≈ ${fmtRange(
              s.total.map((w) => (w / psu.watts) * 100),
              "%",
            )}`,
          ],
          s.loss && [L("Rinde", "Efficiency"), `≈ ${efficiency(s)}`],
        ],
        note: [
          !meta.desktop && s.loss
            ? L(
                "Ningún cargador mide lo que pierde. El rango va de lo mínimo que les pide la ley, un 85 %, a lo que rinden los mejores, un 94 %.",
                "No charger measures what it loses. The range goes from the least that the law asks for, 85 %, to what the best ones do, 94 %.",
              )
            : s.loss
              ? L(
                  "Una fuente no mide lo que pierde: sale de su eficiencia a esta carga. Por debajo del 10 % de su potencia, todas rinden bastante peor.",
                  "A supply does not measure what it loses: it comes from its efficiency at this load. Below 10 % of their power, all of them are much less efficient.",
                )
              : s.battery?.[0] != null
                ? L(
                    "Con la notebook a batería, el cargador no hace nada.",
                    "With the laptop on its battery, the charger does nothing.",
                  )
                : L(
                    "Hace falta saber cuánto usan las demás partes para estimar lo que pierde la fuente.",
                    "To estimate what the supply loses, the consumption of the other parts has to be known.",
                  ),
        ],
      };
    }
  },
};
let spinning = []; // rotors of the panel, moved by the shared clock
const SLOWED = 25; // the real speed is a blur: this much slower still tells who is faster

/** The details of a part, below the drawing. */
function openPanel(key) {
  openPart = key;
  localStorage.setItem("wattscope.part", key);
  panel = null;
  spinning = [];
  render();
}
function renderParts(s) {
  if (!s) return;
  const loss = s.loss,
    sides = [...$("tabs").children];
  const list = [
    ...parts(s),
    {
      key: "psu",
      sign: "psu",
      name: PART_NAMES.psu,
      color: "--others",
      kind: loss ? "est" : "none",
      range: loss,
      note: "",
    },
  ];
  buildScene(s);
  const layout = `${list.map((p) => p.key)} ${scene.layout.sides.join(" ")}`;
  if (layout !== tabs.layout) {
    tabs.layout = layout;
    tabs.clear();
    for (const p of list) {
      const t = {
        name: el("span"),
        watts: el("span", { className: "w" }),
        extra: el("span", { className: "dim" }),
        color: p.color,
      };
      t.node = el(
        "button",
        { type: "button", id: `tab-${p.key}` },
        el("b", {}, icon(p.sign), t.name),
        t.watts,
        t.extra,
      );
      t.node.dataset.part = p.key;
      t.node.setAttribute("role", "tab");
      t.node.setAttribute("aria-controls", "panel");
      t.node.style.setProperty("--c", `var(${p.color})`);
      t.node.addEventListener("click", () => choosePart(p.key));
      for (const [type, key] of [
        ["pointerenter", p.key],
        ["pointerleave", null],
        ["focus", p.key],
        ["blur", null],
      ])
        t.node.addEventListener(type, () => point(key));
      tabs.set(p.key, t);
    }
    // In the order they are seen, so the arrow keys follow it: the one that suited the lines last time, or the usual one.
    const saved = JSON.parse(localStorage.getItem("wattscope.names") ?? "{}"),
      kept = saved.from === usualSides() ? saved.order : [[], []],
      usual = scene.layout.sides.map((side) =>
        side.flatMap((kind) => list.filter((p) => signOf(p.key) === kind)).map((p) => p.key),
      );
    const order = kept.flat().sort().join() === usual.flat().sort().join() ? kept : usual;
    sides.forEach((side, i) => side.replaceChildren(...order[i].map((key) => tabs.get(key).node)));
  }
  const part = list.find((p) => p.key === openPart) ?? list[0];
  openPart = part.key;
  const hottest = (temps) => {
    const known = temps.filter((t) => t != null);
    return known.length > 0 && celsius(Math.max(...known));
  };
  const extras = {
    cpu: () => [pct(detail.cpu.use), hottest([detail.cpu.temp])],
    ram: () => [pct((detail.ram.used / detail.ram.total) * 100), hottest(detail.ram.modules.map((m) => m[1]))],
    disks: () => [
      `${pct(Math.max(0, ...s.busy) * 100)} ${L("de actividad", "busy")}`,
      hottest(detail.disks.map((d) => d.temp)),
    ],
    fans: () => [s.rpm.length > 0 && `${L("Hasta", "Up to")} ${nf0.format(Math.max(...s.rpm.map((r) => r[1])))} RPM`],
    board: () => [hottest(detail.board.map((b) => b[1]))],
    psu: () => [loss && L(`en calor, rinde ≈ ${efficiency(s)}`, `as heat, ≈ ${efficiency(s)} efficient`)],
    gpu: (i) => {
      const g = detail.gpus[i];
      if (s.naps[i] === "off") return [L("apagada", "off")];
      return g ? [pct(busiest(g)), hottest([g.temp])] : [];
    },
  };
  for (const p of list) {
    const t = tabs.get(p.key),
      selected = p === part,
      gpu = p.key.match(/^gpu(\d+)$/);
    t.kind = p.kind;
    t.node.setAttribute("aria-selected", selected);
    t.node.tabIndex = selected ? 0 : -1;
    setText(t.name, p.key === "psu" && meta.portable ? L("Cargador", "Charger") : longName(p));
    setText(t.watts, partWatts(p));
    setText(t.extra, detail ? (gpu ? extras.gpu(gpu[1]) : extras[p.key]()).filter(Boolean).join(", ") : "");
  }
  renderScene(s);
  if (panel?.key !== part.key) {
    const stage = $("stage"),
      gpu = part.key.match(/^gpu(\d+)$/);
    stage.replaceChildren();
    stage.style.setProperty("--c", `var(${part.color})`);
    $("panel").setAttribute("aria-labelledby", `tab-${part.key}`);
    panel = { key: part.key, update: gpu ? PANELS.gpu(stage, Number(gpu[1])) : PANELS[part.key](stage) };
    if (!reducedMotion.matches)
      stage.animate(
        [
          { opacity: 0, transform: "translateY(8px)" },
          { opacity: 1, transform: "none" },
        ],
        { duration: 220, easing: "ease-out" },
      );
  }
  const { title, first = L("Consumo", "Power"), facts, note } = panel.update(s, part);
  setText($("panel-title"), title || L("Modelo sin detectar", "Model not detected"));
  const record = recordOf(part.key)
    .map(([text]) => text)
    .filter(Boolean)
    .join(L(" y ", " and "));
  const rows = [
    [first, partWatts(part)],
    ...facts.filter(Boolean),
    ...(record ? [[L("Máximo", "Highest"), record, true]] : []),
  ];
  const list2 = $("facts");
  if (list2.children.length !== rows.length)
    list2.replaceChildren(...rows.map(() => el("div", {}, el("dt"), el("dd"))));
  rows.forEach(([name, value, kept = false], i) => {
    const [title2, figure] = list2.children[i].children;
    setText(title2, name);
    setText(figure, value);
    figure.toggleAttribute("data-kept", kept);
  });
  setText($("panel-note"), note.filter(Boolean).join(" "));
  renderLesson();
}
$("tabs").addEventListener("keydown", (e) => {
  const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
  if (!step) return;
  e.preventDefault();
  const keys = [...$("tabs").querySelectorAll("button")].map((node) => node.dataset.part);
  openPanel(keys[(keys.indexOf(openPart) + step + keys.length) % keys.length]);
  tabs.get(openPart).node.focus();
});

/* ---------- fans ---------- */
const WHERE = {
  front: L("adelante", "at the front"),
  rear: L("atrás", "at the rear"),
  top: L("arriba", "on top"),
  bottom: L("abajo", "at the bottom"),
  side: L("al costado de la placa", "beside the motherboard"),
  cooler: L("en el cooler", "on the cooler"),
  pump: L("es la bomba", "it is the pump"),
};
const capital = (text) => text[0].toUpperCase() + text.slice(1);
/** Until the user says it: from the name of the header, or the usual places. */
function guessPlace(header, i) {
  if (/pump|bomba|aio/i.test(header)) return "pump";
  if (/cpu/i.test(header)) return meta.config.cooler === "water" ? meta.config.radiator || "top" : "cooler";
  return ["front", "rear", "front", "top", "bottom"][i % 5];
}
const readFans = (text) =>
  (text || "")
    .split(";")
    .filter(Boolean)
    .map((group) => {
      const [header, count, place, lights, flow = "", motor = "", most = "", leds = ""] = group.split("|");
      return {
        header,
        count: Number(count),
        place,
        lights: lights !== "0",
        colour: lights[0] === "#" ? lights : "",
        flow,
        label: [motor, most, leds],
        said: true,
      };
    });
const writeFans = (groups) =>
  groups
    .map((g) =>
      [g.header, g.count, g.place, g.lights ? g.colour || 1 : 0, g.flow ?? "", ...(g.label ?? [])]
        .join("|")
        .replace(/\|+$/, ""),
    )
    .join(";");
/** The headers that HWiNFO sees, with what the user said of each one, and the fans that only the user knows. A chain that goes through several walls of the case is several groups with the same header. */
function fanGroups(s) {
  const own = readFans(meta.config.fans);
  const seen = s.rpm.flatMap(([name, rpm], i) => {
    const header = name.replace(/[|;]/g, " "),
      chain = own.filter((g) => g.header === header);
    return (chain.length ? chain : [{ count: 1, place: guessPlace(header, i), lights: false }]).map((g) => ({
      ...g,
      header,
      rpm,
    }));
  });
  const rest = own.filter((g) => !g.header || !seen.some((x) => x.header === g.header));
  // HWiNFO sees the others spin and not this one: it is stopped.
  return [...seen, ...rest.map((g) => ({ ...g, rpm: g.header && seen.length ? 0 : null }))];
}
const countFans = (groups) => groups.reduce((sum, g) => sum + (g.place === "pump" ? 0 : g.count), 0);
/** Each header once, with all that hangs from it: `{ header, rpm, count, pump, places, said }`. The fans that no header is known for go together. */
function fanHeaders(groups) {
  const found = new Map();
  for (const g of groups) {
    const one = found.get(g.header) ?? {
      header: g.header ?? "",
      rpm: g.rpm,
      count: 0,
      pump: false,
      places: [],
      said: false,
    };
    if (g.place === "pump") one.pump = true;
    else {
      one.count += g.count;
      one.places.push(`${g.count} ${WHERE[g.place]}`);
    }
    one.said ||= !!g.said;
    found.set(g.header, one);
  }
  return [...found.values()];
}
/** How many fans there are, the same everywhere: the ones that the user put and one for each header that spins and nobody said a thing about. */
function fansSaid(groups) {
  const count = countFans(groups),
    unsaid = groups.filter((g) => !g.said && g.place !== "pump").length;
  return !count
    ? ""
    : `${L(count === 1 ? "un ventilador" : `${count} ventiladores`, count === 1 ? "one fan" : `${count} fans`)}${unsaid && unsaid < count ? L(`, ${unsaid === 1 ? "uno" : unsaid} sin ubicar`, `, ${unsaid === 1 ? "one" : unsaid} with no place yet`) : ""}`;
}
/** What nobody said is drawn lit, as an example, unless this PC has no lights. */
const isLit = (g) => meta.config.lights !== "off" && (g.said ? g.lights : true);
