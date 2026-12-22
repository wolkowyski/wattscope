/* ---------- render ---------- */
/** Puts the latest reading on the page in sight: the others catch up when they are opened. */
function render() {
  if (!meta) return;
  const s = samples.at(-1);
  if (page === "now") {
    if (!isFolded("flow")) renderDiagram(s);
    renderToday(s);
    if (!isFolded("inside")) renderParts(s);
    renderStats(s);
    if (unrolled === 1) drawChart();
    if (!remote) { $("working").hidden = !programsOn(); takeWorkers(); }
  } else if (page === "history") {
    renderHistory();
    renderLog();
    renderAuto();
    if (s) { renderSession(s); renderRecords(s); }
  } else if (page === "hello") {
    renderHello(s);
  } else if (page === "pc") {
    renderSide();
    renderPlate(s);
    renderSources(s);
    renderTrial();
    renderPhone();
    renderData();
    if (s && !remote) renderEvery(s);
    if (!remote) renderUsual();
    renderScreens();
  }
  renderGuide();
  aim?.scrollIntoView({ behavior: "instant" });
  if (performance.now() > aimUntil) aim = null;
}

/* ---------- live stream ---------- */
const status = $("status"), statusText = $("status-text"), retry = $("retry");
let events = null, frame = 0;
function setStatus(state, text, why = "") {
  document.body.dataset.state = state;
  $("lost-alert").hidden = !why;
  setText($("lost-alert").firstChild, why);
  if (status.dataset.state === state) return;
  status.dataset.state = state;
  setText(statusText, text);
  retry.hidden = state !== "lost";
}
function connect() {
  events?.close();
  setStatus("wait", L("Conectando", "Connecting"));
  events = new EventSource(remote && wantsDetail() ? "/events?detail" : "/events");
  events.onopen = () => {
    samples = []; // the collector sends its recent samples again on every connection
    savedAt = null;
    loadHistory();
    loadTrend();
  };
  events.addEventListener("meta", (e) => {
    const fresh = JSON.parse(e.data);
    if (meta && meta.version !== fresh.version) return location.reload(); // updated meanwhile
    const replaced = meta && meta.history !== fresh.history, first = !meta;
    for (const [key, at] of justSaved) if (meta && Date.now() - at < 3000) fresh.config[key] = meta.config[key]; else justSaved.delete(key);
    if (unsaved) Object.assign(fresh.config, unsaved); // chosen on the drawing and still on its way
    if (remote) { /* each phone keeps its own language */ }
    else if (!fresh.config.lang) {
      // Nobody chose yet: the browser knows better than Windows which language this person reads.
      saveConfig({ lang }).catch(() => {}); // it is tried again on the next visit
    } else if (fresh.lang !== lang) { // chosen in another tab
      localStorage.setItem("wattscope.lang", fresh.lang);
      return location.reload();
    }
    if (fresh.config.welcome === "done") localStorage.setItem("wattscope.welcomed", "yes"); // from now on, without waiting to know
    else localStorage.removeItem("wattscope.welcomed");
    const switched = meta?.config.programs !== fresh.config.programs;
    meta = fresh;
    setText($("version"), meta.version);
    takeRates();
    if (first) greet();
    renderForm();
    renderOptions();
    document.documentElement.classList.toggle("control", canControl());
    renderUpdate();
    if (switched) { known = null; programs.key = ""; loadFronts(); drawHistoryAgain(); }
    if (!remote && meta.config.phone) askDoor();
    if (replaced) { programs.key = ""; forgetHours(); }
  });
  events.addEventListener("sessions", (e) => takeSessions(JSON.parse(e.data)));
  events.addEventListener("alerts", (e) => takeAlerts(JSON.parse(e.data)));
  events.addEventListener("trial", (e) => takeTrials(JSON.parse(e.data)));
  events.addEventListener("detail", (e) => { detail = JSON.parse(e.data); }); // drawn with its sample
  events.onmessage = (e) => {
    const s = JSON.parse(e.data);
    const gpus = s.gpus.map((g) => g[0]).filter((w) => w != null);
    s.sum = s.measured; // what the sensors add up to
    const middle = (part) => part[0] ?? 0;
    s.whole = s.plug ?? s.battery?.[0]; // what something that sees all of the PC measures
    s.series = {
      cpu: s.cpu[0], gpu: gpus.length ? gpus.reduce((a, b) => a + b, 0) : null, ram: s.ram[0],
      others: s.whole != null ? Math.max(s.whole - s.sum, 0) : s.total && middle(s.disks) + middle(s.fans) + middle(s.board),
    };
    s.stack = s.whole ?? (s.total ? (s.total[0] + s.total[1]) / 2 : s.sum);
    s.measured = watts = s.whole ?? s.sum; // energy and cost leave out what is estimated, like the history
    if (s.hour) Ledger.put(hours, s.hour);
    if (s.front !== frontsSeen && programsOn()) {
      frontsSeen = s.front;
      if (span === LIVE_S) loadFronts(); // the longer ones wait for their next averages
    }
    samples.push(s);
    const cutoff = s.t - LIVE_S * 1000;
    while (samples.length && samples[0].t < cutoff) samples.shift();
    rimSpeed = (s.measured / 1000 / 3600) * REV_PER_KWH * RIM;
    setStatus("live", L("En vivo", "Live"));
    watchHwinfo(s);
    setText($("bar-watts"), s.measured > 0 ? `${nf0.format(s.measured)} W` : "");
    document.title = s.measured > 0 ? `${nf0.format(s.measured)} W, wattscope` : "wattscope";
    for (const each of glances) each.update(s);
    if (document.hidden && mini) moveDisc(1); // the small window goes on when the page is hidden
    if (document.hidden) return;
    // The first batch brings up to 300 samples: draw once, not once per sample.
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(render);
  };
  events.onerror = async () => {
    if (waiting) { waiting = false; showPage("now"); }
    setStatus("lost", L("Sin conexión", "Not connected"), remote ? L("La PC no responde: puede estar apagada, suspendida o en otra red.", "The PC does not answer: it may be off, asleep or on another network.")
      : L("wattscope está cerrado. Abrilo y se reconecta solo.", "wattscope is closed. Open it and this page will reconnect."));
    document.title = L("wattscope, sin conexión", "wattscope, not connected");
    if (events.readyState !== EventSource.CLOSED) return; // it tries again by itself
    const res = await fetch("/version").catch(() => null);
    if (res?.status === 401) location.reload(); // the key changed: the PC asks for the new one
    else setTimeout(connect, 5000);
  };
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { if (pocket) events?.close(); return; } // what nobody sees does not use data
  render();
  if (remote && events?.readyState !== EventSource.OPEN) connect(); // a phone in the pocket loses it
});
retry.addEventListener("click", connect);
if (pocket) unpack();
route();
connect();
