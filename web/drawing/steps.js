"use strict";
// How each part works, in four steps: a drawing that moves for each one, side by side, and what happens in it.
// They are the usual ones, drawn to be understood and not to scale. What each part is, and what there is to try, is in lessons.js.

const How = (() => {
  const ZONE = 180,
    TALL = 156; // the room of each step, in its own units
  const shape = (tag, more, ...children) => svg(tag, more, ...children);
  const rect = (x, y, width, height, name = "", more = {}) =>
    shape("rect", { x, y, width, height, class: name, rx: 1.5, ...more });
  const dot = (cx, cy, r, name = "") => shape("circle", { cx, cy, r, class: name });
  const path = (d, name = "") => shape("path", { d, class: name });
  const label = (x, y, text, name = "", anchor = "middle") =>
    shape("text", { x, y, class: name, "text-anchor": anchor }, text);
  /** The line of `fn(x)`, with x from 0 to 1 and what it says from 0 to 1, in a box. */
  const plot = (fn, [x, y, w, h], points = 72) =>
    `M${times(points + 1, (k) => `${(x + (k / points) * w).toFixed(1)} ${(y + h - fn(k / points) * h).toFixed(1)}`).join("L")}`;
  const wrap = (v, n = 1) => ((v % n) + n) % n;
  const soft = (k) => Pc3d.eased(Math.min(Math.max(k, 0), 1));
  const goTo = (node, x, y) => node.setAttribute("transform", `translate(${x.toFixed(2)} ${y.toFixed(2)})`);
  const seen = (node, k) => {
    node.style.opacity = Math.min(Math.max(k, 0), 1).toFixed(2);
  };

  /** Each part: `steps`, `[name, what happens]`, and `draw(zones)`, which fills the four drawings and returns what moves them, by the seconds that have passed. */
  const HOW = {
    cpu: {
      steps: [
        [
          L("Buscar", "Fetch"),
          L(
            "Trae la próxima instrucción de su caché, la memoria que tiene pegada. Si no está ahí tiene que ir a la RAM, y espera cientos de vueltas del reloj.",
            "It brings the next instruction from its cache, the memory that it has right beside it. If it is not there it has to go to the RAM, and waits for hundreds of ticks of the clock.",
          ),
        ],
        [
          L("Entender", "Decode"),
          L(
            "La parte en operaciones chicas y mira cuáles se pueden hacer a la vez.",
            "It splits it into small operations and looks at which ones can be done at once.",
          ),
        ],
        [
          L("Calcular", "Execute"),
          L(
            "Los interruptores cambian y sale el resultado: 7 + 5, en unos y ceros. La cuenta gasta poco; lo caro es traer y mover los datos.",
            "The switches change and the result comes out: 7 + 5, in ones and zeros. The sum uses little; what costs is bringing the data and moving it.",
          ),
        ],
        [
          L("Guardar", "Write back"),
          L(
            "Lo deja donde lo pueda usar la próxima. Mientras tanto, las otras estaciones ya están con las que siguen.",
            "It leaves it where the next one can use it. Meanwhile, the other stations are already busy with the ones that follow.",
          ),
        ],
      ],
      draw(zones, all) {
        const lines = times(6, (k) => rect(28, 34 + k * 13, 104, 9, "faint")),
          pieces = times(3, (k) => rect(0, 0, 26, 16, "own")),
          bits = (text, y) => times(4, (k) => label(52 + k * 18, y, text[k], "digit")),
          [a, b, sum] = [bits("0111", 52), bits("0101", 74), bits("1100", 104)],
          cells = times(12, (k) => rect(30 + (k % 4) * 26, 38 + (k >> 2) * 24, 22, 18, "faint"));
        zones[0].append(...lines);
        zones[1].append(...pieces);
        zones[2].append(...a, ...b, path("M44 84H116", "thin"), ...sum);
        zones[3].append(...cells);
        const clock = path("", "wave"),
          cargo = times(5, () => shape("g", {}, rect(-15, -9, 30, 18, "cargo")));
        all.append(clock, ...cargo);
        const BEAT = 1.6;
        return (t) => {
          const beat = t / BEAT,
            part = wrap(beat),
            tick = Math.floor(beat);
          clock.setAttribute(
            "d",
            plot((x) => (wrap(x * 8 - beat) < 0.5 ? 1 : 0), [10, 4, 700, 12], 700),
          );
          cargo.forEach((node, k) => {
            const at = wrap(tick - k, 5) - 1 + soft(part / 0.4); // each one goes one station further with every tick
            goTo(node, 90 + at * ZONE, 140);
            seen(node, Math.min(at + 0.7, 3.7 - at) * 3);
          });
          lines.forEach((node, k) => node.classList.toggle("lit", k === (tick * 5 + 2) % 6 && part > 0.35));
          const split = soft((part - 0.35) / 0.3);
          pieces.forEach((node, k) => goTo(node, 67, 62 + (k - 1) * 28 * split));
          const flips = part > 0.4 ? Math.min(Math.floor((part - 0.4) * 9), 4) : 4;
          sum.forEach((node, k) => seen(node, k >= 4 - flips ? 1 : 0.12));
          cells.forEach((node, k) => node.classList.toggle("lit", k === (tick * 7 + 3) % 12));
        };
      },
    },
    gpu: {
      steps: [
        [
          L("Ubicar los puntos", "Place the points"),
          L(
            "El juego le manda puntos en el espacio, y ella calcula dónde caen según la cámara.",
            "The game sends it points in space, and it works out where they fall by where the camera is.",
          ),
        ],
        [
          L("Armar triángulos", "Make triangles"),
          L(
            "Une los puntos de a tres. Todo lo que ves en un juego está hecho de triángulos.",
            "It joins the points three by three. All that you see in a game is made of triangles.",
          ),
        ],
        [
          L("Repartir en píxeles", "Share out in pixels"),
          L(
            "Mira qué píxeles tapa cada uno. Por eso subir la resolución le cuesta: hay más para llenar.",
            "It looks at which pixels each one covers. That is why a higher resolution costs it: there are more to fill.",
          ),
        ],
        [
          L("Darles color", "Give them colour"),
          L(
            "Calcula la luz de cada píxel, miles a la vez, y manda el cuadro a la pantalla. Y de nuevo: 60 veces por segundo o más.",
            "It works out the light of each pixel, thousands at once, and sends the picture to the screen. And again: 60 times a second or more.",
          ),
        ],
      ],
      draw(zones) {
        const CORNERS = times(8, (i) => [i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1]),
          SIDES = [
            [0, 1, 3, 2],
            [5, 4, 6, 7],
            [4, 0, 2, 6],
            [1, 5, 7, 3],
            [2, 3, 7, 6],
            [4, 5, 1, 0],
          ],
          N = 13;
        const points = CORNERS.map(() => dot(0, 0, 3.2, "own")),
          wires = path("", "line"),
          grid = times(N * N, (k) => rect(24 + (k % N) * 8.8, 18 + Math.floor(k / N) * 8.8, 8, 8, "pixel")),
          faces = SIDES.map(() => path("", "face"));
        zones[0].append(...points);
        zones[1].append(wires);
        zones[2].append(...grid);
        zones[3].append(rect(14, 10, 134, 122, "screen"), ...faces);
        const inside = (p, corners) =>
          corners.every(([x, y], k) => {
            const [X, Y] = corners[(k + 1) % corners.length];
            return (X - x) * (p[1] - y) - (Y - y) * (p[0] - x) >= 0;
          });
        return (t) => {
          const [c, s, q, r] = [Math.cos(t * 0.6), Math.sin(t * 0.6), Math.cos(0.5), Math.sin(0.5)];
          const spots = CORNERS.map(([x, y, z]) => {
            const [u, w] = [x * c + z * s, z * c - x * s],
              [v, depth] = [y * q - w * r, w * q + y * r],
              k = 34 * (5 / (5 - depth));
            return [81 + u * k, 74 - v * k, depth, [u, v, depth]];
          });
          const shown = SIDES.map((side) => {
            const at = side.map((k) => spots[k]),
              [A, B, C] = at.map((p) => p[3]),
              [p, m] = [B.map((v, i) => v - A[i]), C.map((v, i) => v - A[i])],
              n = [p[1] * m[2] - p[2] * m[1], p[2] * m[0] - p[0] * m[2], p[0] * m[1] - p[1] * m[0]],
              long = Math.hypot(...n);
            let way = 0;
            at.forEach(([x, y], k) => {
              const [X, Y] = at[(k + 1) % 4];
              way += x * Y - X * y;
            });
            return { at, front: way > 0, light: Math.abs((n[0] * 0.4 + n[1] * 0.7 + n[2] * 0.6) / long) };
          });
          points.forEach((node, k) => {
            node.setAttribute("cx", spots[k][0].toFixed(1));
            node.setAttribute("cy", spots[k][1].toFixed(1));
            node.setAttribute("r", (3 + spots[k][2] * 0.8).toFixed(1));
          });
          const line = (list) => `M${list.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}Z`;
          wires.setAttribute(
            "d",
            shown
              .filter(({ front }) => front)
              .map(({ at }) => line([at[0], at[1], at[2]]) + line([at[0], at[2], at[3]]))
              .join(""),
          );
          const done = wrap(t / 3.2) * 1.3 * N * N; // it fills row by row
          grid.forEach((node, k) => {
            const p = [24 + (k % N) * 8.8 + 4, 18 + Math.floor(k / N) * 8.8 + 4],
              face = shown.findIndex(({ at, front }) => front && inside(p, at));
            node.classList.toggle("own", face >= 0 && k < done);
          });
          shown.forEach(({ at, front, light }, k) => {
            faces[k].setAttribute("d", front ? line(at) : "");
            faces[k].style.setProperty("--k", `${(30 + light * 70).toFixed(0)}%`);
          });
        };
      },
    },
    ram: {
      steps: [
        [
          L("Abrir la fila", "Open the row"),
          L(
            "Los datos están en filas de capacitores chiquitos. Para leer uno baja la fila entera, miles de bytes juntos.",
            "The data is in rows of tiny capacitors. To read one, the whole row comes down, thousands of bytes together.",
          ),
        ],
        [
          L("Elegir la columna", "Choose the column"),
          L(
            "De esa fila manda solo lo que le pidieron. Si lo próximo está en la misma fila, sale mucho más rápido.",
            "Of that row it only sends what it was asked for. If what comes next is in the same row, it comes out much faster.",
          ),
        ],
        [
          L("Devolverla", "Put it back"),
          L(
            "Leer vacía los capacitores, así que después hay que escribir la fila de nuevo.",
            "Reading empties the capacitors, so afterwards the row has to be written again.",
          ),
        ],
        [
          L("Refrescar", "Refresh"),
          L(
            "Y aunque nadie los lea se descargan solos. Por eso los reescribe todo el tiempo, y por eso gasta aunque no la uses.",
            "And even if nobody reads them they lose their charge. That is why it writes them again all the time, and why it uses power even at rest.",
          ),
        ],
      ],
      draw(zones) {
        const ROWS = 6,
          COLS = 8,
          full = (r, c) => (r * 5 + c * 3 + r * c) % 3 > 0;
        const grids = zones.map((zone) => {
          const cells = times(ROWS * COLS, (k) =>
              rect(
                26 + (k % COLS) * 14,
                8 + Math.floor(k / COLS) * 15,
                11,
                12,
                full(Math.floor(k / COLS), k % COLS) ? "own" : "faint",
              ),
            ),
            latch = times(COLS, (c) => rect(26 + c * 14, 112, 11, 12, "faint"));
          zone.append(...cells, path("M22 105H140", "thin"), ...latch);
          return { cells, latch };
        });
        const moving = [0, 2].map((i) => {
            const own = times(COLS, (c) => (full(2, c) ? rect(0, 0, 11, 12, "cargo") : null)).filter(Boolean);
            zones[i].append(...own);
            return own;
          }),
          out = rect(0, 0, 11, 12, "cargo"),
          cols = times(COLS, (c) => c).filter((c) => full(2, c));
        zones[1].append(out);
        const beam = rect(22, 0, 118, 14, "beam");
        zones[3].append(beam);
        return (t) => {
          const k = wrap(t / 2.6);
          [soft(k * 1.7 - 0.2), 1 - soft(k * 1.7 - 0.2)].forEach((down, i) =>
            moving[i].forEach((node, n) => goTo(node, 26 + cols[n] * 14, 38 + down * 74)),
          );
          for (const { cells } of [grids[0], grids[1], grids[2]])
            cells.forEach((node, n) => node.classList.toggle("chosen", Math.floor(n / COLS) === 2));
          // In the second one the row is already down, and one of its columns goes out.
          grids[1].latch.forEach((node, c) => node.classList.toggle("own", full(2, c)));
          const turn = Math.floor(t / 2.6) % cols.length;
          goTo(out, 26 + cols[turn] * 14, 112 + soft(k * 1.6 - 0.3) * 28);
          seen(out, 3.4 - k * 3.4);
          const row = Math.floor(wrap(t / 3) * ROWS);
          beam.setAttribute("y", 7 + row * 15);
          grids[3].cells.forEach((node, n) => {
            const r = Math.floor(n / COLS),
              since = wrap(row - r, ROWS) / ROWS; // how long ago it was written
            seen(node, full(r, n % COLS) ? 1 - since * 0.7 : 1);
          });
        };
      },
    },
    ssd: {
      steps: [
        [
          L("Escribir", "Write"),
          L(
            "Un golpe de cerca de 20 V empuja electrones a través de un aislante, hasta una trampa de donde no pueden salir solos.",
            "A push of about 20 V drives electrons through an insulator, into a trap that they cannot leave by themselves.",
          ),
        ],
        [
          L("Guardar", "Keep"),
          L(
            "Quedan ahí sin energía, durante años. Por eso no se borra al apagar la PC.",
            "They stay there without power, for years. That is why it is not erased when the PC is off.",
          ),
        ],
        [
          L("Leer", "Read"),
          L(
            "Prueba con una tensión baja: si hay electrones atrapados la corriente no pasa, y si no hay, sí. Eso es un cero o un uno.",
            "It tries a low voltage: with electrons in the trap the current does not go through, and without them it does. That is a zero or a one.",
          ),
        ],
        [
          L("Borrar", "Erase"),
          L(
            "Solo puede vaciar un bloque entero de una vez. Cada vuelta gasta un poco el aislante: por eso un SSD tiene una cantidad de escrituras.",
            "It can only empty a whole block at once. Each time wears the insulator a little: that is why an SSD has a number of writes.",
          ),
        ],
      ],
      draw(zones) {
        const cell = (zone, x, w, volts) => {
          zone.append(
            rect(x, 16, w, 16, "solid"),
            label(x + w / 2, 28, volts, "on-solid"),
            rect(x, 46, w, 24, "trap"),
            rect(x, 94, w, 20, "faint"),
            path(`M${x} 82H${x + w}`, "thin"),
          );
        };
        const crowd = (zone, n) => {
          const all = times(n, () => dot(0, 0, 3.4, "own"));
          zone.append(...all);
          return all;
        };
        cell(zones[0], 32, 100, "≈ 20 V");
        cell(zones[1], 32, 100, "0 V");
        cell(zones[2], 12, 66, L("prueba", "test"));
        cell(zones[2], 88, 66, L("prueba", "test"));
        times(3, (k) => cell(zones[3], 10 + k * 50, 44, "0 V"));
        const [going, staying, blocked, passing, leaving] = [
          crowd(zones[0], 7),
          crowd(zones[1], 7),
          crowd(zones[2], 5),
          crowd(zones[2], 4),
          crowd(zones[3], 12),
        ];
        zones[2].append(label(45, 136, "0", "digit"), label(121, 136, "1", "digit"));
        return (t) => {
          const shake = (k, much = 1.6) => [Math.sin(t * 5 + k * 2.3) * much, Math.cos(t * 6 + k * 1.7) * much];
          const k = wrap(t / 3);
          going.forEach((node, n) => {
            const [x, y] = shake(n);
            goTo(node, 44 + n * 12.6 + x, 104 - soft(k * 2.2 - n * 0.14) * 46 + y);
          });
          staying.forEach((node, n) => {
            const [x, y] = shake(n, 2);
            goTo(node, 44 + n * 12.6 + x, 58 + y);
          });
          blocked.forEach((node, n) => {
            const [x, y] = shake(n);
            goTo(node, 22 + n * 11.6 + x, 58 + y);
          });
          passing.forEach((node, n) => goTo(node, 90 + wrap(t * 0.5 + n / 4) * 62, 104));
          leaving.forEach((node, n) => {
            const [x, y] = shake(n);
            goTo(node, 16 + Math.floor(n / 4) * 50 + (n % 4) * 10.6 + x, 58 + soft(k * 1.8 - 0.3) * 46 + y);
          });
        };
      },
    },
    hdd: {
      steps: [
        [
          L("Girar", "Spin"),
          L(
            "Un motor hace girar los platos todo el tiempo, y es lo que más gasta. A 7200 RPM, una vuelta tarda 8,3 milésimas de segundo.",
            "A motor spins the platters all the time, and that is what uses the most. At 7,200 RPM, one turn takes 8.3 thousandths of a second.",
          ),
        ],
        [
          L("Buscar", "Seek"),
          L(
            "El brazo lleva el cabezal hasta la pista. Ese viaje es la demora, y el ruido, de un disco rígido.",
            "The arm takes the head to its track. That trip is the delay, and the noise, of a hard disk.",
          ),
        ],
        [
          L("Leer", "Read"),
          L(
            "Bajo el cabezal pasan imanes chiquitos, y él siente para qué lado apunta cada uno. Nunca toca el plato.",
            "Tiny magnets go by under the head, and it feels which way each one points. It never touches the platter.",
          ),
        ],
        [
          L("Escribir", "Write"),
          L(
            "Con una bobina da vuelta los que hagan falta. Quedan así aunque se corte la luz.",
            "With a coil it turns over the ones that it has to. They stay like that even if the power goes.",
          ),
        ],
      ],
      draw(zones) {
        const platter = (zone) => {
          const spin = shape("g", {}, path("M0-50A50 50 0 0 1 43.3-25L13-7.5A15 15 0 0 0 0-15Z", "own"));
          zone.append(
            shape(
              "g",
              { transform: "translate(70 72)" },
              dot(0, 0, 56, "plate"),
              dot(0, 0, 40, "track"),
              dot(0, 0, 26, "track"),
              spin,
              dot(0, 0, 9, "solid"),
            ),
          );
          return spin;
        };
        const arm = (zone) => {
          const node = shape("g", {}, path("M0 0L-62-30", "arm"), rect(-68, -36, 12, 10, "solid"));
          zone.append(node, dot(142, 118, 8, "solid"));
          return node;
        };
        const spins = [platter(zones[0]), platter(zones[1])],
          reach = arm(zones[1]);
        const track = (zone) => {
          const magnets = times(9, () =>
            shape("g", {}, rect(-9, -9, 18, 18, "faint"), path("M-5 0H5M1-4L5 0L1 4", "line")),
          );
          zone.append(...magnets, path("M72 40H92L88 62H76Z", "solid"));
          return magnets;
        };
        const [read, write] = [track(zones[2]), track(zones[3])],
          wave = path("", "wave");
        zones[2].append(wave);
        zones[3].append(path("M70 30h24M70 24h24M70 18h24", "line"));
        const bit = (k) => (Math.floor(Math.abs(Math.sin(k * 7.3) * 91)) % 2 ? 1 : -1);
        return (t) => {
          for (const node of spins) node.setAttribute("transform", `rotate(${wrap(t * 150, 360).toFixed(1)})`);
          reach.setAttribute(
            "transform",
            `translate(142 118) rotate(${(-4 + Math.sin(Math.floor(t / 1.2) * 2.4 + soft(wrap(t / 1.2) * 2.4) * 2.4) * 13).toFixed(1)})`,
          );
          const gone = t * 1.4,
            first = Math.floor(gone);
          for (const [list, turns] of [
            [read, false],
            [write, true],
          ])
            list.forEach((node, k) => {
              const n = first + k,
                x = 2 + (k - wrap(gone)) * 20,
                way = turns && x > 84 ? 1 : bit(n);
              node.setAttribute("transform", `translate(${x.toFixed(1)} 78) rotate(${way > 0 ? 0 : 180})`);
              seen(node, Math.min(x + 6, 166 - x) / 12);
            });
          wave.setAttribute(
            "d",
            plot((x) => 0.5 + 0.42 * bit(Math.round(gone + (x * 160) / 20 - 0.1)), [2, 104, 160, 30], 160),
          );
        };
      },
    },
    fans: {
      steps: [
        [
          L("Tirar del imán", "Pull the magnet"),
          L(
            "Dentro del centro de las aspas hay un aro de imán. Una bobina encendida atrae su polo contrario.",
            "Inside the hub of the blades there is a ring of magnet. A coil that is on pulls its opposite pole.",
          ),
        ],
        [
          L("Verlo pasar", "See it go by"),
          L(
            "Un sensor nota cuándo el polo está por llegar, porque ahí la bobina dejaría de empujar.",
            "A sensor notices when the pole is about to arrive, because there the coil would stop pushing.",
          ),
        ],
        [
          L("Dar vuelta la corriente", "Turn the current over"),
          L(
            "Entonces cambia el sentido de la corriente: la que atraía ahora empuja, y el aro sigue de largo.",
            "Then the current changes direction: the one that pulled now pushes, and the ring goes on.",
          ),
        ],
        [
          L("Contar las vueltas", "Count the turns"),
          L(
            "Por el tercer cable salen dos pulsos por vuelta. De ahí salen las RPM que ves acá.",
            "Two pulses for each turn go out by the third wire. That is where the RPM that you see here come from.",
          ),
        ],
      ],
      draw(zones) {
        const motors = zones.slice(0, 3).map((zone) => {
          const ring = shape(
              "g",
              {},
              ...times(4, (k) => {
                const [a, b] = [k, k + 1].map((v) => (v * Math.PI) / 2),
                  at = (r, q) => `${(Math.cos(q) * r).toFixed(1)} ${(Math.sin(q) * r).toFixed(1)}`;
                return path(
                  `M${at(62, a)}A62 62 0 0 1 ${at(62, b)}L${at(48, b)}A48 48 0 0 0 ${at(48, a)}Z`,
                  k % 2 ? "north" : "south",
                );
              }),
            ),
            coils = times(4, (k) => {
              const node = shape(
                "g",
                { transform: `rotate(${k * 90})` },
                rect(12, -7, 26, 14, "coil"),
                path("M16-9V9M21-9V9M26-9V9M31-9V9M36-9V9", "thin"),
              );
              return node;
            }),
            own = shape("g", { transform: "translate(81 72)" }, ring, ...coils, dot(0, 0, 11, "solid"));
          zone.append(own);
          return { ring, coils };
        });
        const eye = shape("g", { transform: "translate(81 72) rotate(45)" }, rect(30, -5, 10, 10, "own"));
        zones[1].append(eye);
        const pulses = path("", "wave"),
          turn = shape("g", {}, path("M0 0V-26", "arm"));
        zones[3].append(
          pulses,
          shape("g", { transform: "translate(81 40)" }, dot(0, 0, 30, "track"), turn, dot(0, 0, 4, "solid")),
          label(81, 142, L("dos por vuelta", "two for each turn"), "small"),
        );
        return (t) => {
          const angle = wrap(t * 0.32); // of a turn
          for (const { ring, coils } of motors) {
            ring.setAttribute("transform", `rotate(${(angle * 360).toFixed(1)})`);
            const side = wrap(angle * 2) < 0.5;
            coils.forEach((node, k) => {
              node.classList.toggle("north", (k % 2 === 0) === side);
              node.classList.toggle("south", (k % 2 === 0) !== side);
            });
          }
          seen(eye, 0.35 + 0.65 * (wrap(angle * 4) > 0.8 ? 1 : 0));
          turn.setAttribute("transform", `rotate(${(angle * 360).toFixed(1)})`);
          pulses.setAttribute(
            "d",
            plot((x) => (wrap((x - 1) * 4 + angle * 2) < 0.5 ? 1 : 0), [6, 88, 150, 30], 300),
          );
        };
      },
    },
    board: {
      steps: [
        [
          L("Cortar", "Chop"),
          L(
            "La fuente manda 12 V y el procesador quiere cerca de 1. Un interruptor deja pasar los 12 V solo una décima parte del tiempo.",
            "The supply sends 12 V and the processor wants about 1. A switch lets the 12 V through only a tenth of the time.",
          ),
        ],
        [
          L("Alisar", "Smooth"),
          L(
            "Una bobina y unos capacitores juntan esos golpes en una tensión casi pareja.",
            "A coil and some capacitors turn those knocks into an almost even voltage.",
          ),
        ],
        [
          L("Turnarse", "Take turns"),
          L(
            "Hay varias de esas etapas, y no trabajan todas a la vez: así cada una lleva menos corriente y se calienta menos.",
            "There are several of those stages, and they do not all work at once: that way each one carries less current and heats up less.",
          ),
        ],
        [
          L("Ajustar", "Adjust"),
          L(
            "El procesador le pide otra tensión según lo que hace, muchas veces por segundo. Si le bajan el trabajo, también baja la tensión.",
            "The processor asks it for another voltage by what it is doing, many times a second. If it has less work, the voltage goes down too.",
          ),
        ],
      ],
      draw(zones) {
        const waves = [
          path("", "wave"),
          path("", "wave"),
          ...times(5, () => path("", "wave")),
          path("", "wave"),
          path("", "faint-line"),
        ];
        const axes = () => path("M12 12V120H152", "thin");
        zones[0].append(axes(), label(16, 22, "12 V", "small", "start"), waves[0]);
        zones[1].append(
          axes(),
          label(150, 88, `≈ ${nf1.format(1.2)} V`, "small", "end"),
          waves[8],
          waves[1],
        );
        zones[2].append(...waves.slice(2, 7));
        zones[3].append(axes(), waves[7]);
        const on = (x) => (wrap(x) < 0.12 ? 1 : 0);
        return (t) => {
          const go = t * 0.5;
          waves[0].setAttribute(
            "d",
            plot((x) => on(x * 4 - go), [12, 30, 140, 90], 280),
          );
          waves[8].setAttribute(
            "d",
            plot((x) => on(x * 4 - go) * 0.9, [12, 30, 140, 90], 280),
          );
          waves[1].setAttribute(
            "d",
            plot(
              (x) => {
                const k = wrap(x * 4 - go);
                return 0.16 + 0.05 * (k < 0.12 ? k / 0.12 : 1 - (k - 0.12) / 0.88);
              },
              [12, 30, 140, 90],
              180,
            ),
          );
          for (let n = 0; n < 5; n++)
            waves[2 + n].setAttribute(
              "d",
              plot((x) => on(x * 2 - go - n / 5), [12, 10 + n * 25, 140, 16], 280),
            );
          waves[7].setAttribute(
            "d",
            plot(
              (x) => {
                const k = wrap(x * 1.2 - go * 0.5),
                  up = soft((k - 0.1) * 14) - soft((k - 0.6) * 14);
                return 0.3 + 0.42 * up - 0.06 * Math.exp(-((k - 0.09) ** 2) * 900);
              },
              [12, 24, 140, 92],
              180,
            ),
          );
        };
      },
    },
    psu: {
      steps: [
        [
          L("Enderezar", "Rectify"),
          L(
            "Del enchufe sale una corriente que cambia de sentido decenas de veces por segundo. Cuatro diodos la ponen siempre para el mismo lado.",
            "What comes out of the outlet changes direction dozens of times a second. Four diodes always turn it the same way.",
          ),
        ],
        [
          L("Guardar", "Store"),
          L(
            "La sube a unos 400 V y llena el capacitor grande, que tapa los huecos entre una ola y la siguiente.",
            "It raises it to about 400 V and fills the big capacitor, which covers the gaps between one wave and the next.",
          ),
        ],
        [
          L("Transformar", "Transform"),
          L(
            "La corta miles de veces por segundo para pasarla por el transformador: cuanto más rápido, más chico puede ser. Y ahí te separa del enchufe.",
            "It chops it thousands of times a second to take it through the transformer: the faster, the smaller it can be. And there it keeps you apart from the outlet.",
          ),
        ],
        [
          L("Alisar", "Smooth"),
          L(
            "La endereza otra vez y salen 12 V parejos. Lo que se pierde en cada paso es calor, y es lo que saca su ventilador.",
            "It rectifies it once more and out come even 12 V. What is lost in each step is heat, and that is what its fan takes out.",
          ),
        ],
      ],
      draw(zones) {
        const waves = times(6, (k) => path("", k === 0 || k === 2 ? "faint-line" : "wave"));
        const axes = (volts) => [path("M12 12V120H152", "thin"), label(16, 20, volts, "small", "start")];
        zones[0].append(...axes(`${mainsVolts()} V`), waves[0], waves[1]);
        zones[1].append(...axes("≈ 400 V"), waves[2], waves[3]);
        zones[2].append(
          path("M66 22V122M96 22V122", "thin"),
          rect(76, 16, 3, 112, "solid"),
          rect(83, 16, 3, 112, "solid"),
          ...times(6, (k) => path(`M66 ${28 + k * 15}a9 7 0 1 1 0 14`, "line")),
          ...times(3, (k) => path(`M96 ${36 + k * 26}a9 7 0 1 0 0 14`, "line")),
          waves[4],
        );
        zones[3].append(...axes("12 V"), waves[5]);
        const small = path("", "wave");
        zones[2].append(small);
        return (t) => {
          const go = t * 0.45,
            sine = (x) => Math.sin((x * 2 - go) * Math.PI * 2);
          waves[0].setAttribute(
            "d",
            plot((x) => 0.5 + 0.46 * sine(x), [12, 26, 140, 94]),
          );
          waves[1].setAttribute(
            "d",
            plot((x) => 0.5 + 0.46 * Math.abs(sine(x)), [12, 26, 140, 94], 160),
          );
          waves[2].setAttribute(
            "d",
            plot((x) => 0.8 * Math.abs(sine(x)), [12, 26, 140, 94], 160),
          );
          waves[3].setAttribute(
            "d",
            plot((x) => 0.88 - 0.07 * wrap((x * 2 - go) * 2 - 0.45), [12, 26, 140, 94], 160),
          );
          waves[4].setAttribute(
            "d",
            plot((x) => (wrap(x * 5 - go * 3) < 0.5 ? 1 : 0), [2, 52, 54, 40], 200),
          );
          small.setAttribute(
            "d",
            plot((x) => (wrap(x * 5 - go * 3) < 0.5 ? 1 : 0), [108, 64, 52, 16], 200),
          );
          waves[5].setAttribute(
            "d",
            plot((x) => 0.62 + 0.006 * Math.sin(x * 60 - t * 9), [12, 26, 140, 94], 160),
          );
        };
      },
    },
  };

  const how = $("how"),
    howBox = $("how-figure");
  let howPart = "",
    howMoves = null,
    howStep = null,
    howFrom = 0;
  /** Which of the drawings belongs to a part: a disk that spins does not work like one with chips. */
  const howOf = (key) => {
    const sign = signOf(key);
    if (sign === "disks") return meta.disks[scene.unit]?.kind === "HDD" ? "hdd" : "ssd";
    return sign === "psu" && meta.portable ? "psu" : sign;
  };
  /** Fills the four steps of the part that is alone. */
  function renderHow() {
    const kind = lonePart && howOf(lonePart);
    how.hidden = !HOW[kind];
    if (how.hidden || kind === howPart) return;
    howPart = kind;
    howStep = narrow.matches ? 0 : null;
    const { steps, draw } = HOW[kind],
      zones = steps.map((_, i) => shape("g", { class: "zone", transform: `translate(${i * ZONE + 9} 0)` })),
      all = shape("g"),
      arrows = times(3, (k) => path(`M${(k + 1) * ZONE - 6} 64l7 7-7 7`, "next"));
    const paper = shape("svg", { class: "how-paper", "aria-hidden": "true" }, ...zones, all, ...arrows);
    howBox.replaceChildren(paper);
    howMoves = draw(zones, all);
    howFrom = performance.now();
    $("how-steps").replaceChildren(
      ...steps.map(([name, text], i) => {
        const button = el("button", { type: "button" }, el("b", {}, String(i + 1)), name);
        button.addEventListener("click", () => chooseStep(howStep === i && !narrow.matches ? null : i));
        return el("li", {}, button, el("p", {}, text));
      }),
    );
    chooseStep(howStep);
    howMoves(1.1); // a moment in which there is something to see, for whoever wants no movement
  }
  /** Points at one of the steps, or at none. On a phone there is only room for one of them. */
  function chooseStep(step) {
    howStep = step;
    const paper = howBox.firstChild,
      one = narrow.matches;
    if (!paper) return;
    paper.setAttribute("viewBox", one ? `${(step ?? 0) * ZONE} 0 ${ZONE} ${TALL}` : `0 0 ${ZONE * 4} ${TALL}`);
    paper.querySelectorAll(".zone").forEach((zone, i) => zone.classList.toggle("dim", step != null && i !== step));
    [...$("how-steps").children].forEach((li, i) => {
      li.classList.toggle("now", i === step);
      li.firstChild.setAttribute("aria-pressed", i === step);
    });
  }
  narrow.addEventListener("change", () => {
    if (howPart) chooseStep(narrow.matches ? (howStep ?? 0) : null);
  });
  /** It only moves while somebody looks at it. */
  let howRuns = false;
  function moveHow(now = performance.now()) {
    howRuns = howMoves != null && lonePart != null && goesByItself() && onScreen.has("how");
    if (!howRuns) return;
    howMoves(Math.max(now - howFrom, 0) / 1000); // a picture can have begun before
    paced(30, moveHow);
  }
  new IntersectionObserver(([{ isIntersecting }]) => {
    onScreen[isIntersecting ? "add" : "delete"]("how");
    if (!howRuns) moveHow();
  }).observe(how);

  return { render: renderHow };
})();
