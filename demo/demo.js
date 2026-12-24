"use strict";
// The page without wattscope behind it: this answers in its place, with four minutes recorded on a
// real PC. The days before and the programs are made up, and the page says so.
globalThis.wattscopeDemo = true; // boot.js asks for it: otherwise this would be a phone
(() => {
  const HOUR = 3600,
    DAY = 24 * HOUR,
    now = () => Math.floor(Date.now() / 1000),
    es = () => (localStorage.getItem("wattscope.lang") ?? navigator.language).startsWith("es");
  /** The same numbers for everybody and every time. */
  const chance = (seed) => {
    const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
    return x - Math.floor(x);
  };
  const listeners = new Set(),
    started = now(),
    round = (v, d = 2) => Number(v.toFixed(d));
  let data = null,
    edition = 1,
    spent = [0, 0, 0, 0, 0, 0, 0, 0],
    hour = null,
    session = null;
  const finished = [],
    LINES = 300,
    flags = [];

  /* What it answers with: some weeks of an ordinary PC. */
  const PROGRAMS = [
    ["", ""],
    ["game.exe", "Juego de ejemplo"],
    ["editor.exe", "Editor de video"],
    ["browser.exe", "Navegador"],
    ["windows", "Windows"],
  ];
  /** `[cpu, gpu, ram, rest]` in watts and how much of that hour the PC was on, or null. */
  function habit(t) {
    const at = new Date(t * 1000),
      h = at.getHours(),
      weekend = at.getDay() % 6 === 0,
      day = Math.floor(t / DAY),
      luck = chance(day * 31 + h);
    if (h < 9 || (h < 15 && !weekend && luck < 0.45) || chance(day) < 0.08) return null;
    const game = h >= 20 || (weekend && h >= 16),
      busy = game && chance(day + 5) > 0.3;
    return {
      watts: busy ? [62 + 14 * luck, 235 + 60 * luck, 4.1, 34] : [38 + 9 * luck, 36 + 14 * luck, 3.2, 27],
      on: luck < 0.12 ? 0.5 : 1,
      busy,
      alone: !busy && luck > 0.86,
    };
  }
  const rowOf = (t, { watts, on, busy, alone }) => {
    const [cpu, gpu, ram, rest] = watts.map((w) => w * on),
      measured = cpu + gpu + ram,
      seconds = on * HOUR,
      old = t < thisHour() - 16 * DAY ? [7, 0] : [0, 0],
      warm = (busy ? [68, 63] : [52, 44]).map((c, i) => c + old[i] + Math.round(2 * chance(t + i)));
    return [
      t,
      ...[measured, measured, (measured + rest * 0.7) * 1.07, (measured + rest * 1.4) * 1.1, cpu, gpu, ram, rest].map(
        (v) => round(v),
      ),
      seconds,
      alone ? seconds : 0,
      alone ? round(measured) : 0,
      ...warm.flatMap((c, i) => [c, seconds, c + 6 - i]),
    ];
  };
  const thisHour = () => {
    const at = new Date();
    at.setMinutes(0, 0, 0);
    return at.getTime() / 1000;
  };
  function history(since) {
    const rows = [];
    for (let t = thisHour() - 100 * DAY; t < thisHour(); t += HOUR) {
      const one = t >= since && habit(t);
      if (one) rows.push(rowOf(t, one));
    }
    return [...rows, ...(hour ? [hour] : [])];
  }
  function programs(from, to) {
    const rows = [];
    for (const [t, measured, , least, most, cpu, gpu] of history(from)) {
      if (t >= to) continue;
      const one = habit(t),
        quiet = [30 * (cpu / (one?.watts[0] ?? cpu)), 28 * (gpu / (one?.watts[1] ?? gpu))].map((v) =>
          Math.min(v, cpu, gpu),
        ),
        own = [cpu - quiet[0], gpu - quiet[1]];
      const parts = one?.busy
          ? [
              [1, 0.78, 0.94],
              [3, 0.12, 0.04],
              [4, 0.1, 0.02],
            ]
          : [
              [2, 0.5, 0.6],
              [3, 0.35, 0.36],
              [4, 0.15, 0.04],
            ],
        main = parts[0][0];
      rows.push([t, 0, 0, 0, 0, 0, 0, 0, round(quiet[0]), round(quiet[1]), 0, 0]);
      for (const [place, a, b] of parts) {
        const share = place === main ? 0.7 : place === 3 ? 0.3 : 0;
        rows.push([
          t,
          place,
          share * HOUR,
          ...[measured, measured, least, most].map((v) => round(v * share)),
          share ? round(measured * 1.35, 1) : 0,
          round(own[0] * a),
          round(own[1] * b),
          round((own[0] * a + own[1] * b) * 1.4, 1),
          HOUR,
        ]);
      }
    }
    return { names: PROGRAMS, quietest: [30, 28], rows };
  }
  /** The same hours, every five minutes. */
  function detail(from, to) {
    const rows = [],
      end = Math.min(to, thisHour()); // of the current one there is only what this page has read
    for (let t = from; t < end; t += 300) {
      const one = habit(Math.floor(t / HOUR) * HOUR),
        at = t % HOUR;
      if (!one || (one.on === 0.5 && at >= 900 && at < 2700)) continue;
      const shake = (0.8 + 0.4 * chance(t / 300)) * (one.busy && chance(t / 300 + 7) > 0.92 ? 1.35 : 1),
        row = rowOf(t, { ...one, on: 1 / 12, watts: one.watts.map((w, i) => (i > 1 ? w : w * shake)) });
      rows.push(row.map((v, i) => (i && i % 3 === 0 && i > 11 ? v + Math.round(3 * chance(t + i)) : v)));
    }
    return hour && from <= hour[0] && to > hour[0]
      ? [...rows, [Math.max(now() - hour[9], hour[0]), ...hour.slice(1)]]
      : rows;
  }
  /** Each time that it was left on: the hours in a row with nobody there. */
  function unused(since) {
    const times = [];
    for (const row of history(since))
      if (row[10]) {
        const last = times.at(-1)?.at(-1);
        if (last && row[0] - last[0] === HOUR) times.at(-1).push(row);
        else times.push([row]);
      }
    return { can: true, after: 0, times };
  }
  /** Off in the hours that the history does not have, and asleep for a while on some days. */
  function uptime() {
    const since = thisHour() - 100 * DAY,
      gaps = [];
    for (let t = since, off = null; t <= thisHour(); t += HOUR) {
      const one = t === thisHour() || habit(t),
        shift = Math.floor(chance(t) * 1500);
      if (!one) off ??= t - shift;
      else if (off != null) {
        gaps.push([off, t - 600 + (shift % 500), chance(off) > 0.96 ? "cut" : "off"]);
        off = null;
      } else if (one.on === 0.5) gaps.push([t + 900, t + 2700, "asleep"]);
    }
    return { since, gaps };
  }
  function trend(span) {
    const step = Math.max(Math.round(span / 360 / 10) * 10, 10),
      points = [],
      end = Math.floor(now() / step) * step;
    for (let t = end - span; t < end; t += step) {
      if (t >= end - HOUR) {
        // the last hour goes on from what is being shown
        const few = Array.from(
            { length: 10 },
            (_, i) => data.readings[(Math.floor(t / step) * 10 + i) % data.readings.length][0],
          ),
          mean = (pick) => few.reduce((sum, s) => sum + pick(s), 0) / few.length,
          sums = few.map((s) => s.measured + 42);
        points.push([
          t,
          ...[(s) => s.cpu[0], (s) => s.gpus[0][0], (s) => s.ram[0]].map((pick) => round(mean(pick))),
          42,
          round(Math.min(...sums)),
          round(Math.max(...sums)),
          Math.round(mean((s) => s.heat[0])),
          Math.round(mean((s) => s.heat[1])),
        ]);
        continue;
      }
      const one = habit(Math.floor(t / HOUR) * HOUR) ?? { watts: [36, 34, 3, 26], busy: false },
        shake = 0.85 + 0.3 * chance(t / step),
        values = one.watts.map((w, i) => round(i > 1 ? w : w * shake)),
        all = values.reduce((a, b) => a + b, 0);
      points.push([t, ...values, round(all * 0.92), round(all * 1.09), one.busy ? 68 : 52, one.busy ? 63 : 44]);
    }
    return { step, points };
  }
  /** Two months that ended last week. */
  function billOfExample() {
    const day = (ago) => {
      const at = new Date((now() - ago * DAY) * 1000);
      return [at.getFullYear(), at.getMonth() + 1, at.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
    };
    return `${day(67)}|${day(7)}|412|${es() ? 74000 : 78}`;
  }
  const trials = {
    running: null,
    done: [
      {
        start: started - 2 * DAY,
        end: "done",
        limits: [95, 85],
        stages: [
          {
            stage: "rest",
            watts: 60.2,
            top: 70.1,
            cpu: 30.8,
            gpu: 27.6,
            total: [74.7, 121],
            outlet: [84.1, 137],
            heat: [47, 32],
          },
          {
            stage: "cpu",
            watts: 123.9,
            top: 124.6,
            cpu: 95.4,
            gpu: 26.6,
            total: [141.5, 194],
            outlet: [155.6, 212],
            heat: [88, 32],
          },
          {
            stage: "gpu",
            watts: 459.3,
            top: 460.9,
            cpu: 33.8,
            gpu: 423.7,
            total: [473.9, 520],
            outlet: [502.3, 559],
            heat: [58, 61],
          },
          {
            stage: "both",
            watts: 526,
            top: 531.1,
            cpu: 98.4,
            gpu: 425.7,
            total: [543.8, 597],
            outlet: [578.1, 645],
            heat: [88, 68],
          },
        ],
      },
    ],
  };
  const tops = {},
    record = (part, watts, celsius) => {
      const last = (tops[part] ??= [null, null, null, null]),
        at = Date.now();
      if (watts > (last[0] ?? 0)) last.splice(0, 2, round(watts, 1), at);
      if (celsius > (last[2] ?? 0)) last.splice(2, 2, celsius, at);
    };

  /* The live stream. */
  const send = (event, value) => {
    const data = JSON.stringify(value);
    for (const each of listeners) each.tell(event, data);
  };
  /** What the recording does not have, because it is older. */
  const SIX_CORES = Array.from({ length: 6 }, (_, i) => [0, [2 * i, 2 * i + 1]]);
  const meta = () => ({
    version: "demo",
    history: 0,
    cores: SIX_CORES,
    graphics: null,
    tdp: [65, 65],
    form: "desktop",
    seems: "desktop",
    lang: data.meta.config.lang || (es() ? "es" : "en"),
    update: { checked: null, version: null, newer: false, error: null },
    window: { able: false, own: false },
    ...data.meta,
  });
  const sessions = () => ({ since: started * 1000, parts: tops, running: session, edition });
  let at = 0;
  function reading(t) {
    const [sample, detail] = data.readings[at++ % data.readings.length],
      [least, most] = sample.outlet,
      step = 1 / HOUR,
      screens = data.meta.config.monitors ? sample.monitor : null;
    const outlet = screens ? sample.outlet : sample.outlet.map((w, i) => round(w - sample.monitor[i]));
    const used = [
      sample.measured,
      sample.measured,
      least,
      most,
      sample.cpu[0],
      sample.gpus[0][0],
      sample.ram[0],
      30,
    ].map((w) => w * step);
    spent = spent.map((all, i) => all + used[i]);
    if (hour?.[0] !== thisHour()) hour = rowOf(thisHour(), { watts: [0, 0, 0, 0], on: 0 });
    used.forEach((wh, i) => {
      hour[i + 1] = round(hour[i + 1] + wh, 4);
    });
    hour[9]++;
    [
      [12, sample.heat[0]],
      [15, sample.heat[1]],
    ].forEach(([i, c]) => {
      hour[i] = c;
      hour[i + 1]++;
      hour[i + 2] = Math.max(hour[i + 2], c);
    });
    [
      ["total", sample.measured],
      ["cpu", sample.cpu[0], sample.heat[0]],
      ["gpu0", sample.gpus[0][0], sample.heat[1]],
      ["ram", sample.ram[0], 42],
    ].forEach((one) => record(...one));
    detail.own = [(t - started) * 4 + 900, (t - started) * 1000 + 60_000, 25e6, 4096]; // as on the PC of the recording
    return [
      {
        t: t * 1000,
        front: 1,
        graphics: null,
        naps: sample.gpus.map(() => "awake"),
        learned: 0,
        memory: 0,
        hwinfo_age: 400,
        plug_age: null,
        ...sample,
        outlet,
        monitor: screens,
        used: spent.map((v) => round(v, 4)),
        hour,
      },
      detail,
    ];
  }
  class Stream extends EventTarget {
    static CLOSED = 2;
    static OPEN = 1;
    readyState = 0;
    constructor() {
      super();
      ready.then(() => {
        this.readyState = 1;
        listeners.add(this);
        this.onopen?.();
        this.tell("meta", JSON.stringify(meta()));
        this.tell("trial", JSON.stringify(trials));
        this.tell("alerts", "[]");
        this.tell("marks", JSON.stringify(flags));
        for (let i = LINES; i > 0; i--) this.push(now() - i);
        this.tell("sessions", JSON.stringify(sessions()));
      });
    }
    push(t) {
      const [sample, detail] = reading(t);
      this.tell("detail", JSON.stringify(detail));
      this.onmessage?.({ data: JSON.stringify(sample) });
    }
    tell(event, text) {
      this.dispatchEvent(new MessageEvent(event, { data: text }));
    }
    close() {
      this.readyState = 2;
      listeners.delete(this);
    }
  }
  setInterval(() => {
    for (const each of listeners) each.push(now());
  }, 1000);

  /* The rest of what the page asks for. */
  const reply = (body, status = 200) =>
    new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  const NOT_HERE = () =>
    reply(
      es()
        ? "Esto es una demo: acá no se guarda ni se mide nada. En tu PC sí."
        : "This is a demo: nothing is saved or measured here. On your PC it is.",
      400,
    );
  const POSTS = {
    "/config"(body) {
      const changes = Object.fromEntries(
        body
          .split("\n")
          .filter(Boolean)
          .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]),
      );
      if (["psu", "plug", "phone", "gpu_w"].some((key) => changes[key] && changes[key] !== data.meta.config[key]))
        return NOT_HERE();
      Object.assign(data.meta.config, changes);
      send("meta", meta());
      return reply("");
    },
    "/finish"(body) {
      const at = now();
      send("finish", body === "off" ? null : { since: at, sleep: body === "sleep", done: null });
      return reply("");
    },
    "/mark"(body) {
      const [what, which, time, text = "", sort = ""] = body.split("\n"),
        i = flags.findIndex(([t]) => String(t) === which);
      if (i >= 0) flags.splice(i, 1);
      if (what === "put") flags.push([Number(time), text.trim(), sort]);
      flags.sort(([a], [b]) => a - b);
      send("marks", flags);
      return reply("");
    },
    "/session"(body) {
      const [what, ...rest] = body.split("\n");
      if (what === "start")
        session = { start: Date.now(), before: spent.map((v) => round(v, 4)), auto: null, parts: {} };
      else if (what === "finish" && session) {
        finished.push({
          start: session.start,
          end: Date.now(),
          name: "",
          energy: spent.map((v, i) => round(v - session.before[i], 4)),
          parts: structuredClone(tops),
        });
        session = null;
        edition++;
      } else if (what === "name") {
        const one = finished.find(({ start }) => String(start) === rest[0]);
        if (one) one.name = rest[1] ?? "";
        edition++;
      } else if (what === "delete") {
        const i = finished.findIndex(({ start }) => String(start) === rest[0]);
        if (i >= 0) finished.splice(i, 1);
        edition++;
      }
      send("sessions", sessions());
      return reply("");
    },
  };
  const plain = globalThis.fetch.bind(globalThis);
  const ready = plain("readings.json")
    .then((res) => res.json())
    .then((json) => {
      data = json;
      data.meta.config = {
        card_fans: "",
        card_lights: "",
        strips: "",
        case_name: "",
        card_long: "",
        form: "",
        ...data.meta.config,
      }; // newer than the recording
      Object.assign(data.meta.config, {
        lang: es() ? "es" : "en",
        every: "1",
        tariff: es() ? "150" : "0.17",
        currency: es() ? "ARS" : "USD",
        programs: "on",
        bill: billOfExample(),
        welcome: sessionStorage.getItem("wattscope.demo") ? "done" : "",
      });
      sessionStorage.setItem("wattscope.demo", "seen");
      flags.push(
        [
          thisHour() - 16 * DAY + 1500,
          es() ? "Cambié la pasta térmica (ejemplo)" : "Changed the thermal paste (example)",
          "cool",
        ],
        [thisHour() - 5 * 30 * DAY, es() ? "Le saqué el polvo (ejemplo)" : "Took the dust out (example)", "clean"],
      );
      flags.sort(([a], [b]) => a - b);
      PROGRAMS.splice(
        1,
        3,
        ...(es()
          ? [
              ["game.exe", "Juego de ejemplo"],
              ["editor.exe", "Editor de video"],
              ["browser.exe", "Navegador"],
            ]
          : [
              ["game.exe", "Example game"],
              ["editor.exe", "Video editor"],
              ["browser.exe", "Browser"],
            ]),
      );
    });
  globalThis.fetch = async (path, { method = "GET", body = "" } = {}) => {
    await ready;
    if (method === "POST") return POSTS[path]?.(body) ?? NOT_HERE();
    if (path === "/psus") return plain("psus.txt");
    if (path === "/version") return reply("wattscope demo");
    if (path === "/sessions") return reply(finished);
    if (path === "/uptime") return reply(uptime());
    if (path === "/phone") return reply({ open: false, home: null, away: null, firewall: "open", devices: [] });
    const [kind, what = ""] = path.split("?"),
      [from, to] = what.split("-");
    if (kind === "/history") return reply(history(Number(what)));
    if (kind === "/detail") return reply(detail(Number(from), Number(to)));
    if (kind === "/unused") return reply(unused(Number(what)));
    if (kind === "/trend") return reply(trend(Number(what)));
    if (what === "used") return reply(PROGRAMS.slice(1, 4));
    if (what === "now") {
      const { cpu, gpus } = data.readings[at % data.readings.length][0];
      return reply([
        ["game.exe", PROGRAMS[1][1], round((cpu[0] - 30) * 0.8, 1), round(Math.max(gpus[0][0] - 28, 0) * 0.93, 1)],
        ["browser.exe", PROGRAMS[3][1], 3.1, 6.4],
        ["windows", "Windows", 1.6, 1.1],
      ]);
    }
    if (from === "front")
      return reply({
        names: PROGRAMS,
        spans: [
          [now() - Number(to), now() - Number(to) * 0.4, 3],
          [now() - Number(to) * 0.4, now(), 1],
        ],
      });
    if (kind === "/programs") return reply(programs(Number(from), Number(to)));
    return NOT_HERE();
  };
  globalThis.EventSource = Stream;

  /* What this is, always in sight. */
  addEventListener("DOMContentLoaded", () => {
    const say = document.createElement("p"),
      link = document.createElement("a");
    say.className = "demo-say";
    say.append(
      es()
        ? "Demo: lecturas grabadas en una PC real. El historial y los programas son de ejemplo. "
        : "Demo: readings recorded on a real PC. The history and the programs are made up. ",
    );
    link.href = "https://github.com/wolkowyski/wattscope/releases/latest";
    link.textContent = es() ? "Descargarlo para la tuya" : "Download it for yours";
    say.append(link);
    document.body.prepend(say);
  });
})();
