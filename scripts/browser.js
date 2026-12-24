// The demo in a real browser, for the tests and for the pictures of the README. It has the same page
// as the program and does not need the collector. The browser is the Chrome or the Edge that is
// installed: this talks to it by the protocol of its own tools, so there is nothing to download.
const { spawn, execFileSync } = require("node:child_process");
const { createReadStream, existsSync, mkdtempSync, readFileSync, rmSync, statSync } = require("node:fs");
const { createServer } = require("node:http");
const { extname, join } = require("node:path");
const { tmpdir } = require("node:os");

const programs = [process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"], process.env.LOCALAPPDATA].filter(Boolean);
const program = [
  process.env.BROWSER,
  ...programs.flatMap((dir) => [
    join(dir, "Google/Chrome/Application/chrome.exe"),
    join(dir, "Microsoft/Edge/Application/msedge.exe"),
  ]),
].find((path) => path && existsSync(path));
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".png": "image/png",
  ".txt": "text/plain; charset=utf-8",
};
const PHONE = "127.0.0.3";
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let servers = [],
  folder,
  port,
  browser,
  socket,
  last = 0;
const waiting = new Map(),
  listeners = new Map();
/** Asks the browser for something, in one of its pages if there is a session. */
function ask(method, params = {}, sessionId) {
  const id = ++last;
  socket.send(JSON.stringify({ id, method, params, sessionId }));
  return new Promise((resolve, reject) => waiting.set(id, { resolve, reject, method }));
}

/** Puts the demo together, serves it and opens the browser. `card`: with the video card of this PC, and not one that the processor draws. */
async function start({ card = false } = {}) {
  folder = mkdtempSync(join(tmpdir(), "wattscope-page-"));
  execFileSync(process.execPath, [join(__dirname, "..", "demo", "build.mjs"), join(folder, "demo")]);
  const answer = (req, res) => {
    const name = new URL(req.url, "http://x").pathname.slice(1) || "index.html",
      file = name === "phone.js" ? join(__dirname, name) : join(folder, "demo", name);
    if (name.includes("..") || !existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
    res.writeHead(200, { "Content-Type": TYPES[extname(file)] ?? "application/octet-stream" });
    if (name === "index.html" && req.socket.localAddress === PHONE)
      return res.end(
        readFileSync(file, "utf8").replace('<script src="demo.js"></script>', '$&<script src="phone.js"></script>'),
      );
    createReadStream(file).pipe(res);
  };
  // Two addresses that never leave this PC: the second one is how a phone would see it.
  for (const address of ["127.0.0.1", PHONE]) {
    const server = createServer(answer).listen(port ?? 0, address);
    await new Promise((resolve) => server.once("listening", resolve));
    port = server.address().port;
    servers.push(server);
  }
  // Its own profile, so that it knows nothing of whoever runs this.
  browser = spawn(
    program,
    [
      "--headless=new",
      "--remote-debugging-port=0",
      `--user-data-dir=${join(folder, "profile")}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      ...(card ? [] : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]),
      "--mute-audio",
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  const address = await new Promise((resolve, reject) => {
    let said = "";
    browser.stderr.on("data", (data) => {
      said += data;
      const found = said.match(/ws:\/\/\S+/);
      if (found) resolve(found[0]);
    });
    browser.once("exit", () => reject(new Error(`The browser did not open: ${said}`)));
  });
  socket = new WebSocket(address);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  socket.onmessage = ({ data }) => {
    const { id, result, error, method, params, sessionId } = JSON.parse(data);
    if (!id) return listeners.get(sessionId)?.(method, params);
    const { resolve, reject, method: asked } = waiting.get(id);
    waiting.delete(id);
    if (error) reject(new Error(`${asked}: ${error.message}`));
    else resolve(result);
  };
}
async function stop() {
  if (!folder) return;
  socket?.close();
  if (browser && browser.exitCode === null) {
    const gone = new Promise((resolve) => browser.once("exit", resolve));
    browser.kill();
    await gone;
  }
  for (const server of servers) {
    server.closeAllConnections();
    server.close();
  }
  for (let i = 0; i < 10; i++)
    try {
      rmSync(folder, { recursive: true, force: true });
      break;
    } catch {
      await wait(300);
    } // Windows lets go of its files a moment later
}

/**
 * A tab of its own. `keep` goes to the storage of the page before it opens, `phone` makes it come in
 * from another address, like a phone does. `drawn`: with WebGL, which the processor may have to draw,
 * so it is only for what needs it and with everything still. The rest goes as in a browser without it.
 */
async function open({ width = 1600, height = 1000, keep = {}, phone = false, drawn = false } = {}) {
  const { browserContextId } = await ask("Target.createBrowserContext"),
    { targetId } = await ask("Target.createTarget", { url: "about:blank", browserContextId });
  const { sessionId } = await ask("Target.attachToTarget", { targetId, flatten: true }),
    send = (method, params) => ask(method, params, sessionId),
    wrong = [];
  let loaded = null;
  listeners.set(sessionId, (method, params) => {
    if (method === "Page.loadEventFired") loaded?.();
    if (method === "Runtime.exceptionThrown")
      wrong.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
    if (method === "Runtime.consoleAPICalled" && params.type === "error")
      wrong.push(params.args.map((arg) => arg.value ?? arg.description).join(" "));
    if (
      method === "Log.entryAdded" &&
      params.entry.level === "error" &&
      !/app\.json|favicon|hwinfo\.ico/.test(params.entry.url ?? "")
    )
      wrong.push(`${params.entry.text} ${params.entry.url ?? ""}`);
  });
  for (const domain of ["Page", "Runtime", "Log"]) await send(`${domain}.enable`);
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: phone });
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  if (phone) await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  if (drawn)
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  const first = `for (const [k, v] of Object.entries(${JSON.stringify({ "wattscope.welcomed": "yes", "wattscope.lang": "es", "wattscope.key": `7.${"k".repeat(32)}`, ...keep })})) if (localStorage.getItem(k) == null) localStorage.setItem(k, v);
    sessionStorage.setItem("wattscope.demo", "seen");
    ${phone ? 'Object.defineProperty(globalThis, "wattscopeDemo", { get: () => false, set() {} });' : ""}
    const usual = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, options) { return kind === "webgl2" && (!${drawn} || this.id === "ground") ? null : usual.call(this, kind, options && { ...options, failIfMajorPerformanceCaveat: false }); };`;
  await send("Page.addScriptToEvaluateOnNewDocument", { source: first });
  const tab = {
    wrong,
    /** Runs a function in the page and brings back what it returns. */
    async run(what, ...args) {
      const { result, exceptionDetails } = await send("Runtime.evaluate", {
        expression: `(${what})(...${JSON.stringify(args)})`,
        awaitPromise: true,
        returnByValue: true,
      });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      return result.value;
    },
    async go(slug) {
      const done = new Promise((resolve) => {
        loaded = resolve;
      });
      await send("Page.navigate", { url: `http://${phone ? PHONE : "127.0.0.1"}:${port}/?${++last}#${slug}` });
      await done;
      await tab.until(() => document.body.dataset.state === "live" && samples.length > 0 && hoursState === "ready");
      await wait(400); // what arrives in the next picture
    },
    async until(what, ...args) {
      for (let i = 0; i < 100; i++) {
        if (await tab.run(what, ...args)) return;
        await wait(100);
      }
      throw new Error(`It never happened: ${what}`);
    },
    type: (text) => send("Input.insertText", { text }),
    async press(key, code = key) {
      for (const type of ["keyDown", "keyUp"])
        await send("Input.dispatchKeyEvent", {
          type,
          key,
          code,
          windowsVirtualKeyCode: { Enter: 13, Escape: 27, ArrowDown: 40 }[key],
          text: key === "Enter" && type === "keyDown" ? "\r" : undefined,
        });
    },
    /** A picture of a part of what the window shows, `[left, top, right, bottom]`, as the bytes of a WebP. */
    async picture([l, t, r, b]) {
      const y = t + (await tab.run(() => scrollY)),
        { data } = await send("Page.captureScreenshot", {
          format: "webp",
          quality: 86,
          clip: { x: l, y, width: r - l, height: b - t, scale: 1 },
        });
      return Buffer.from(data, "base64");
    },
    async resize(w, h = height) {
      await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: phone });
      await wait(250);
    },
    async close() {
      listeners.delete(sessionId);
      await ask("Target.closeTarget", { targetId });
      await ask("Target.disposeBrowserContext", { browserContextId }).catch(() => {});
    },
  };
  return tab;
}

module.exports = { program, start, stop, open, wait };
