// The pictures of the README, in both languages, taken from the demo: `node scripts/pictures.js`
// takes all of them, and `node scripts/pictures.js when phone` only those. Look at them before
// saving them in the repository.
const { execFileSync } = require("node:child_process");
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { start, stop, open, wait } = require("./browser.js");

const SLUGS = {
  es: { now: "ahora", history: "historial", pc: "tu-pc", hello: "bienvenida" },
  en: { now: "now", history: "history", pc: "your-pc", hello: "welcome" },
};
/** From the first of these to the last one, with some room around, inside the window. */
const around = (ids, room) => {
  const boxes = ids.map((id) => document.getElementById(id).getBoundingClientRect()),
    edge = (k, pick) => pick(...boxes.map((box) => box[k]));
  return [
    Math.max(edge("left", Math.min) - room, 0),
    Math.max(edge("top", Math.min) - room, 0),
    Math.min(edge("right", Math.max) + room, innerWidth),
    Math.min(edge("bottom", Math.max) + room, innerHeight),
  ].map(Math.round);
};
/** The part that is asked for, just under the menu. */
const show = (id) => {
  scrollTo({ top: document.getElementById(id).getBoundingClientRect().top + scrollY - 80, behavior: "instant" });
};
/** Everything on and still, and the PC of the drawing with its lights in its first position. */
const settle = () => {
  Object.assign(scene, { power: 1, apart: 0 });
  document.activeElement?.blur();
  animate();
};
/** Without what stays on top while the page moves, nor the bar that says that this is a demo. */
const bare = (menu = true) => {
  document.head.append(
    Object.assign(document.createElement("style"), {
      textContent: `html { scrollbar-width: none; } .demo-say, #told${menu ? "" : ", header:has(#menu), .period-bar"} { display: none !important; }`,
    }),
  );
};
async function section(tab, page, ids, room = 12, before) {
  await tab.go(page);
  await tab.run(bare, false);
  if (before) await tab.run(before);
  await tab.run(show, ids[0]);
  await tab.run(settle);
  await wait(1500);
  await tab.run(show, ids[0]); // what grew above moved it
  return tab.picture(await tab.run(around, ids, room));
}

/** The history of the whole month. */
const month = () => {
  document.querySelector('[name="kind"][value="month"]').click();
};

const PICTURES = {
  // How it works, at its second step.
  how: (tab) =>
    section(tab, "parte-psu", ["how"], 12, async () => {
      await new Promise((done) => setTimeout(done, 300));
      $("how-steps").querySelectorAll("button")[1]?.click();
      await new Promise((done) => setTimeout(done, 900));
    }),
  whatif: (tab) =>
    section(tab, "whatif", ["whatif"], 12, () => {
      const card = $("whatif-card");
      card.value = "RTX 5090";
      card.dispatchEvent(new Event("input", { bubbles: true }));
    }),
  history: (tab, slugs) => section(tab, slugs.history, ["period"], 12, month),
  day: (tab, slugs) =>
    section(tab, slugs.history, ["day"], 12, async () => {
      look("day", new Date(Date.now() - 3 * 864e5));
      await new Promise((done) => setTimeout(done, 1500));
    }),
  less: (tab, slugs) => section(tab, slugs.history, ["less"]),
  asleep: (tab, slugs) => section(tab, slugs.history, ["left"]),
  when: (tab, slugs) =>
    section(tab, slugs.history, ["changes", "awake"], 12, () => {
      document.querySelector('[name="kind"][value="month"]').click();
      $("beside").style.display = "none";
    }),
  before: (tab, slugs) => section(tab, slugs.history, ["beside"]),
  programs: (tab, slugs) => section(tab, slugs.history, ["programs"], 12, month),
  settings: (tab) => section(tab, "quality", ["quality", "side"], 0),
  trial: (tab) => section(tab, "trial", ["trial-result"], 12),
  build: (tab, slugs) =>
    section(tab, slugs.now, ["view"], 0, () => {
      openBuilder(true);
      choose({ case_name: "Lian Li O11 Vision Compact" });
    }),
  blueprint: async (tab, slugs) => {
    await section(tab, slugs.now, ["view"], 0, () => {
      document.head.lastElementChild.textContent =
        "html { scrollbar-width: none; } .demo-say { display: none !important; }";
      document.documentElement.dataset.palette = "blueprint";
      document.querySelector('#paint [value="watts"]').click();
    });
    return tab.picture([0, 0, 1320, 830]);
  },
  card: async (tab) => {
    await tab.go("plate");
    await tab.run(() => openCard());
    await wait(2500);
    return Buffer.from((await tab.run(() => cardPaper.toDataURL("image/webp", 0.86))).split(",")[1], "base64");
  },
  welcome: async (tab, slugs) => {
    await tab.resize(1320, 760);
    await tab.go(slugs.hello);
    await tab.run(bare);
    await wait(3000);
    return tab.picture([0, 0, 1320, 760]);
  },
};
/** From closed to open and back, with a rest at both ends, for a turn that goes from 0 to 1. */
const thereAndBack = (turn) => Math.min(Math.max(0.5 - 0.72 * Math.cos(2 * Math.PI * turn), 0), 1);
/** The ones that move: how many frames, how long each one lasts, how wide it ends up, and what changes in each. */
const MOVING = {
  // The energy of the diagram and its figures, as they go in the demo.
  flow: { frames: 40, ms: 100, wide: 960, live: true, slug: (slugs) => slugs.now, id: "flow" },
  // The PC turns to the front as it comes apart and goes back together, while its lights go round once.
  parts: {
    frames: 48,
    ms: 110,
    wide: 880,
    slug: (slugs) => slugs.now,
    id: "view",
    draw: (open, turn) => {
      const [yaw, pitch] = scene.layout.home;
      Object.assign(scene, { power: 1, apart: open, time: turn / 0.07, yaw: yaw * (1 - open), pitch });
      animate();
    },
  },
  // The video card opens, with its power limit to try beside it.
  part: {
    frames: 36,
    ms: 110,
    wide: 880,
    slug: () => "parte-gpu0",
    id: "view",
    before: async () => {
      await new Promise((done) => setTimeout(done, 300));
      showOpen(true);
      const slide = $("try-controls").querySelector("input");
      slide.value = 75;
      slide.dispatchEvent(new Event("input"));
    },
    draw: (open, turn) => {
      Object.assign(scene, { power: 1, opened: open, time: turn / 0.07 });
      [scene.yaw, scene.pitch] = bestSide();
      animate();
    },
  },
};
async function moving(tab, slugs, out, { frames, ms, wide, live, slug, id, before, draw }) {
  await tab.go(slug(slugs));
  await tab.run(bare, false);
  if (before) await tab.run(before);
  await tab.run(show, id);
  await wait(2000);
  await tab.run(show, id);
  const area = await tab.run(around, [id], 0),
    folder = mkdtempSync(join(tmpdir(), "wattscope-frames-"));
  try {
    for (let i = 0; i < frames; i++) {
      const next = wait(live ? ms : 0);
      if (draw) {
        await tab.run(draw, thereAndBack(i / frames), i / frames);
        await tab.run(show, id); // what is above may have grown
        await tab.run(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      }
      writeFileSync(join(folder, `${String(i).padStart(3, "0")}.webp`), await tab.picture(area));
      await next;
    }
    execFileSync("py", [join(__dirname, "moving.py"), folder, out, wide, ms].map(String));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** Two of them side by side, as in two phones. */
async function phones(lang) {
  const sides = [];
  for (const id of ["board", "inside"]) {
    const tab = await open({
      width: 390,
      height: 844,
      phone: true,
      drawn: true,
      keep: { "wattscope.lang": lang, "wattscope.theme": "dark", "wattscope.open": '["inside"]' },
    });
    await tab.go(SLUGS[lang].now);
    await tab.run(bare);
    if (id === "inside") {
      await tab.run(show, "inside");
      await tab.run(settle);
    }
    await wait(1500);
    sides.push((await tab.picture([0, 0, 390, 844])).toString("base64"));
    if (id === "inside") {
      const both = await tab.run(async (images) => {
        const paper = document.createElement("canvas"),
          pen = paper.getContext("2d");
        [paper.width, paper.height] = [800, 844];
        for (const [i, data] of images.entries()) {
          const image = new Image();
          image.src = `data:image/webp;base64,${data}`;
          await image.decode();
          pen.drawImage(image, i * 410, 0);
        }
        return paper.toDataURL("image/webp", 0.86);
      }, sides);
      await tab.close();
      return Buffer.from(both.split(",")[1], "base64");
    }
    await tab.close();
  }
}

(async () => {
  const wanted = process.argv.slice(2),
    names = [...Object.keys(MOVING), ...Object.keys(PICTURES), "phone"].filter(
      (name) => !wanted.length || wanted.includes(name),
    );
  await start({ card: true });
  try {
    for (const lang of ["es", "en"]) {
      const out = join(__dirname, "..", "docs", "img", lang);
      mkdirSync(out, { recursive: true });
      for (const name of names) {
        const tab =
            name !== "phone" &&
            (await open({
              width: 1320,
              height: 1500,
              drawn: !MOVING[name]?.live,
              keep: { "wattscope.lang": lang, "wattscope.theme": "dark" },
            })),
          file = join(out, `${name}.webp`);
        if (MOVING[name]) await moving(tab, SLUGS[lang], file, MOVING[name]);
        else writeFileSync(file, tab ? await PICTURES[name](tab, SLUGS[lang]) : await phones(lang));
        if (tab) await tab.close();
      }
    }
  } finally {
    await stop();
  }
})();
