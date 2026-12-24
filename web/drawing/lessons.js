/* ---------- each part on its own ---------- */
// The rest of the PC goes away, the camera comes close, and beside it there is what the part does,
// something to try and the physics behind it, with the figures of now. The address says which one it
// is: #parte-cpu. What it has inside is drawn as a typical one, and the page says so.
const PART_SLUG = /^(?:parte|part)-(\w+)$/,
  slugOf = (key) => `#${L("parte", "part")}-${key}`;
const TAG_NAMES = {
  cpu: {
    lid: L("Tapa de cobre niquelado", "Lid, of nickel-plated copper"),
    board: L("Su plaquita, con los contactos", "Its little board, with the contacts"),
    silicon: L("El silicio", "The silicon"),
    core: L("Un núcleo", "A core"),
    inputs: L("Entradas y salidas: habla con la RAM", "Inputs and outputs: it talks to the RAM"),
    socket: L("Zócalo: un contacto por pata", "Socket: a contact for each leg"),
  },
  gpu: {
    chip: L("El chip gráfico", "The graphics chip"),
    vram: L("Memoria de video", "Video memory"),
    coils: L("Bobinas: bajan los 12 V", "Coils: they bring 12 V down"),
    fins: L("Aletas del disipador", "Fins of the heatsink"),
    pipes: L("Caños de cobre: llevan el calor", "Copper pipes: they carry the heat"),
    plate: L("Tapa de atrás", "Plate at the back"),
    fans: L("Ventiladores", "Fans"),
    link: L("Contactos PCIe", "PCIe contacts"),
  },
  ram: {
    dram: L("Un chip de memoria", "A memory chip"),
    pmic: L("Su regulador, que también mide", "Its regulator, which also measures"),
    plate: L("Disipador", "Heat spreader"),
    pins: L("Contactos", "Contacts"),
  },
  disks: {
    brain: L("Controlador", "Controller"),
    flash: L("Memoria flash", "Flash memory"),
    contacts: L("Contactos", "Contacts"),
    platter: L("Plato, que gira", "Platter, which spins"),
    head: L("Cabezal, que lee y escribe", "Head, which reads and writes"),
    pivot: L("Eje del brazo", "Pivot of the arm"),
  },
  fans: {
    blades: L("Aspas", "Blades"),
    coils: L("Bobinas del motor", "Coils of the motor"),
    bearing: L("Eje", "Axle"),
  },
  board: {
    coils: L("Bobinas: alimentan al procesador", "Coils: they feed the processor"),
    socket: L("Zócalo del procesador", "Socket of the processor"),
    slots: L("Ranuras de la RAM", "RAM slots"),
    power: L("Conector de 24 pines", "24-pin connector"),
    ports: L("Puertos de atrás", "Ports at the back"),
    pcie: L("Ranura de la placa de video", "Slot of the video card"),
    chipset: L("Chipset", "Chipset"),
    cell: L("Pila del reloj", "Battery of the clock"),
  },
  psu: {
    filter: L("Filtro de entrada", "Input filter"),
    tank: L("Capacitor grande: guarda energía", "Big capacitor: it keeps energy"),
    transformer: L("Transformador", "Transformer"),
    sink: L("Transistores y su disipador", "Transistors and their heatsink"),
    smooth: L("Capacitores: alisan los 12 V", "Capacitors: they smooth the 12 V"),
    fan: L("Su ventilador", "Its fan"),
  },
};

/* What the figures are made with. */
const fig = (w, h, ...children) => svg("svg", { viewBox: `0 0 ${w} ${h}`, class: "try-fig", role: "img" }, ...children);
const word = (x, y, text, more = {}) => svg("text", { x, y, ...more }, text);
const trail = (d, name = "") => svg("path", { d, class: name });
/** A slider with its name and what it says. `start` tells it for the first time. */
function slideOne(name, { min, max, step = 1, value, say }, run) {
  const input = el("input", { type: "range", min, max, step, value }),
    told = el("output"),
    node = el("label", { className: "slide" }, el("span", {}, name), told, input);
  const tell = () => {
    const v = input.valueAsNumber;
    setText(told, say(v));
    input.ariaValueText = say(v);
    run(v);
  };
  input.addEventListener("input", tell);
  return Object.assign(node, { input, start: tell });
}
const times = (n, make) => Array.from({ length: n }, (_, i) => make(i));
const percentOf = (k) => `${nf0.format(k * 100)} %`;
/** The most that a part used, as the sensors saw it in this session, in the saved ones or in a guided test. */
function topOf(key) {
  const own = [sessions, ...saved].map(({ parts: all }) => all?.[key]?.[0]),
    stages =
      key === "cpu" || key === "gpu0"
        ? trials.done.flatMap((one) => one.stages).map((stage) => stage[key.slice(0, 3)])
        : [];
  return Math.max(...own, ...stages.map((w) => w ?? 0).filter(Boolean), 0) || 0;
}
/** What some watts cost, after the energy: "0,12 kWh y $ 18". */
const costing = (wh) => {
  const cost = (wh / 1000) * rates.price;
  return `${fmtWh(wh)}${cost >= 0.01 ? ` ${L("y", "and")} ${fmtCost(cost, true)}` : ""}`;
};
/** Volts at the outlets of each country; the rest of them have 230. */
const MAINS = {
  AR: 220,
  CL: 220,
  PE: 220,
  PY: 220,
  UY: 230,
  BR: 127,
  CN: 220,
  KR: 220,
  PH: 220,
  US: 120,
  CA: 120,
  MX: 127,
  CO: 120,
  VE: 120,
  EC: 120,
  CR: 120,
  PA: 120,
  GT: 120,
  HN: 120,
  SV: 120,
  NI: 120,
  DO: 120,
  CU: 120,
  PR: 120,
  JP: 100,
};
const mainsVolts = () => MAINS[meta.country] ?? 230;

/**
 * `lead`: what it is. `physics`: the formula behind it and what it says with the figures of now. `tries`: builds
 * something to try in a box for the drawing and another one for its controls, says what happens with `say`, and may
 * return what to do with each reading.
 */
const LESSONS = {
  cpu: {
    lead: L(
      "Hace las cuentas de todo lo que corre. Adentro tiene miles de millones de interruptores, y cada vez que uno cambia gasta un poquito de energía, que termina siendo calor.",
      "It does the sums of everything that runs. Inside there are billions of switches, and each time that one changes it uses a little energy, which ends up as heat.",
    ),
    physics(s) {
      const mhz = detail?.cpu.mhz,
        w = s.cpu[0],
        est = s.cpu[1] === "est";
      return [
        "P ≈ C · V² · f",
        [
          mhz &&
            L(
              `Ahora esos interruptores van a ${nf1.format(mhz / 1000)} mil millones de cambios por segundo (f).`,
              `Right now those switches go at ${nf1.format(mhz / 1000)} billion changes per second (f).`,
            ),
          w != null &&
            L(`El resultado son ${est ? roughW(w) : fmtW(w)} (P).`, `The result is ${est ? roughW(w) : fmtW(w)} (P).`),
          L(
            "C es lo que hay que cargar en cada cambio, y V la tensión: va al cuadrado, así que pesa el doble que la velocidad. wattscope no lee la tensión.",
            "C is what has to be charged in each change, and V the voltage: it is squared, so it weighs twice as much as the speed. wattscope does not read the voltage.",
          ),
        ]
          .filter(Boolean)
          .join(" "),
      ];
    },
    tries(box, controls, say) {
      const top = topOf("cpu") || meta.tdp?.[1] || 65,
        seen = topOf("cpu") > 0;
      // A block whose base is the voltage by itself, and as long as the speed: its volume is the watts.
      const S = 86,
        D = 190,
        at = (x, y, z) => [78 + x * 0.94 - z * 0.5, 128 - y + x * 0.16 + z * 0.3],
        line = (...points) =>
          `M${points
            .map((p) =>
              at(...p)
                .map((v) => v.toFixed(1))
                .join(" "),
            )
            .join("L")}`;
      const faces = (side, long) => [
        line([0, 0, side], [long, 0, side], [long, side, side], [0, side, side]) + "Z",
        line([0, side, 0], [long, side, 0], [long, side, side], [0, side, side]) + "Z",
        line([long, 0, 0], [long, side, 0], [long, side, side], [long, 0, side]) + "Z",
      ];
      const solids = ["front", "top", "end"].map((name) => trail("", `cube ${name}`)),
        usual = trail(faces(S, D).join(""), "ghost"),
        big = word(464, 60, "", { class: "big", "text-anchor": "end" }),
        small = word(464, 84, "", { "text-anchor": "end" }),
        base = word(0, 0, "V × V", { class: "strong", "text-anchor": "middle" }),
        length = word(0, 0, "f", { class: "strong", "text-anchor": "middle" });
      const put = (node, [x, y]) => {
        node.setAttribute("x", x.toFixed(1));
        node.setAttribute("y", y.toFixed(1));
      };
      box.append(fig(480, 214, ...solids, usual, big, small, base, length));
      let volts = 1,
        speed = 1;
      const show = () => {
        const share = volts ** 2 * speed,
          watts = top * share,
          change = Math.round((share - 1) * 100);
        faces(S * volts, D * speed).forEach((d, i) => solids[i].setAttribute("d", d));
        put(base, [at(D * speed, 0, (S * volts) / 2)[0] + 34, at(D * speed, 0, (S * volts) / 2)[1] + 4]);
        put(length, [at((D * speed) / 2, 0, S * volts)[0], at((D * speed) / 2, 0, S * volts)[1] + 20]);
        setText(big, `≈ ${wholeW(watts)}`);
        setText(small, change ? `${change > 0 ? "+" : "−"}${Math.abs(change)} %` : L("a fondo", "at full work"));
        say(
          !change
            ? L(
                `El bloque es lo que usa a fondo: ${seen ? "lo más alto que midió acá" : "su valor de fábrica"}. Su base es V por V y su largo, f.`,
                `The block is what it uses at full work: ${seen ? "the highest that was measured here" : "its figure from the factory"}. Its base is V times V and its length, f.`,
              )
            : L(
                `${change < 0 ? `Usaría ≈ ${wholeW(top - watts)} menos a fondo.` : `Usaría ≈ ${wholeW(watts - top)} más a fondo.`} ${volts < 1 && speed === 1 ? "Haría lo mismo y más frío: por eso existe el undervolt." : volts < 1 ? "La tensión pesa dos veces y la velocidad una." : speed < 1 ? "La velocidad sola ahorra menos que la tensión." : "Un overclock paga caro cada paso, porque suele pedir más tensión."}`,
                `${change < 0 ? `It would use ≈ ${wholeW(top - watts)} less at full work.` : `It would use ≈ ${wholeW(watts - top)} more at full work.`} ${volts < 1 && speed === 1 ? "It would do the same, and cooler: that is why undervolting exists." : volts < 1 ? "The voltage counts twice and the speed once." : speed < 1 ? "The speed alone saves less than the voltage." : "An overclock pays a lot for each step, because it usually asks for more voltage."}`,
              ),
        );
      };
      const signed = (v) => (v ? `${v > 0 ? "+" : "−"}${Math.abs(v)} %` : L("la de ahora", "the one of now"));
      const v = slideOne(L("Tensión", "Voltage"), { min: -20, max: 10, value: 0, say: signed }, (x) => {
          volts = 1 + x / 100;
          show();
        }),
        f = slideOne(L("Velocidad", "Speed"), { min: -40, max: 15, value: 0, say: signed }, (x) => {
          speed = 1 + x / 100;
          show();
        });
      controls.append(v, f);
      v.start();
      f.start();
    },
    mind: L(
      "Cuenta solo la parte que cambia con el trabajo; un procesador también pierde un poco estando quieto.",
      "It only counts the part that changes with the work; a processor also loses a little while it is still.",
    ),
  },
  gpu: {
    lead: L(
      "Dibuja cada imagen. Tiene miles de núcleos chicos que trabajan a la vez, y por eso es la que más gasta cuando jugás.",
      "It draws each picture. It has thousands of small cores that work at once, and that is why it uses the most while you play.",
    ),
    physics(s, i) {
      const g = detail?.gpus[i],
        w = s.gpus[i]?.[0],
        limit = g?.limit;
      return [
        "P ≈ C · V² · f",
        [
          w != null &&
            L(
              `Ahora usa ${s.gpus[i][1] === "est" ? roughW(w) : fmtW(w)}${limit ? ` de los ${nf0.format(limit)} W que se permite` : ""}.`,
              `Right now it uses ${s.gpus[i][1] === "est" ? roughW(w) : fmtW(w)}${limit ? ` of the ${nf0.format(limit)} W that it allows itself` : ""}.`,
            ),
          L(
            "Para ir más rápido (f) necesita más tensión (V), así que los watts crecen casi con el cubo de la velocidad: el último tramo es el más caro.",
            "To go faster (f) it needs more voltage (V), so the watts grow almost with the cube of the speed: the last stretch is the most expensive one.",
          ),
        ]
          .filter(Boolean)
          .join(" "),
      ];
    },
    tries(box, controls, say, i) {
      const limit = detail?.gpus[i]?.limit || topOf(`gpu${i}`) || meta.cards?.[i]?.watts || 200,
        X = (w) => 52 + (w / limit) * 400,
        Y = (k) => 178 - k * 150,
        speedOf = (share) => Math.cbrt(share);
      const dot = svg("circle", { r: 7, class: "dot" }),
        drop = trail("", "drop"),
        big = word(446, 128, "", { class: "big", "text-anchor": "end" }),
        small = word(446, 152, "", { "text-anchor": "end" });
      box.append(
        fig(
          480,
          220,
          trail(`M52 28V178H452`, "axis"),
          trail(
            `M${times(41, (k) => `${X(limit * (k / 40) ** 3).toFixed(1)} ${Y(k / 40).toFixed(1)}`).join("L")}`,
            "trace",
          ),
          drop,
          dot,
          big,
          small,
          word(52, 18, L("velocidad", "speed")),
          word(452, 204, `${nf0.format(limit)} W`, { "text-anchor": "end" }),
          word(52, 204, "0 W"),
        ),
      );
      const slide = slideOne(
        L("Límite de consumo", "Power limit"),
        { min: 50, max: 100, value: 100, say: (v) => `${nf0.format((limit * v) / 100)} W` },
        (v) => {
          const share = v / 100,
            speed = speedOf(share),
            less = limit * (1 - share);
          dot.setAttribute("cx", X(limit * share));
          dot.setAttribute("cy", Y(speed));
          drop.setAttribute("d", `M${X(limit * share)} 178V${Y(speed)}H52`);
          setText(big, `≈ ${percentOf(speed)}`);
          setText(small, L("de su velocidad", "of its speed"));
          say(
            v === 100
              ? L(
                  "Con todo su límite va a su máximo. Bajalo y mirá cuánto pierde.",
                  "With all of its limit it goes at its highest. Lower it and see how much it loses.",
                )
              : L(
                  `Pierde ≈ ${percentOf(1 - speed)} de velocidad y usa ${percentOf(1 - share)} menos: por cada hora a fondo, ${costing(less)} menos.`,
                  `It loses ≈ ${percentOf(1 - speed)} of its speed and uses ${percentOf(1 - share)} less: for each hour at full work, ${costing(less)} less.`,
                ),
          );
        },
      );
      controls.append(slide);
      slide.start();
    },
    mind: L(
      "Es la ley del cubo, no una prueba de la tuya: cada placa y cada juego cambian. El límite se pone con el programa de la placa; wattscope no toca nada.",
      "It is the cube law, not a test of yours: each card and each game change it. The limit is set with the program of the card; wattscope touches nothing.",
    ),
  },
  ram: {
    lead: L(
      "Guarda lo que está en uso. Cada bit es un capacitor tan chico que se descarga solo, así que hay que leer y volver a escribir todo, todo el tiempo.",
      "It keeps what is in use. Each bit is a capacitor so small that it discharges by itself, so all of it has to be read and written again, all the time.",
    ),
    physics(s) {
      const ddr5 = meta.ram.some((m) => m.kind === "DDR5"),
        w = s.ram[0];
      return [
        "E = ½ · C · V²",
        [
          L(
            "Lo que cuesta llenar cada capacitor va con el cuadrado de la tensión: la DDR5 usa 1,1 V y la DDR4 1,2, y con eso solo gasta un 16 % menos por cada escritura.",
            "What it takes to fill each capacitor goes with the square of the voltage: DDR5 uses 1.1 V and DDR4 1.2, and with that alone it uses 16 % less for each writing.",
          ),
          w != null &&
            L(
              `Ahora la tuya${ddr5 ? "" : ", que no es DDR5,"} usa ${s.ram[1] === "est" ? `≈ ${fmtRange(s.ram.slice(3))}` : fmtW(w)}, y casi lo mismo esté llena o vacía.`,
              `Right now yours${ddr5 ? "" : ", which is not DDR5,"} uses ${s.ram[1] === "est" ? `≈ ${fmtRange(s.ram.slice(3))}` : fmtW(w)}, and almost the same whether it is full or empty.`,
            ),
        ]
          .filter(Boolean)
          .join(" "),
      ];
    },
    tries(box, controls, say) {
      // Each cell lasts a different while, always the same ones, and a sweep fills them again.
      const ROWS = 5,
        COLUMNS = 14,
        usual = meta.ram.some((m) => m.kind === "DDR5") ? 32 : 64,
        cells = times(ROWS * COLUMNS, (i) => ({
          lasts: 90 + 700 * Math.abs((Math.sin(i * 12.9 + 1) * 437.5) % 1) ** 1.6,
          lost: false,
        }));
      for (const [i, one] of cells.entries()) {
        const x = 14 + (i % COLUMNS) * 32.6,
          y = 12 + Math.floor(i / COLUMNS) * 38;
        one.fill = svg("rect", { x: x + 2, width: 23, class: "charge" });
        one.y = y;
        one.node = svg("g", { class: "cell" }, svg("rect", { x, y, width: 27, height: 31, rx: 3 }), one.fill);
      }
      const sweep = trail("M0 6V206", "sweep");
      box.append(fig(480, 214, ...cells.map(({ node }) => node), sweep));
      let every = usual,
        now = 0;
      const paint = () => {
        cells.forEach((one, i) => {
          const since = (((now - ((i % COLUMNS) / COLUMNS) * every) % every) + every) % every,
            left = Math.max(1 - since / one.lasts, 0);
          one.lost = one.lasts < every;
          one.fill.setAttribute("height", (27 * left).toFixed(1));
          one.fill.setAttribute("y", (one.y + 29 - 27 * left).toFixed(1));
          one.node.classList.toggle("lost", one.lost && left < 0.05);
        });
        sweep.setAttribute("transform", `translate(${(14 + (now / every) * (COLUMNS * 32.6)).toFixed(1)} 0)`);
      };
      const slide = slideOne(
        L("Se vuelve a escribir cada", "It is written again every"),
        { min: 4, max: 9, step: 0.25, value: Math.log2(usual), say: (v) => `${nf0.format(2 ** v)} ms` },
        (v) => {
          every = 2 ** v;
          now %= every;
          paint();
          const lost = cells.filter((one) => one.lost).length;
          say(
            lost
              ? L(
                  `A ${lost} de ${cells.length} no se llega a tiempo: ese bit se borró.`,
                  `${lost} of ${cells.length} are not reached in time: that bit is gone.`,
                )
              : Math.abs(every - usual) < 1
                ? L(
                    `Así es la norma de la ${usual === 32 ? "DDR5" : "DDR4"}: con margen, para que no se pierda ninguno.`,
                    `This is the standard of ${usual === 32 ? "DDR5" : "DDR4"}: with room to spare, so that none is lost.`,
                  )
                : every < usual
                  ? L(
                      "Más seguido no se pierde nada, pero gasta más: así trabaja cuando está muy caliente.",
                      "More often nothing is lost, but it uses more: it works like this when it is very hot.",
                    )
                  : L("Todavía no se pierde ninguno, pero sin margen.", "None is lost yet, but with no room to spare."),
          );
        },
      );
      controls.append(slide);
      slide.start();
      return {
        moves(seconds) {
          now = (now + seconds * every * 0.28) % every;
          paint();
        },
      };
    },
    mind: L(
      "El dibujo va cientos de veces más lento, y lo que aguanta cada celda es de ejemplo.",
      "The drawing goes hundreds of times slower, and how long each cell lasts is an example.",
    ),
  },
  disks: {
    lead: L(
      "Guarda lo que queda cuando se apaga la PC. Un disco rígido escribe sobre platos que giran; un SSD, encerrando electrones en chips, sin nada que se mueva.",
      "It keeps what stays when the PC is off. A hard disk writes on platters that spin; an SSD, by locking electrons in chips, with nothing that moves.",
    ),
    physics(s) {
      const disk = meta.disks[scene.unit] ?? meta.disks[0],
        spins = disk?.kind === "HDD",
        d = detail?.disks[scene.unit];
      return spins
        ? [
            "v = ω · r",
            L(
              "A 7200 vueltas por minuto, el borde de un plato de 3,5 pulgadas pasa bajo el cabezal a unos 129 km/h. Mantenerlo girando es casi todo lo que gasta, lea o no lea.",
              "At 7200 turns per minute, the edge of a 3.5-inch platter goes under the head at some 129 km/h. Keeping it spinning is almost all that it uses, whether it reads or not.",
            ),
          ]
        : [
            "E = P · t",
            [
              L(
                "Lo que gasta una copia son los watts por el tiempo que tarda. Por eso un SSD rápido, aunque pida más por un momento, termina gastando menos: enseguida vuelve a dormir.",
                "What a copy uses is the watts times how long it takes. That is why a fast SSD, even if it asks for more for a moment, ends up using less: it goes back to sleep right away.",
              ),
              disk?.max_w &&
                L(
                  `Este declara hasta ${fmtW(disk.max_w)} trabajando.`,
                  `This one declares up to ${fmtW(disk.max_w)} while it works.`,
                ),
              d?.read != null &&
                d.read + d.write >= 0.05 &&
                L(
                  `Ahora mueve ${nf1.format(d.read + d.write)} MB/s.`,
                  `Right now it moves ${nf1.format(d.read + d.write)} MB/s.`,
                ),
            ]
              .filter(Boolean)
              .join(" "),
          ];
    },
    tries(box, controls, say) {
      // Usual ones: megabytes per second and watts while they copy.
      const RACERS = [
          ["SSD NVMe", 5000, 6],
          ["SSD SATA", 550, 3],
          [L("Disco rígido", "Hard disk"), 180, 6.5],
        ],
        longest = 1000 / RACERS[2][1];
      const lanes = RACERS.map(([name], i) => {
        const y = 22 + i * 64,
          bar = svg("rect", { x: 14, y: y + 10, height: 20, rx: 2, class: "race" }),
          told = word(466, y + 4, "", { "text-anchor": "end" });
        return {
          bar,
          told,
          node: svg(
            "g",
            {},
            word(14, y + 4, name, { class: "strong" }),
            svg("rect", { x: 14, y: y + 10, width: 452, height: 20, rx: 2, class: "lane-back" }),
            bar,
            told,
          ),
        };
      });
      box.append(fig(480, 214, ...lanes.map(({ node }) => node)));
      let gone = 0,
        size = 100;
      const time = (seconds) => (seconds < 60 ? `${nf0.format(seconds)} s` : duration(seconds * 1000)),
        secondsOf = ([, speed]) => (size * 1000) / speed;
      const paint = () =>
        lanes.forEach(({ bar }, i) =>
          bar.setAttribute("width", (452 * Math.min(gone / secondsOf(RACERS[i]), 1)).toFixed(1)),
        );
      const slide = slideOne(
        L("Copiar", "Copy"),
        { min: 10, max: 1000, step: 10, value: 100, say: (v) => `${nf0.format(v)} GB` },
        (v) => {
          size = v;
          gone = reducedMotion.matches ? Infinity : 0;
          lanes.forEach(({ told }, i) => {
            const wh = (RACERS[i][2] * secondsOf(RACERS[i])) / 3600;
            setText(told, `≈ ${time(secondsOf(RACERS[i]))}, ${wh < 1 ? `${nf2.format(wh)} Wh` : fmtWh(wh)}`);
          });
          paint();
          const [fast, , slow] = RACERS.map((one) => one[2] * secondsOf(one));
          say(
            L(
              `El NVMe pide casi lo mismo que el rígido, pero termina ${nf0.format(secondsOf(RACERS[2]) / secondsOf(RACERS[0]))} veces antes: gasta ${nf0.format(slow / fast)} veces menos.`,
              `The NVMe asks for almost the same as the hard disk, but it ends ${nf0.format(secondsOf(RACERS[2]) / secondsOf(RACERS[0]))} times sooner: it uses ${nf0.format(slow / fast)} times less.`,
            ),
          );
        },
      );
      controls.append(slide);
      slide.start();
      return {
        moves(seconds) {
          gone += (seconds * size * longest) / 7;
          if (gone > secondsOf(RACERS[2]) * 1.25) gone = 0;
          paint();
        },
      };
    },
    mind: L(
      "Son velocidades y consumos típicos de cada tipo, no los del tuyo.",
      "They are usual speeds and watts of each kind, not the ones of yours.",
    ),
  },
  fans: {
    lead: L(
      "Se lleva el calor moviendo aire. Adentro tiene un motor de cuatro bobinas que se turnan para empujar el imán de las aspas.",
      "It takes the heat away by moving air. Inside there is a motor with four coils that take turns to push the magnet of the blades.",
    ),
    physics(s) {
      const heat = s.total ? half(s.total) : s.measured,
        flow = (heat / (1.2 * 1005 * 10)) * 3600;
      return [
        "Q = ρ · c · V̇ · ΔT",
        heat > 0
          ? L(
              `Todo lo que usa la PC termina en calor (Q). Para llevarse los ≈ ${wholeW(heat)} de ahora calentando el aire solo 10 °C hacen falta ≈ ${nf0.format(flow)} m³ de aire por hora: ${nf1.format(flow / 30)} veces una pieza de 3 por 4 metros.`,
              `All that the PC uses ends up as heat (Q). To take away the ≈ ${wholeW(heat)} of now warming the air only 10 °C, it takes ≈ ${nf0.format(flow)} m³ of air per hour: ${nf1.format(flow / 30)} times a room of 3 by 4 metres.`,
            )
          : L(
              "Todo lo que usa la PC termina en calor (Q), y lo tiene que sacar el aire que pasa (V̇).",
              "All that the PC uses ends up as heat (Q), and the air that goes through (V̇) has to take it out.",
            ),
      ];
    },
    tries(box, controls, say) {
      const own = fanGroups(samples.at(-1) ?? { rpm: [] }).find((_, i) => i === scene.unit)?.rpm || 1000,
        base = Math.min(Math.max(own, 500), 2000),
        rotor = shape("0 0 64 64", ROTOR, "rotor"),
        blades = rotor.querySelector(".blades");
      const NAMES = [L("Aire", "Air"), L("Ruido", "Noise"), L("Consumo", "Power")],
        bars = NAMES.map((name, i) => {
          const y = 34 + i * 62,
            bar = svg("rect", { x: 200, y: y + 8, height: 18, rx: 2, class: "race" }),
            told = word(466, y, "", { class: "strong", "text-anchor": "end" });
          return { bar, told, node: svg("g", {}, word(200, y, name), bar, told) };
        });
      Object.entries({ x: 14, y: 26, width: 160, height: 160 }).forEach(([k, v]) => rotor.setAttribute(k, v));
      box.append(fig(480, 214, rotor, ...bars.map(({ node }) => node)));
      let rpm = base,
        turned = 0;
      const slide = slideOne(
        L("Velocidad", "Speed"),
        { min: 300, max: 2500, step: 10, value: base, say: (v) => `${nf0.format(v)} RPM` },
        (v) => {
          rpm = v;
          const k = v / base,
            noise = Math.round(50 * Math.log10(k)),
            by = (x) => `× ${(x < 10 ? nf1 : nf0).format(x)}`;
          [
            [k / 5, by(k)],
            [
              Math.max(noise + 30, 1) / 60,
              noise ? `${noise > 0 ? "+" : "−"}${Math.abs(noise)} dB` : L("el de ahora", "the one of now"),
            ],
            [k ** 3 / 15.6, by(k ** 3)],
          ].forEach(([share, text], i) => {
            bars[i].bar.setAttribute("width", (Math.min(share, 1) * 266).toFixed(1));
            setText(bars[i].told, text);
          });
          say(
            Math.abs(k - 1) < 0.01
              ? L(
                  `Así gira ahora: ${nf0.format(base)} RPM. Movelo y mirá qué crece más.`,
                  `This is how it spins now: ${nf0.format(base)} RPM. Move it and see what grows the most.`,
                )
              : L(
                  `El aire va con la velocidad, pero el consumo con su cubo${k > 1 ? `: ${nf1.format(k)} veces más aire cuesta ${nf1.format(k ** 3)} veces más.` : ": bajarlo un poco casi no se nota en el aire y sí en el ruido."}${k > 1 ? " Dos lentos enfrían igual que uno rápido, con menos ruido." : ""}`,
                  `The air goes with the speed, but the power with its cube${k > 1 ? `: ${nf1.format(k)} times more air costs ${nf1.format(k ** 3)} times more.` : ": slowing it down a little hardly shows in the air, and it does in the noise."}${k > 1 ? " Two slow ones cool as much as a fast one, with less noise." : ""}`,
                ),
          );
        },
      );
      controls.append(slide);
      slide.start();
      return {
        moves(seconds) {
          turned = (turned + (rpm / 60 / SLOWED) * seconds * 360) % 360;
          blades.setAttribute("transform", `rotate(${turned.toFixed(1)} 32 32)`);
        },
      };
    },
    mind: L(
      "Son las leyes de los ventiladores, para uno solo y con el mismo aire de por medio.",
      "They are the laws of fans, for a single one and with the same air in the way.",
    ),
  },
  board: {
    lead: L(
      "Une todo y reparte la energía. Recibe 12 V de la fuente, y al lado del procesador los baja a cerca de 1 V, que es lo que él aguanta.",
      "It joins everything and shares the energy out. It gets 12 V from the supply, and beside the processor it brings them down to about 1 V, which is what it can stand.",
    ),
    physics(s) {
      const w = s.cpu[0],
        amps = w && w / 1.2;
      return [
        "P = V · I",
        amps
          ? L(
              `Los ${s.cpu[1] === "est" ? roughW(w) : wholeW(w)} de ahora, a unos 1,2 V, son ≈ ${nf0.format(amps)} amperes: ${nf1.format(amps / 10)} veces los 10 que da un enchufe común. Por eso los reparte entre muchas bobinas.`,
              `The ${s.cpu[1] === "est" ? roughW(w) : wholeW(w)} of now, at about 1.2 V, are ≈ ${nf0.format(amps)} amperes: ${nf1.format(amps / 10)} times the 10 that a small household plug gives. That is why it shares them among many coils.`,
            )
          : L(
              "A tan poca tensión (V), los mismos watts (P) piden muchísima corriente (I). Por eso la reparte entre muchas bobinas.",
              "At such a low voltage (V), the same watts (P) ask for a lot of current (I). That is why it shares it among many coils.",
            ),
      ];
    },
    tries(box, controls, say) {
      const watts = topOf("cpu") || samples.at(-1)?.cpu[0] || 65,
        amps = watts / 1.2,
        MANY = 20,
        USUAL = 12,
        coils = times(MANY, (i) => {
          const x = 14 + i * 22.8,
            node = svg(
              "g",
              { class: "coil" },
              svg("rect", { x, y: 24, width: 18, height: 26, rx: 3, class: "lane-back" }),
              trail(`M${x + 9} 50V96`, "wire"),
              svg("rect", { x, y: 24, width: 18, height: 26, rx: 3, class: "warm" }),
            );
          return node;
        });
      const chip = svg("rect", { x: 150, y: 128, width: 180, height: 46, rx: 4, class: "lane-back" }),
        bus = trail("", "wire bus"),
        told = word(240, 157, "", { class: "strong", "text-anchor": "middle" });
      box.append(
        fig(
          480,
          214,
          bus,
          ...coils,
          chip,
          told,
          word(14, 16, "12 V"),
          word(240, 198, L("el procesador, a unos 1,2 V", "the processor, at about 1.2 V"), {
            "text-anchor": "middle",
          }),
        ),
      );
      const slide = slideOne(
        L("Entre cuántas bobinas", "Among how many coils"),
        { min: 2, max: MANY, value: USUAL, say: (v) => nf0.format(v) },
        (n) => {
          const each = amps / n,
            heat = USUAL / n;
          coils.forEach((node, i) => {
            node.classList.toggle("on", i < n);
            node.lastChild.style.opacity = i < n ? Math.min(0.12 * (USUAL / n) ** 2, 1).toFixed(2) : 0;
          });
          bus.setAttribute("d", `M${14 + 9} 96H${14 + (n - 1) * 22.8 + 9}M240 96V128`);
          setText(told, `≈ ${nf0.format(amps)} A`);
          say(
            L(
              `A fondo, cada una lleva ≈ ${nf0.format(each)} A. ${n === USUAL ? "Doce es algo común en una placa de escritorio." : `Entre todas pierden ${nf1.format(heat > 1 ? heat : 1 / heat)} veces ${heat > 1 ? "más" : "menos"} calor que con ${USUAL}: con la mitad de corriente cada una, la pérdida (I² · R) baja a un cuarto.`}`,
              `At full work, each one carries ≈ ${nf0.format(each)} A. ${n === USUAL ? "Twelve is something usual on a desktop board." : `Among all of them they lose ${nf1.format(heat > 1 ? heat : 1 / heat)} times ${heat > 1 ? "more" : "less"} heat than with ${USUAL}: with half of the current in each one, what is lost (I² · R) goes down to a quarter.`}`,
            ),
          );
        },
      );
      controls.append(slide);
      slide.start();
    },
    mind: L(
      "La tensión del procesador es una típica: cambia todo el tiempo y wattscope no la lee.",
      "The voltage of the processor is a usual one: it changes all the time and wattscope does not read it.",
    ),
  },
  psu: {
    lead: L(
      "Convierte la corriente alterna del enchufe en 12 V continuos. Ninguna lo hace sin perder algo, y lo que pierde sale como calor por su ventilador.",
      "It turns the alternating current of the outlet into a steady 12 V. None does it without losing something, and what it loses goes out as heat through its fan.",
    ),
    physics(s) {
      const out = s.total && half(s.total),
        all = s.plug ?? (s.outlet && half(s.outlet) - (s.monitor ? half(s.monitor) : 0)),
        volts = mainsVolts();
      return [
        "P = V · I        η = P₂ / P₁",
        out && all
          ? L(
              `Ahora entrega ≈ ${wholeW(out)}: a 12 V son ≈ ${nf0.format(out / 12)} amperes. Del enchufe toma ≈ ${wholeW(all)}, que a ${volts} V son apenas ≈ ${nf1.format(all / volts)}. Lo que entrega sobre lo que toma (η) es lo que rinde: ≈ ${efficiency(s)}.`,
              `Right now it delivers ≈ ${wholeW(out)}: at 12 V they are ≈ ${nf0.format(out / 12)} amperes. From the outlet it takes ≈ ${wholeW(all)}, which at ${volts} V are only ≈ ${nf1.format(all / volts)}. What it delivers over what it takes (η) is how efficient it is: ≈ ${efficiency(s)}.`,
            )
          : L(
              "Los mismos watts (P) a menos tensión (V) piden más corriente (I): por eso sus cables de 12 V son tan gruesos. Lo que entrega sobre lo que toma (η) es lo que rinde.",
              "The same watts (P) at a lower voltage (V) ask for more current (I): that is why its 12 V cables are so thick. What it delivers over what it takes (η) is how efficient it is.",
            ),
      ];
    },
    tries(box, controls, say) {
      const { psu } = meta;
      if (!psu) {
        box.append(
          el(
            "p",
            { className: "stage-label" },
            el("a", { href: "#setup" }, L("Elegí tu fuente", "Choose your supply")),
            L(" y acá probás a cuánta carga rinde mejor.", " and here you can try at which load it is most efficient."),
          ),
        );
        return;
      }
      const flow = trail("", "out"),
        lost = trail("", "lost"),
        take = word(14, 34, "", { class: "strong" }),
        give = word(466, 34, "", { class: "strong", "text-anchor": "end" }),
        heat = word(300, 204, "", { class: "strong", "text-anchor": "middle" });
      box.append(fig(480, 214, flow, lost, take, give, heat));
      const s = samples.at(-1),
        now = s?.total ? Math.round((half(s.total) / psu.watts) * 100) : 20;
      const slide = slideOne(
        L("Cuánto le pedís", "How much you ask of it"),
        {
          min: 2,
          max: 100,
          value: Math.min(Math.max(now, 2), 100),
          say: (v) => `${nf0.format((psu.watts * v) / 100)} W, ${v} %`,
        },
        (v) => {
          const out = (psu.watts * v) / 100,
            [, lo, hi] = psu.curve.reduce((a, b) => (Math.abs(b[0] - out) < Math.abs(a[0] - out) ? b : a)),
            rate = (lo + hi) / 2,
            all = out / rate,
            off = all - out;
          // As thick as its watts: what comes in splits in what goes to the PC and what is lost.
          const T = 92,
            y = 48,
            gives = T * rate,
            loses = Math.max(T - gives, 1.5);
          flow.setAttribute("d", `M14 ${y}H440L466 ${y + gives / 2}L440 ${y + gives}H14Z`);
          lost.setAttribute(
            "d",
            `M14 ${y + gives + 1.5}H270C290 ${y + gives + 1.5} 300 ${y + gives + 20} 300 184H${300 - loses}C${300 - loses} ${y + gives + 20 + loses} 280 ${y + T + 1.5} 262 ${y + T + 1.5}H14Z`,
          );
          setText(take, L(`Toma ≈ ${wholeW(all)}`, `Takes ≈ ${wholeW(all)}`));
          setText(give, L(`Entrega ${wholeW(out)}`, `Delivers ${wholeW(out)}`));
          setText(heat, L(`≈ ${wholeW(off)} en calor`, `≈ ${wholeW(off)} as heat`));
          say(
            L(
              `A esa carga rinde ≈ ${fmtRange([lo * 100, hi * 100], "%")}. ${v < 10 ? "Con tan poco, casi todo lo que pierde es estar prendida." : rate >= Math.max(...psu.curve.map(([, a, b]) => (a + b) / 2)) - 0.004 ? "Es de lo mejor que da." : v > 80 ? "Puede, pero cerca de su máximo rinde menos y hace más ruido." : ""} Cada hora así pierde ${costing(off)}.`,
              `At that load it is ≈ ${fmtRange([lo * 100, hi * 100], "%")} efficient. ${v < 10 ? "With so little, almost all that it loses is from being on." : rate >= Math.max(...psu.curve.map(([, a, b]) => (a + b) / 2)) - 0.004 ? "It is among the best that it gives." : v > 80 ? "It can, but close to its highest it is less efficient and louder." : ""} Each hour like that it loses ${costing(off)}.`,
            ),
          );
        },
      );
      controls.append(slide);
      slide.start();
    },
    mind: L(
      "Los porcentajes son los de tu modelo, medidos en laboratorio; los watts de ahora, estimados.",
      "The percentages are the ones of your model, measured in a laboratory; the watts of now, estimated.",
    ),
  },
};

/* What it did in this PC. */
/** Hours a day with the PC on, by what the history has of the last month. */
function hoursADay() {
  const from = Math.max(dayStart(29), hours[0]?.[0] ?? Infinity),
    days = (Date.now() / 1000 - from) / Ledger.DAY;
  return days > 0.5 ? used(from).on / 3600 / Math.max(days, 1) : null;
}
/** `[name, value, small text]` */
function hereOf(key, s) {
  const sign = signOf(key),
    k = ["cpu", "gpu", "ram"].indexOf(sign),
    month = Ledger.marks("month", new Date())[0],
    rows = Ledger.within(hours, month, Infinity),
    all = used(month);
  if (k >= 0) {
    if (!all.parts[k]) return [];
    const best = rows
        .filter((hour) => hour[9] >= 600)
        .reduce((a, b) => (!a || b[5 + k] / b[9] > a[5 + k] / a[9] ? b : a), null),
      est = s[sign === "gpu" ? "gpus" : sign].flat().includes("est"),
      about = est ? "≈ " : "",
      heat = all.heat[k],
      h = best && new Date(best[0] * 1000).getHours();
    return [
      [
        L("Este mes", "This month"),
        `${about}${rates.price ? fmtCost(all.cost.parts[k], true) : fmtWh(all.parts[k])}`,
        rates.price ? `${about}${fmtWh(all.parts[k])}` : "",
      ],
      [
        L("De todo lo que usó la PC", "Of all that the PC used"),
        percentOf(all.parts[k] / all.total),
        sign === "gpu" && meta.gpus.length > 1 ? L("entre todas las placas", "among all the cards") : "",
      ],
      best && [
        L("Su hora más cargada", "Its busiest hour"),
        `${about}${wholeW((best[5 + k] / best[9]) * 3600)}`,
        `${dayNamed(best[0])}, ${h} h`,
      ],
      heat && [
        L("Lo más caliente", "The hottest"),
        celsius(heat.highest),
        L(`${celsius(heat.average)} de promedio`, `${celsius(heat.average)} on average`),
      ],
    ].filter(Boolean);
  }
  const now = key === "psu" ? s.loss : s[sign]?.[1] === "est" ? s[sign].slice(3) : null,
    a = hoursADay();
  if (!now || !a) return [];
  const energy = now.map((w) => w * a * 30),
    price = rates.price / 1000;
  return [
    [
      L("En un mes, a este ritmo", "In a month, at this pace"),
      `≈ ${rates.price ? fmtCosts(energy.map((wh) => wh * price)) : fmtWhRange(energy)}`,
      rates.price ? `≈ ${fmtWhRange(energy)}` : "",
    ],
    [
      L("La PC está prendida", "The PC is on"),
      L(`${nf1.format(a)} h por día`, `${nf1.format(a)} h a day`),
      L("lo que dice tu historial", "as your history says"),
    ],
  ];
}

/* ---------- its page ---------- */
let lonePart = null,
  tryNow = null,
  tryAt = 0,
  hereDrawn = "",
  whichDrawn = "",
  cameInside = false; // `lonePart`: the one of the address; `tryNow`: what its drawing does by itself; `cameInside`: it was opened from here, so going back returns
const lesson = $("lesson"),
  bench = view.closest(".bench");
/** Opens a part from the page: it gets its own address, and going back returns to the whole PC. */
function choosePart(key, unit = null) {
  if (lonePart) window.history.replaceState(null, "", slugOf(key));
  else {
    window.history.pushState(null, "", slugOf(key));
    cameInside = true;
  }
  enterPart(key, unit);
}
function leaveByHand() {
  if (cameInside) return window.history.back(); // the address does the rest
  window.history.replaceState(null, "", L("#ahora", "#now"));
  leavePart();
}
function enterPart(key, unit = null) {
  const again = lonePart === key;
  lonePart = key;
  openPart = key;
  localStorage.setItem("wattscope.part", key);
  panel = null;
  spinning = [];
  if (samples.length) render();
  if (again && unit != null) {
    approach(key, unit);
    renderLesson(true);
  }
}
function leavePart() {
  if (!lonePart) return;
  lonePart = null;
  cameInside = false;
  tryNow = null;
  bench.classList.remove("alone");
  lesson.hidden = $("lesson-more").hidden = true;
  approach(null);
  scene.seenFrom = "";
  animate();
}
/** Which parts there are, in the order of the diagram. */
const partKeys = () => [...parts(samples.at(-1)).map((p) => p.key), "psu"];
/** Puts the part of the address in sight. `fresh`: another one, so it begins again. */
function renderLesson(fresh = false) {
  const s = samples.at(-1);
  if (!lonePart || !s) return;
  const keys = partKeys();
  if (!keys.includes(lonePart)) {
    window.history.replaceState(null, "", L("#ahora", "#now"));
    return leavePart();
  } // this PC does not have it
  const own = LESSONS[signOf(lonePart)],
    index = Number(lonePart.match(/\d+$/)?.[0] ?? 0),
    entering = lesson.hidden || lesson.dataset.part !== lonePart;
  if (entering) {
    lesson.hidden = $("lesson-more").hidden = false;
    lesson.dataset.part = lonePart;
    for (const box of [lesson, $("lesson-more")]) box.style.setProperty("--c", `var(${COLORS[signOf(lonePart)]})`);
    bench.classList.add("alone");
    const strip = $("tabs"),
      name = tabs.get(lonePart)?.node;
    if (name && strip.scrollWidth > strip.clientWidth)
      strip.scrollLeft = name.offsetLeft - (strip.clientWidth - name.offsetWidth) / 2; // on a phone they are in a strip that slides
    if (pc3d && scene.layout) approach(lonePart);
  }
  if (entering || fresh) {
    setText(
      $("lesson-title"),
      lonePart === "psu" && meta.portable
        ? L("Cargador", "Charger")
        : longName(parts(s).find((p) => p.key === lonePart) ?? { key: "psu" }),
    );
    setText($("lesson-lead"), own.lead);
    setText($("lesson-mind"), own.mind);
    const [box, controls] = [$("try-figure"), $("try-controls")];
    box.replaceChildren();
    controls.replaceChildren();
    setText($("try-say"), "");
    tryNow = own.tries(box, controls, (text) => setText($("try-say"), text), index) ?? null;
    tryAt = performance.now();
    if (tryNow) moveTry();
  }
  How.render();
  const [formula, why] = own.physics(s, index);
  setText($("lesson-formula"), formula);
  setText($("lesson-why"), why);
  const cells = hereOf(lonePart, s),
    here = JSON.stringify(cells);
  if (here !== hereDrawn) {
    hereDrawn = here;
    $("lesson-here").hidden = !cells.length;
    $("here-cells").replaceChildren(
      ...cells.map(([name, value, small]) =>
        el("div", {}, el("dt", {}, name), el("dd", {}, value, el("small", {}, small ?? ""))),
      ),
    );
  }
  // Which one of them, when there are several.
  const units = pc3d && scene.layout ? unitsOf(lonePart) : [],
    names = units.map((i) =>
      lonePart === "ram"
        ? slotName(meta.ram[i], i)
        : lonePart === "disks"
          ? meta.disks[i].name || meta.disks[i].kind
          : fanName(fanGroups(s)[i]),
    ),
    which = JSON.stringify([lonePart, units, names, scene.unit]);
  if (which !== whichDrawn) {
    whichDrawn = which;
    const pick = el(
      "select",
      { ariaLabel: L("Cuál de ellos", "Which one of them") },
      ...units.map((i, k) => el("option", { value: i, selected: i === scene.unit }, names[k])),
    );
    pick.addEventListener("change", () => {
      approach(lonePart, Number(pick.value));
      renderLesson(true);
    });
    $("lesson-which").hidden = units.length < 2;
    $("lesson-which").replaceChildren(pick);
  }
}
const fanName = (g) =>
  !g
    ? L("De ejemplo", "An example")
    : [
        g.header || L("Sin conector", "No header"),
        g.place === "pump" ? L("la bomba", "the pump") : `${g.count} ${WHERE[g.place]}`,
      ].join(", ");
/** What the drawing of the trial does by itself, only while it is looked at. */
function moveTry(now = performance.now()) {
  const mine = tryNow,
    seconds = Math.min(now - tryAt, 100) / 1000;
  tryAt = now;
  if (!mine || !lonePart) return;
  if (goesByItself() && onScreen.has("lesson")) {
    mine.moves(seconds);
    paced(30, (t) => {
      if (mine === tryNow) moveTry(t);
    });
  } else
    setTimeout(() => {
      if (mine === tryNow) {
        tryAt = performance.now();
        moveTry();
      }
    }, 500);
}
$("part-back").addEventListener("click", leaveByHand);
for (const [id, step] of [
  ["part-before", -1],
  ["part-after", 1],
])
  $(id).addEventListener("click", () => {
    const keys = partKeys();
    choosePart(keys[(keys.indexOf(lonePart) + step + keys.length) % keys.length]);
  });
addEventListener("keydown", (e) => {
  if (e.key === "Escape" && lonePart && page === "now" && !document.querySelector("dialog[open]")) leaveByHand();
});
