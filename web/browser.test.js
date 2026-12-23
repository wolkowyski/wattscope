// The page in a real browser: that it opens without a mistake, fits, can be read and does what it
// says, in both languages and from a phone to a big monitor. It uses the demo, which has the same
// page and does not need the collector, and the Chrome or the Edge that is installed: it talks to
// it by the protocol of its own tools, so there is nothing to download.
// Run it with `node --test web/browser.test.js`.
const { describe, test, before, after } = require("node:test");
const assert = require("node:assert");
const { spawn, execFileSync } = require("node:child_process");
const { createReadStream, existsSync, mkdtempSync, rmSync, statSync } = require("node:fs");
const { createServer } = require("node:http");
const { extname, join } = require("node:path");
const { tmpdir } = require("node:os");

const programs = [process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"], process.env.LOCALAPPDATA].filter(Boolean);
const program = [process.env.BROWSER, ...programs.flatMap((dir) => [join(dir, "Google/Chrome/Application/chrome.exe"), join(dir, "Microsoft/Edge/Application/msedge.exe")])].find((path) => path && existsSync(path));
const skip = !program && "there is no Chrome nor Edge here";
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".png": "image/png", ".txt": "text/plain; charset=utf-8" };
const PAGES = { es: ["ahora", "historial", "tu-pc", "bienvenida", "pantalla", "obs"], en: ["now", "history", "your-pc", "welcome", "screen", "obs"] };
const PHONE = "127.0.0.3";
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const folder = mkdtempSync(join(tmpdir(), "wattscope-page-"));
let servers = [], port, browser, socket, last = 0;
const waiting = new Map(), listeners = new Map();
/** Asks the browser for something, in one of its pages if there is a session. */
function ask(method, params = {}, sessionId) {
  const id = ++last;
  socket.send(JSON.stringify({ id, method, params, sessionId }));
  return new Promise((resolve, reject) => waiting.set(id, { resolve, reject, method }));
}

before(async () => {
  if (skip) return;
  execFileSync(process.execPath, [join(__dirname, "../demo/build.mjs"), join(folder, "demo")]);
  const answer = (req, res) => {
    const name = new URL(req.url, "http://x").pathname.slice(1) || "index.html", file = join(folder, "demo", name);
    if (name.includes("..") || !existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
    res.writeHead(200, { "Content-Type": TYPES[extname(file)] ?? "application/octet-stream" });
    createReadStream(file).pipe(res);
  };
  // Two addresses that never leave this PC: the second one is how a phone would see it.
  for (const address of ["127.0.0.1", PHONE]) {
    const server = createServer(answer).listen(port ?? 0, address);
    await new Promise((resolve) => server.once("listening", resolve));
    port = server.address().port;
    servers.push(server);
  }
  // Its own profile, so that it knows nothing of whoever runs this, and the video card is a drawn one.
  browser = spawn(program, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${join(folder, "profile")}`, "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--mute-audio", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  const address = await new Promise((resolve, reject) => {
    let said = "";
    browser.stderr.on("data", (data) => { said += data; const found = said.match(/ws:\/\/\S+/); if (found) resolve(found[0]); });
    browser.once("exit", () => reject(new Error(`The browser did not open: ${said}`)));
  });
  socket = new WebSocket(address);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  socket.onmessage = ({ data }) => {
    const { id, result, error, method, params, sessionId } = JSON.parse(data);
    if (!id) return listeners.get(sessionId)?.(method, params);
    const { resolve, reject, method: asked } = waiting.get(id);
    waiting.delete(id);
    if (error) reject(new Error(`${asked}: ${error.message}`)); else resolve(result);
  };
});
after(async () => {
  socket?.close();
  if (browser && browser.exitCode === null) { const gone = new Promise((resolve) => browser.once("exit", resolve)); browser.kill(); await gone; }
  for (const server of servers) { server.closeAllConnections(); server.close(); }
  for (let i = 0; i < 10; i++) try { rmSync(folder, { recursive: true, force: true }); break; } catch { await wait(300); } // Windows lets go of its files a moment later
});

/**
 * A tab of its own. `keep` goes to the storage of the page before it opens, `phone` makes it come in
 * from another address, like a phone does. `drawn`: with WebGL, which here the processor draws, so it
 * is only for what needs it and with everything still. The rest goes as in a browser without it.
 */
async function open({ width = 1600, height = 1000, keep = {}, phone = false, drawn = false } = {}) {
  const { browserContextId } = await ask("Target.createBrowserContext"), { targetId } = await ask("Target.createTarget", { url: "about:blank", browserContextId });
  const { sessionId } = await ask("Target.attachToTarget", { targetId, flatten: true }), send = (method, params) => ask(method, params, sessionId), wrong = [];
  let loaded = null;
  listeners.set(sessionId, (method, params) => {
    if (method === "Page.loadEventFired") loaded?.();
    if (method === "Runtime.exceptionThrown") wrong.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
    if (method === "Runtime.consoleAPICalled" && params.type === "error") wrong.push(params.args.map((arg) => arg.value ?? arg.description).join(" "));
    if (method === "Log.entryAdded" && params.entry.level === "error" && !/app\.json|favicon|hwinfo\.ico/.test(params.entry.url ?? "")) wrong.push(`${params.entry.text} ${params.entry.url ?? ""}`);
  });
  for (const domain of ["Page", "Runtime", "Log"]) await send(`${domain}.enable`);
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: phone });
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  if (drawn) await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  const start = `for (const [k, v] of Object.entries(${JSON.stringify({ "wattscope.welcomed": "yes", "wattscope.lang": "es", ...keep })})) if (localStorage.getItem(k) == null) localStorage.setItem(k, v);
    sessionStorage.setItem("wattscope.demo", "seen");
    ${phone ? 'Object.defineProperty(globalThis, "wattscopeDemo", { get: () => false, set() {} });' : ""}
    const usual = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, options) { return kind === "webgl2" && (!${drawn} || this.id === "ground") ? null : usual.call(this, kind, options && { ...options, failIfMajorPerformanceCaveat: false }); };`;
  await send("Page.addScriptToEvaluateOnNewDocument", { source: start });
  const tab = {
    wrong,
    /** Runs a function in the page and brings back what it returns. */
    async run(what, ...args) {
      const { result, exceptionDetails } = await send("Runtime.evaluate", { expression: `(${what})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      return result.value;
    },
    async go(slug) {
      const done = new Promise((resolve) => { loaded = resolve; });
      await send("Page.navigate", { url: `http://${phone ? PHONE : "127.0.0.1"}:${port}/?${++last}#${slug}` });
      await done;
      await tab.until(() => document.body.dataset.state === "live" && samples.length > 0 && hoursState === "ready");
      await wait(400); // what arrives in the next picture
    },
    async until(what, ...args) {
      for (let i = 0; i < 100; i++) { if (await tab.run(what, ...args)) return; await wait(100); }
      throw new Error(`It never happened: ${what}`);
    },
    type: (text) => send("Input.insertText", { text }),
    async press(key, code = key) { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: { Enter: 13, Escape: 27, ArrowDown: 40 }[key], text: key === "Enter" && type === "keyDown" ? "\r" : undefined }); },
    async resize(w, h = height) { await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: phone }); await wait(250); },
    async close() { listeners.delete(sessionId); await ask("Target.closeTarget", { targetId }); await ask("Target.disposeBrowserContext", { browserContextId }).catch(() => {}); },
  };
  return tab;
}

/** What is on the page and should never be: a figure that could not be worked out, or an object where a text goes. */
const LEFTOVERS = /\bundefined\b|\bNaN\b|\[object |\bnull\b|Infinity/;
const texts = () => document.body.innerText;
/** What sticks out of the window, or nothing. */
const outside = () => document.documentElement.scrollWidth <= innerWidth ? [] : [`${document.documentElement.scrollWidth} px`, ...[...document.querySelectorAll("body *")].filter((node) => node.checkVisibility() && node.getBoundingClientRect().right > innerWidth + 1 && !node.closest(".slides, svg")).map((node) => `${node.tagName}#${node.id}.${node.className} ${Math.round(node.getBoundingClientRect().right)}`).slice(0, 6)];
/** The same once everything is in its place: the mark of the menu takes a moment to slide there. */
async function overflow(tab) {
  let found = [];
  for (let i = 0; i < 15; i++) { found = await tab.run(outside); if (!found.length) break; await wait(100); }
  return found;
}

describe("the page in a browser", { skip, concurrency: 4 }, () => {
  for (const lang of ["es", "en"]) test(`every page opens in ${lang} without a mistake`, async () => {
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
      await tab.run((to) => { location.hash = to; }, href);
      await wait(200);
      assert.doesNotMatch(await tab.run(texts), LEFTOVERS, href);
    }
    assert.deepEqual(tab.wrong, []);
    await tab.close();
  });

  test("it fits from a phone to a big monitor", async () => {
    await Promise.all(["ahora", "historial", "tu-pc", "bienvenida", "sources"].map(async (slug) => {
      const tab = await open();
      await tab.go(slug);
      for (const width of [2400, 1366, 1100, 1024, 860, 640, 390, 340]) {
        await tab.resize(width);
        assert.deepEqual(await overflow(tab), [], `${slug} is wider than a window of ${width}`);
      }
      await tab.close();
    }));
  });

  test("a phone sees its own page, and only what it may", async () => {
    const tab = await open({ width: 390, height: 844, phone: true });
    for (const slug of ["ahora", "historial", "tu-pc"]) {
      await tab.go(slug);
      assert.ok(await tab.run(() => remote && pocket));
      assert.deepEqual(await tab.run(() => [...document.querySelectorAll(".only-pc")].filter((node) => node.checkVisibility()).map((node) => node.id || node.className)), [], slug);
      assert.doesNotMatch(await tab.run(texts), LEFTOVERS, slug);
      assert.deepEqual(await overflow(tab), [], `${slug} is wider than the phone`);
    }
    assert.deepEqual(tab.wrong, []);
    await tab.close();
  });

  /** Texts that are hard to read on what they have behind, by the rule AA of WCAG. */
  function faint() {
    const pen = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    const colour = (text) => { pen.clearRect(0, 0, 1, 1); pen.fillStyle = "#000"; pen.fillStyle = text; pen.fillRect(0, 0, 1, 1); const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data; return [r, g, b, a / 255]; };
    const light = (rgb) => { const [r, g, b] = rgb.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const over = (top, under) => under.map((v, i) => v * (1 - top[3]) + top[i] * top[3]);
    const paper = colour(getComputedStyle(document.documentElement).getPropertyValue("--paper").trim()).slice(0, 3), found = new Set();
    for (const node of document.querySelectorAll("body *")) {
      if (node.closest("svg, canvas, [aria-hidden=true], :disabled") || !node.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || ![...node.childNodes].some((child) => child.nodeType === 3 && child.data.trim())) continue;
      const style = getComputedStyle(node), behind = [];
      for (let up = node; up; up = up.parentElement) { const back = colour(getComputedStyle(up).backgroundColor); if (back[3]) behind.unshift(back); if (back[3] > 0.99) break; }
      const back = behind.reduce((under, top) => over(top, under), paper), [bright, dark] = [light(over(colour(style.color), back)), light(back)].sort((a, b) => b - a), size = parseFloat(style.fontSize);
      if ((bright + 0.05) / (dark + 0.05) < (size >= 24 || (size >= 18.7 && style.fontWeight >= 700) ? 3 : 4.5)) found.add(`${node.tagName}.${node.className} "${node.textContent.trim().slice(0, 30)}"`);
    }
    return [...found];
  }
  test("everything can be read, with every ink and by day and by night", async () => {
    await Promise.all(["ahora", "historial", "tu-pc", "sources"].map(async (slug) => {
      const tab = await open({ height: 1400 });
      await tab.go(slug);
      for (const theme of ["light", "dark"]) for (const palette of ["ink", "blueprint", "sepia", "contrast"]) {
        await tab.run((dress) => { Object.assign(document.documentElement.dataset, dress); }, { theme, palette });
        await wait(450); // some colours change little by little
        assert.deepEqual(await tab.run(faint), [], `${slug}, ${theme}, ${palette}`);
      }
      await tab.close();
    }));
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
        const paper = document.createElement("canvas"), pen = paper.getContext("2d");
        [paper.width, paper.height] = [100, 80];
        pen.drawImage(plan, 0, 0, 100, 80);
        const dots = pen.getImageData(0, 0, 100, 80).data;
        let inked = 0;
        for (let i = 0; i < dots.length; i += 4) if (dots[i + 3] > 200 && dots[i] + dots[i + 1] + dots[i + 2] > 60) inked++;
        return { inked: inked / 8000, error: plan.getContext("webgl2").getError() };
      }, paint);
      assert.equal(error, 0, paint);
      assert.ok(inked > 0.05, `${paint}: only ${Math.round(inked * 100)} % of the drawing has something`);
    }
    assert.deepEqual(tab.wrong, []);
    await tab.close();
  });

  test("a flag puts the days before it beside the ones after", async () => {
    const tab = await open();
    await tab.go("beside");
    assert.match(await tab.run(() => $("beside-verdict").textContent), /7\s°C más frío/, "the one of the demo");
    await tab.run(() => { const at = new Date(Date.now() - 5 * 864e5); $("flag-when").value = new Date(at - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); $("flag-text").focus(); });
    await tab.type('Placa "nueva" <b>');
    await tab.press("Enter");
    await tab.until(() => flags.length === 2);
    await wait(300);
    assert.deepEqual(await tab.run(() => [$("beside-name").textContent, $("flags").children.length, $("beside-rows").children.length > 6]), ['«Placa "nueva" <b>»', 2, true]);
    await tab.run(() => { const button = $("flags").querySelector("li button:last-child"); button.click(); button.click(); });
    await tab.until(() => flags.length === 1);
    await tab.run(() => { besideBy.querySelector('[value="dates"]').click(); });
    assert.equal(await tab.run(() => $("beside-box").hidden), false, "two periods");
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
    await tab.until(() => { const { top } = $("price").getBoundingClientRect(); return $("price").checkVisibility() && top >= 0 && top < innerHeight; }); // it goes there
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
    const chosen = await tab.run(async () => { for (const act of ["case-", "cooler-", "skin-white"]) { builder.querySelector(`[data-act="${act}"]`).click(); await new Promise((done) => setTimeout(done, 200)); } return [meta.config.case, meta.config.cooler, meta.config.skin, scene.layout.box[1][0]]; });
    assert.deepEqual(chosen, ["", "", "white", 450]);
    await tab.until(() => !unsaved);
    await tab.run(() => openBuilder(false));
    assert.deepEqual(tab.wrong, []);
    await tab.close();
  });
});
