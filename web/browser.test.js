// The page in a real browser: that it opens without a mistake, fits, can be read and does what it
// says, in both languages and from a phone to a big monitor. It uses the demo and the Chrome or the
// Edge that is installed: see scripts/browser.js.
// Run it with `node --test web/browser.test.js`.
const { describe, test, before, after } = require("node:test");
const assert = require("node:assert");
const { program, start, stop, open, wait } = require("../scripts/browser.js");

const skip = !program && "there is no Chrome nor Edge here";
const PAGES = {
  es: ["ahora", "historial", "tu-pc", "bienvenida", "pantalla", "obs"],
  en: ["now", "history", "your-pc", "welcome", "screen", "obs"],
};
before(() => (skip ? null : start()));
after(stop);

/** What is on the page and should never be: a figure that could not be worked out, or an object where a text goes. */
const LEFTOVERS = /\bundefined\b|\bNaN\b|\[object |\bnull\b|Infinity/;
const texts = () => document.body.innerText;
/** What sticks out of the window, or nothing. */
const outside = () =>
  document.documentElement.scrollWidth <= innerWidth
    ? []
    : [
        `${document.documentElement.scrollWidth} px`,
        ...[...document.querySelectorAll("body *")]
          .filter(
            (node) =>
              node.checkVisibility() &&
              node.getBoundingClientRect().right > innerWidth + 1 &&
              !node.closest(".slides, svg"),
          )
          .map(
            (node) => `${node.tagName}#${node.id}.${node.className} ${Math.round(node.getBoundingClientRect().right)}`,
          )
          .slice(0, 6),
      ];
/** The same once everything is in its place: the mark of the menu takes a moment to slide there. */
async function overflow(tab) {
  let found = [];
  for (let i = 0; i < 15; i++) {
    found = await tab.run(outside);
    if (!found.length) break;
    await wait(100);
  }
  return found;
}

describe("the page in a browser", { skip, concurrency: 4 }, () => {
  for (const lang of ["es", "en"])
    test(`every page opens in ${lang} without a mistake`, async () => {
      const tab = await open({ keep: { "wattscope.lang": lang } });
      for (const slug of PAGES[lang]) {
        await tab.go(slug);
        const text = await tab.run(texts);
        assert.ok(text.length > 40, `${slug} is empty`);
        assert.doesNotMatch(text, LEFTOVERS, slug);
        assert.equal(await tab.run(() => document.documentElement.lang), lang);
        assert.deepEqual(tab.wrong, [], slug);
      }
      // The groups of Your PC, one by one.
      await tab.go(PAGES[lang][2]);
      for (const href of await tab.run(() => [...document.querySelectorAll("#side a")].map((a) => a.hash))) {
        await tab.run((to) => {
          location.hash = to;
        }, href);
        await wait(200);
        assert.doesNotMatch(await tab.run(texts), LEFTOVERS, href);
      }
      assert.deepEqual(tab.wrong, []);
      await tab.close();
    });

  test("it fits from a phone to a big monitor", async () => {
    await Promise.all(
      ["ahora", "historial", "tu-pc", "bienvenida", "sources", "whatif", "parte-gpu0"].map(async (slug) => {
        const tab = await open();
        await tab.go(slug);
        for (const width of [2400, 1366, 1100, 1024, 860, 640, 390, 340]) {
          await tab.resize(width);
          assert.deepEqual(await overflow(tab), [], `${slug} is wider than a window of ${width}`);
        }
        await tab.close();
      }),
    );
  });

  /** What is pressed and is too low for a finger. The links inside a text are as tall as the text. */
  const tiny = () =>
    [...document.querySelectorAll("main :is(button, select, summary, label.check), #menu a, .prefs button")]
      .filter((node) => node.checkVisibility({ visibilityProperty: true }) && node.getBoundingClientRect().height < 24)
      .map((node) => `${node.tagName}#${node.id} ${node.textContent.trim().slice(0, 20)}`);
  test("a phone sees its own page, and only what it may", async () => {
    const tab = await open({ width: 390, height: 844, phone: true });
    for (const slug of ["ahora", "historial", "tu-pc"]) {
      await tab.go(slug);
      assert.ok(await tab.run(() => remote && pocket));
      assert.deepEqual(
        await tab.run(() =>
          [...document.querySelectorAll(".only-pc")]
            .filter((node) => node.checkVisibility())
            .map((node) => node.id || node.className),
        ),
        [],
        slug,
      );
      assert.doesNotMatch(await tab.run(texts), LEFTOVERS, slug);
      assert.deepEqual(await overflow(tab), [], `${slug} is wider than the phone`);
      assert.deepEqual(await tab.run(tiny), [], `${slug} has something too small for a finger`);
    }
    await tab.run(() => {
      location.hash = "looks";
    });
    assert.deepEqual(await tab.run(tiny), []);
    assert.deepEqual(tab.wrong, []);
    await tab.close();
  });

  /* Other kinds of PC, that no one of ours is: what Windows would say about them, over the readings of the demo. */
  const NONE = [null, "none", null],
    about = (lo, hi) => [(lo + hi) / 2, "est", null, lo, hi],
    measured = (watts) => [watts, "meas", "Windows Energy Meter"];
  const BLANK = { psu: "", psu_w: "", fans: "", monitors: "", case: "", case_name: "", card_long: "" },
    COLD = {
      heat: [null, null],
      rpm: [],
      busy: [],
      hwinfo: "closed",
      hwinfo_ms: null,
      hwinfo_age: null,
      monitor: null,
      rest: null,
    };
  const KINDS = {
    "a PC without a single sensor": [
      {
        gpus: ["AMD Radeon RX 6600"],
        cards: [{ maker: null, watts: null }],
        gpu_needs_limit: true,
        psu: null,
        cores: [],
        monitors: [],
        ram: [],
        disks: [],
        config: { ...BLANK, tariff: "", programs: "" },
      },
      {
        ...COLD,
        cpu: NONE,
        cores: [],
        gpus: [NONE],
        ram: NONE,
        disks: NONE,
        fans: about(0.3, 9),
        board: NONE,
        measured: 0,
        total: null,
        loss: null,
        outlet: null,
      },
    ],
    "a laptop on its battery": [
      {
        gpus: ["NVIDIA GeForce RTX 4060 Laptop GPU"],
        form: "laptop",
        seems: "laptop",
        psu: null,
        graphics: "Intel(R) UHD Graphics",
        config: BLANK,
      },
      {
        ...COLD,
        cpu: measured(14.2),
        graphics: 1.2,
        gpus: [about(0, 1)],
        naps: ["off"],
        ram: about(1.4, 4),
        disks: about(0.1, 2),
        fans: NONE,
        board: about(8, 14),
        measured: 14.2,
        battery: [28.4, 63, null],
        total: [28.4, 28.4],
        loss: null,
        outlet: null,
        rest: [12, 13],
      },
    ],
    "a mini PC with only estimates": [
      {
        gpus: [],
        cards: [],
        form: "mini",
        seems: "mini",
        psu: null,
        tdp: [28, 28],
        cores: [],
        monitors: [],
        usb: [1, 0.5],
        config: BLANK,
      },
      {
        ...COLD,
        cpu: about(12, 40),
        cores: [],
        gpus: [],
        naps: [],
        ram: about(1.4, 6),
        memory: 640,
        disks: about(0.8, 7),
        fans: NONE,
        board: about(10, 26),
        measured: 0,
        total: [24, 79],
        loss: [5, 20],
        efficiency: [72, 86],
        outlet: [29, 99],
      },
    ],
    "two video cards and many cores": [
      {
        gpus: ["NVIDIA GeForce RTX 5090", "NVIDIA GeForce RTX 5090"],
        cards: [
          { maker: "ASUS", watts: 575 },
          { maker: "MSI", watts: 575 },
        ],
        cores: Array.from({ length: 24 }, (_, i) => [i < 8 ? 1 : 0, [i]]),
        config: {},
      },
      {
        cpu: measured(253),
        cores: Array(24).fill(9.5),
        gpus: [measured(575), measured(563)],
        naps: ["awake", "awake"],
        measured: 1394,
        total: [1450, 1500],
        loss: [90, 130],
        efficiency: [91, 94.5],
        outlet: [1540, 1630],
      },
    ],
  };
  /** Puts one of them in the place of the PC of the demo. */
  function become([kind, reading]) {
    const from = globalThis.demoEvents ?? events, // on a phone, what the demo says before it is closed
      { onmessage, tell } = from,
      dress = (all) => ({ ...all, ...kind, config: { ...all.config, ...kind.config } });
    from.onmessage = ({ data }) => {
      const all = JSON.parse(data);
      onmessage({
        data: JSON.stringify({ ...all, ...reading, used: reading.measured ? all.used : [0, 0, ...all.used.slice(2)] }),
      });
    };
    from.tell = (name, text) => {
      const all = JSON.parse(text);
      if (name === "detail") all.gpus = kind.gpus.map(() => all.gpus[0]);
      tell.call(from, name, JSON.stringify(name === "meta" ? dress(all) : all));
    };
    samples = [];
    from.tell("meta", JSON.stringify(meta));
    for (let i = 5; i > 0; i--) from.push(Math.floor(Date.now() / 1000) - i);
  }
  for (const [name, kind] of Object.entries(KINDS))
    test(name, async () => {
      for (const phone of [false, true]) {
        const tab = await open({ width: phone ? 390 : 1366, phone });
        for (const slug of ["ahora", "historial", "tu-pc", ...(phone ? [] : ["sources", "bienvenida"])]) {
          await tab.go(slug);
          await tab.run(become, kind);
          await wait(300);
          // Drawn from the new readings, and each estimate says that it is one.
          if (slug === "ahora")
            await tab.until(() =>
              SERIES.filter(({ item }) => !item.hidden).every(
                (ser) => ser.value.textContent.startsWith("≈") === isEstimated(ser, samples.at(-1)),
              ),
            );
          assert.doesNotMatch(await tab.run(texts), LEFTOVERS, slug);
          assert.deepEqual(await overflow(tab), [], `${slug} does not fit`);
        }
        assert.deepEqual(tab.wrong, []);
        await tab.close();
      }
    });

  test("a laptop is drawn too, whatever was chosen before for a case", async () => {
    const tab = await open({ drawn: true, width: 1200, keep: { "wattscope.air": "on" } });
    await tab.go("inside");
    await tab.run(() => openBuilder(true));
    await tab.run(become, KINDS["a laptop on its battery"]);
    await tab.until(() => !scene.building);
    assert.deepEqual(await tab.run(() => [!!pc3d, $("plan-air").hidden]), [true, true]);
    await tab.run(() => {
      for (const button of document.querySelectorAll(".moves button"))
        if (button.checkVisibility() && !button.disabled) button.click();
      drawScene(0, 0.5);
    });
    assert.deepEqual(tab.wrong, []);
    await tab.close();
  });

  /** Texts that are hard to read on what they have behind, by the rule AA of WCAG. */
  function faint() {
    const pen = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    const colour = (text) => {
      pen.clearRect(0, 0, 1, 1);
      pen.fillStyle = "#000";
      pen.fillStyle = text;
      pen.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
      return [r, g, b, a / 255];
    };
    const light = (rgb) => {
      const [r, g, b] = rgb.map((v) => {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const over = (top, under) => under.map((v, i) => v * (1 - top[3]) + top[i] * top[3]);
    const paper = colour(getComputedStyle(document.documentElement).getPropertyValue("--paper").trim()).slice(0, 3),
      found = new Set();
    for (const node of document.querySelectorAll("body *")) {
      if (
        node.closest("svg, canvas, [aria-hidden=true], :disabled") ||
        !node.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ||
        ![...node.childNodes].some((child) => child.nodeType === 3 && child.data.trim())
      )
        continue;
      const style = getComputedStyle(node),
        behind = [];
      for (let up = node; up; up = up.parentElement) {
        const back = colour(getComputedStyle(up).backgroundColor);
        if (back[3]) behind.unshift(back);
        if (back[3] > 0.99) break;
      }
      const back = behind.reduce((under, top) => over(top, under), paper),
        [bright, dark] = [light(over(colour(style.color), back)), light(back)].sort((a, b) => b - a),
        size = parseFloat(style.fontSize);
      if ((bright + 0.05) / (dark + 0.05) < (size >= 24 || (size >= 18.7 && style.fontWeight >= 700) ? 3 : 4.5))
        found.add(`${node.tagName}.${node.className} "${node.textContent.trim().slice(0, 30)}"`);
    }
    return [...found];
  }
  test("everything can be read, with every ink and by day and by night", async () => {
    await Promise.all(
      ["ahora", "historial", "tu-pc", "sources", "bienvenida", "whatif", "parte-cpu"].map(async (slug) => {
        const tab = await open({ height: 1400 });
        await tab.go(slug);
        for (const theme of ["light", "dark"])
          for (const palette of ["ink", "blueprint", "sepia", "contrast"]) {
            await tab.run(
              (dress) => {
                Object.assign(document.documentElement.dataset, dress);
              },
              { theme, palette },
            );
            await wait(450); // some colours change little by little
            assert.deepEqual(await tab.run(faint), [], `${slug}, ${theme}, ${palette}`);
          }
        await tab.close();
      }),
    );
  });

  test("the drawing of the PC is drawn, with each of its paints", async () => {
    const tab = await open({ width: 1000, height: 800, drawn: true });
    await tab.go("inside");
    assert.ok(await tab.run(() => !!pc3d), "WebGL 2 does not start");
    for (const paint of ["real", "watts", "temp", "use"]) {
      const { inked, error } = await tab.run(async (value) => {
        document.querySelector(`#paint [value="${value}"]`).click();
        Object.assign(scene, { apart: 0, power: 1 });
        drawScene(0, 0.5);
        const paper = document.createElement("canvas"),
          pen = paper.getContext("2d");
        [paper.width, paper.height] = [100, 80];
        pen.drawImage(plan, 0, 0, 100, 80);
        const dots = pen.getImageData(0, 0, 100, 80).data;
        let inked = 0;
        for (let i = 0; i < dots.length; i += 4)
          if (dots[i + 3] > 200 && dots[i] + dots[i + 1] + dots[i + 2] > 60) inked++;
        return { inked: inked / 8000, error: plan.getContext("webgl2").getError() };
      }, paint);
      assert.equal(error, 0, paint);
      assert.ok(inked > 0.05, `${paint}: only ${Math.round(inked * 100)} % of the drawing has something`);
    }
    assert.deepEqual(tab.wrong, []);
    await tab.close();
  });

  test("each part has its own address, with something to try, and going back returns to the whole PC", async () => {
    for (const phone of [false, true]) {
      const tab = await open({ width: phone ? 390 : 1366, phone, drawn: !phone });
      await tab.go("parte-ram"); // from outside, straight to it
      await tab.until(
        () => lonePart === "ram" && !$("lesson").hidden && $("lesson-title").textContent === "Memoria RAM",
      );
      await tab.run(() => {
        history.replaceState(null, "", "#ahora");
        route();
      });
      for (const key of await tab.run(() => partKeys())) {
        await tab.run((k) => choosePart(k), key);
        await tab.until(
          (k) =>
            location.hash === `#parte-${k}` &&
            $("lesson").dataset.part === k &&
            $("try-say").textContent.length > 20 &&
            $("lesson-why").textContent.length > 60 &&
            $("how-steps").children.length === 4 &&
            $("how-figure").querySelectorAll(".zone").length === 4,
          key,
        );
        // Whatever is chosen, it says something that makes sense.
        for (const place of [0, 1]) {
          await tab.run((end) => {
            for (const input of $("try-controls").querySelectorAll("input[type=range]")) {
              input.value = end ? input.max : input.min;
              input.dispatchEvent(new Event("input"));
            }
          }, place);
          assert.doesNotMatch(await tab.run(() => $("lesson").innerText + $("lesson-more").innerText), LEFTOVERS, key);
        }
        await tab.run(() => {
          if (!$("part-open").hidden) $("part-open").click();
        });
        await wait(150);
        assert.deepEqual(await overflow(tab), [], `${key} does not fit`);
        if (phone) assert.deepEqual(await tab.run(tiny), [], key);
      }
      await tab.run(() => $("part-back").click());
      await tab.until(() => !lonePart && $("lesson").hidden && location.hash === "#ahora");
      if (!phone) await tab.until(() => !scene.part && scene.lone === 0);
      // One that this PC does not have shows the whole of it.
      await tab.run(() => {
        location.hash = "parte-gpu7";
      });
      await tab.until(() => !lonePart && location.hash === "#ahora");
      assert.deepEqual(tab.wrong, []);
      await tab.close();
    }
  });

  test("the figures of a period agree, whoever says them", async () => {
    const tab = await open();
    await tab.go("historial");
    // Some old hours do not have the estimate of the outlet: the headline says what the parts add up to, and that there may be more.
    await tab.run(() => {
      look("week", null);
      for (const hour of Ledger.within(hours, sightMarks()[0], sightMarks()[0] + 2 * Ledger.DAY))
        hour.splice(2, 3, 0, 0, 0);
      drawHistoryAgain();
      render();
    });
    const said = await tab.run(() => {
      const all = used(sightMarks()[0], sightMarks().at(-1));
      return {
        most: all.most,
        headline: $("bill-second").textContent,
        main: $("bill-main").textContent,
        parts: fmtWh(all.parts.reduce((a, b) => a + b, 0)),
        cost: fmtCost(
          all.cost.parts.reduce((a, b) => a + b, 0),
          true,
        ),
        above: $("bars-say").textContent.replaceAll("\u00a0", " "),
      };
    });
    assert.equal(said.most, null);
    for (const key of ["headline", "main", "above", "parts", "cost"]) said[key] = said[key].replaceAll("\u00a0", " "); // what keeps a figure with its unit
    assert.equal(said.headline, `≈ ${said.parts} o más en el enchufe`);
    assert.equal(said.main, `≈ ${said.cost} o más`);
    assert.ok(said.above.startsWith(`≈ ${said.parts}`), said.above);
    // The fans are as many on the diagram as in Your PC and in their own page.
    await tab.go("ahora");
    const count = await tab.run(() => countFans(fanGroups(samples.at(-1))));
    assert.match(await tab.run(() => $("tree").innerText), new RegExp(`\\b${count} en `));
    assert.equal(
      await tab.run(() => treeRotors.length),
      await tab.run(() => samples.at(-1).rpm.length),
      "one rotor for each header",
    );
    await tab.go("tu-pc");
    assert.match(await tab.run(() => $("cooling-say").textContent), new RegExp(`\\b${count} ventiladores`));
    assert.deepEqual(tab.wrong, []);
    await tab.close();
  });

  test("the chart names the whiles without a figure", async () => {
    const tab = await open({ keep: { "wattscope.span": "3600" } });
    await tab.go("ahora");
    await tab.until(() => /^Promedio de ≈\s[\d,.]+\sW, mínimo de/.test($("stats").textContent) && uptime);
    const [found, blind] = await tab.run(() => {
      const now = Date.now() / 1000,
        since = now - 3000;
      uptime = { since: 0, gaps: [[since, since + 600, "off"]] };
      trend.points = trend.points.filter(
        (p) =>
          p.from / 1000 < since ||
          (p.from / 1000 > since + 600 && p.from / 1000 < now - 900) ||
          p.from / 1000 > now - 300,
      );
      unrolled = 1;
      renderStats(samples.at(-1));
      drawChart();
      return [gaps.map(([, , how]) => how), !blindItem.hidden];
    });
    assert.deepEqual([found, blind], [["off", "on"], true]);
    assert.deepEqual(tab.wrong, []);
    await tab.close();
  });

  test("what only the user knows is answered in the welcome", async () => {
    const tab = await open();
    await tab.go("bienvenida");
    assert.equal(await tab.run(() => $("hwinfo-how").hidden), true, "it already works, so the steps are folded");
    await tab.run(() => {
      $("yours-total").value = 60000;
      $("yours-kwh").value = 300;
      $("yours-kwh").dispatchEvent(new Event("change"));
      $("yours-model").value = "nzxt h510";
      $("yours-model").dispatchEvent(new Event("change"));
    });
    await tab.until(() => rates.price === 200 && meta.config.case_name === "nzxt h510" && meta.config.case === "");
    assert.match(await tab.run(() => $("yours-price-say").textContent), /200,00 por kWh/);
    await tab.run(() => {
      $("yours-psu").focus();
      $("yours-psu").value = "";
    });
    await tab.type("corsair rm850x");
    await tab.until(() => /RM850x/i.test($("yours-psu-list").firstChild?.textContent));
    await tab.press("ArrowDown");
    await tab.press("Enter");
    await tab.until(
      () =>
        /rm850x/i.test($("yours-psu").value) && /demo/.test($("yours-setup").querySelector(".set-status").textContent),
    ); // the demo keeps the one that it has
    assert.deepEqual(tab.wrong, []);
    await tab.close();
  });

  test("a flag puts the days before it beside the ones after", async () => {
    const tab = await open();
    await tab.go("beside");
    assert.match(await tab.run(() => $("beside-verdict").textContent), /7\s°C más frío/, "the one of the demo");
    await tab.run(() => {
      const at = new Date(Date.now() - 5 * 864e5);
      $("flag-when").value = new Date(at - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
      $("flag-text").focus();
    });
    await tab.type('Placa "nueva" <b>');
    await tab.press("Enter");
    await tab.until(() => flags.length === 3);
    await wait(300);
    assert.deepEqual(
      await tab.run(() => [
        $("beside-name").textContent,
        $("flags").children.length,
        $("beside-rows").children.length > 6,
      ]),
      ['«Placa "nueva" <b>»', 3, true],
    );
    // Each one says at a glance what it did and how long ago, and which kind it was.
    assert.match(
      await tab.run(() => $("flags").innerText.replaceAll("\u00a0", " ")),
      /Refrigeración, hace 2 semanas[\s\S]*CPU −7 °C[\s\S]*Limpieza, hace \d meses[\s\S]*Es de antes del historial/,
    );
    await tab.run(() => {
      askFlag("put", pickedFlag, pickedFlag, "Placa", "part");
    });
    await tab.until(
      () => flags.at(-1)[2] === "part" && $("flags").querySelector("li use").getAttribute("href") === "#i-gpu",
    );
    await tab.run(() => {
      const button = $("flags").querySelector("li button:last-child");
      button.click();
      button.click();
    });
    await tab.until(() => flags.length === 2);
    await tab.run(() => {
      besideBy.querySelector('[value="dates"]').click();
    });
    assert.equal(await tab.run(() => $("beside-box").hidden), false, "two periods");
    assert.deepEqual(tab.wrong, []);
    await tab.close();
  });

  test("a day is seen up close, and any while of it says what it used", async () => {
    const tab = await open();
    await tab.go("historial");
    await tab.run(() => look("day", new Date(Date.now() - 3 * 864e5)));
    await tab.until(
      () =>
        dayFrame &&
        /^Promedio de ≈\s\d+\sW mientras estuvo prendida\. Lo más alto fue a las \d\d:\d\d, con/.test(
          $("day-say").textContent,
        ),
    );
    // The same day adds up to the same in both charts, and what is missing says why.
    assert.ok(
      await tab.run(() => {
        const bars = drawn.bars.reduce((sum, bar) => sum + bar.all.total, 0),
          day = dayFrame.points.reduce((sum, p) => sum + p.all.total, 0);
        return Math.abs(day / bars - 1) < 0.1;
      }),
    );
    await tab.until(() =>
      [...document.querySelectorAll(".hole text")].some(
        (node) => node.textContent === "Apagada" && node.checkVisibility(),
      ),
    );
    await tab.run(() => {
      dayBox.focus();
      for (const shiftKey of [false, true, true])
        dayBox.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", shiftKey }));
    });
    assert.match(await tab.run(() => $("day-part-when").textContent), /^De \d\d:\d\d a \d\d:\d\d, 15\smin$/);
    assert.equal(await tab.run(() => $("day-tip").style.display), "block");
    // Another day does not keep what was chosen on this one, and a month has no such chart.
    await tab.run(() => $("later").click());
    await tab.until(() => dayFrame && dayKept.state === "ready" && dayFrame.from === sightMarks()[0]);
    assert.deepEqual(await tab.run(() => [$("day-part").hidden, $("day-tip").style.display]), [true, "none"]);
    // Today begins with what was measured since the page opened, whatever the time.
    await tab.run(() => look("day", null));
    await tab.until(() => dayFrame?.from === sightMarks()[0] && dayFrame.points.at(-1).to > Date.now() / 1000 - 60);
    await tab.run(() => look("month", null));
    assert.equal(await tab.run(() => $("day").hidden), true);
    assert.deepEqual(tab.wrong, []);
    await tab.close();
  });

  test("the longer it waits before going to sleep, the less it saves", async () => {
    const tab = await open();
    await tab.go("left");
    await tab.until(() => !$("left-box").hidden && $("left-main").textContent);
    // The same goes to the list of what would save the most, which is in order.
    await tab.until(() => /^Con todo esto serían hasta ≈\s\$\s[\d.]+ menos por mes/.test($("less-say").textContent));
    const worth = await tab.run(() =>
      [...$("less-list").querySelectorAll(".less-amount")].map((one) =>
        Number(one.firstChild.textContent.replace(/\D/g, "")),
      ),
    );
    assert.ok(worth.length > 1 && worth.every((n, i) => n > 0 && (!i || n <= worth[i - 1])), String(worth));
    const saved = await tab.run(() =>
      LEFT_WAITS.map((wait) => {
        $("left-wait").querySelector(`[value="${wait}"]`).click();
        return Number(
          $("left-main")
            .textContent.match(/\$\s?([\d.]+)/)?.[1]
            .replace(".", "") ?? 0,
        );
      }),
    );
    assert.ok(saved[0] > 0 && saved.every((cost, i) => !i || cost < saved[i - 1]), String(saved));
    assert.deepEqual(tab.wrong, []);
    await tab.close();
  });

  test("a bill tells the share of the PC and what each kWh cost", async () => {
    const tab = await open(),
      fill = (values) =>
        tab.run((all) => {
          all.forEach((value, i) => {
            houseFields[i].value = value;
          });
          $("house-form").dispatchEvent(new Event("change"));
        }, values);
    await tab.go("house");
    await tab.until(() => !$("house-box").hidden);
    const days = await tab.run(() => [40, 11].map((ago) => Ledger.dayOf(new Date(dayStart(ago) * 1000))));
    await fill([...days, "300", "60000"]);
    await tab.until(() => /de 300, .* de \$\s?60\.000\.$/.test($("house-second").textContent));
    assert.match(await tab.run(() => $("house-price").textContent), /\$\s?200,00, y wattscope usa \$\s?150,00/);
    await tab.run(() => $("house-use").click());
    assert.deepEqual(await tab.run(() => [rates.price, $("house-use").hidden]), [200, true]);
    await fill([...days, "20", ""]);
    await tab.until(() => /^No cierra/.test($("house-none").textContent) && $("house-box").hidden);
    await fill(["", "", "", ""]);
    await tab.until(() => /^Con la boleta a mano/.test($("house-none").textContent));
    assert.deepEqual(tab.wrong, []);
    await tab.close();
  });

  test("a new version is put with a button, and what goes wrong is told", async () => {
    const tab = await open(),
      newer = () => {
        const usual = events.tell;
        events.tell = (name, text) =>
          usual.call(
            events,
            name,
            name === "meta"
              ? JSON.stringify({
                  ...JSON.parse(text),
                  version: "0.15.0",
                  update: { checked: 1, version: "0.16.0", newer: true, error: null },
                })
              : text,
          );
        meta.version = "0.15.0";
        events.tell("meta", JSON.stringify(meta));
      };
    await tab.go("ahora");
    await tab.run(newer);
    assert.match(await tab.run(() => $("update-alert").innerText), /Salió wattscope 0\.16\.0 y tenés la 0\.15\.0/);
    await tab.run(() => {
      const usual = fetch;
      let answer;
      window.answerUpdate = (one) => answer(one);
      globalThis.fetch = (path, ...rest) =>
        path === "/update/install"
          ? new Promise((resolve, reject) => {
              answer = (one) => (one ? resolve(one) : reject(new TypeError()));
            })
          : usual(path, ...rest);
      document.querySelector("#update-alert [data-renew]").click();
    });
    assert.deepEqual(
      await tab.run(() => [
        /^Descargando la 0\.16\.0/.test($("update-text").textContent),
        document.querySelector("#update-alert [data-renew]").disabled,
      ]),
      [true, true],
    );
    await tab.run(() => answerUpdate(new Response("Lo que se descargó no es lo que se publicó", { status: 400 })));
    await tab.until(
      () =>
        /^Lo que se descargó no es/.test($("update-text").textContent) &&
        !document.querySelector("#update-alert [data-renew]").disabled,
    );
    // When it goes well nobody answers, and the page of the new one says it.
    await tab.run(() => {
      document.querySelector("#update-alert [data-renew]").click();
      answerUpdate(null);
      giveUp("closed");
    });
    assert.equal(await tab.run(() => $("away-what").textContent), "Se está abriendo la versión nueva");
    await tab.run(() => {
      localStorage.setItem("wattscope.renewed", "0.14.9");
    });
    await tab.go("ahora");
    assert.deepEqual(
      await tab.run(() => [
        $("update-alert").hidden,
        $("update-alert").dataset.state,
        $("update-text").textContent,
        document.querySelector("#update-alert [data-renew]").checkVisibility(),
      ]),
      [false, "ok", "Listo: wattscope ya es la demo.", false],
    );
    await tab.run(() => $("update-close").click());
    assert.equal(await tab.run(() => $("update-alert").hidden), true);
    assert.deepEqual(tab.wrong, []);
    await tab.close();
  });

  test("another part is tried against the supply before buying it", async () => {
    const tab = await open(),
      pick = (id, value) =>
        tab.run(
          (node, chosen) => {
            $(node).value = chosen;
            $(node).dispatchEvent(new Event("input", { bubbles: true }));
          },
          id,
          value,
        );
    await tab.go("whatif");
    assert.match(await tab.run(() => $("whatif-say").textContent), /la tuya pide ≈\s\d+\sW de los 1\.000\sW/);
    await pick("whatif-card", "RTX 4060");
    assert.match(
      await tab.run(() => `${$("whatif-title").textContent} ${$("whatif-month").textContent}`),
      /^Le sobra Ahorraría ≈/,
    );
    await tab.run(() => {
      meta.psu.watts = 650;
    });
    await pick("whatif-card", "RTX 5090");
    assert.deepEqual(
      await tab.run(() => [
        $("whatif-title").textContent,
        $("whatif-result").dataset.level,
        /pide una fuente de 1\.000\sW o más/.test($("whatif-say").textContent),
        $("whatif-bars").querySelectorAll(".part-1").length,
      ]),
      ["No alcanza", "none", true, 2],
    );
    await pick("whatif-card", "other");
    assert.equal(await tab.run(() => $("whatif-card-w").hidden), false);
    await tab.run(() => $("whatif-clear").click());
    assert.equal(await tab.run(() => $("whatif-title").textContent), "Elegí qué le pondrías");
    assert.deepEqual(tab.wrong, []);
    await tab.close();
  });

  test("a setting is found by its name and by what it says", async () => {
    const tab = await open();
    await tab.go("tu-pc");
    await tab.run(() => findInput.focus());
    await tab.type("BOLETA");
    assert.equal(await tab.run(() => foundNow[0].title), "Precio de la luz");
    await tab.press("Enter");
    await tab.until(() => {
      const { top } = $("price").getBoundingClientRect();
      return $("price").checkVisibility() && top >= 0 && top < innerHeight;
    }); // it goes there
    await tab.run(() => findInput.focus());
    await tab.type("zzzz");
    assert.match(await tab.run(() => $("found").textContent), /Nada con esas palabras/);
    await tab.press("Escape");
    assert.equal(await tab.run(() => $("side").hidden), false);
    assert.deepEqual(tab.wrong, []);
    await tab.close();
  });

  test("the PC is built on the drawing, and what was chosen stays", async () => {
    const tab = await open({ drawn: true, width: 1200 });
    await tab.go("inside");
    await tab.run(() => openBuilder(true));
    const chosen = await tab.run(async () => {
      for (const act of ["case-", "cooler-", "skin-white"]) {
        builder.querySelector(`[data-act="${act}"]`).click();
        await new Promise((done) => setTimeout(done, 200));
      }
      return [meta.config.case, meta.config.cooler, meta.config.skin, scene.layout.box[1][0]];
    });
    assert.deepEqual(chosen, ["", "", "white", 450]);
    // A known model brings its own shape and what it measures.
    await tab.run(() => {
      const model = builder.querySelector('[data-act="model"]');
      model.value = "nzxt h510";
      model.dispatchEvent(new Event("change"));
    });
    assert.deepEqual(
      await tab.run(() => [
        meta.config.case,
        caseSize(),
        Pc3d.shape("mid", caseSize()).outside[0],
        scene.layout.box[1][0],
      ]),
      ["", [428, 460, 210], 428, 416],
    );
    await tab.until(() => !unsaved);
    await tab.run(() => openBuilder(false));
    assert.deepEqual(tab.wrong, []);
    await tab.close();
  });
});
