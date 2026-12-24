/* ---------- render ---------- */
/** Puts the latest reading on the page in sight: the others catch up when they are opened. */
function render() {
  if (!meta) return;
  const s = samples.at(-1);
  if (page === "now") {
    if (!isFolded("flow")) renderDiagram(s);
    renderToday(s);
    renderFinish(s);
    renderPeers(s);
    if (!isFolded("inside")) renderParts(s);
    renderStats(s);
    if (unrolled === 1) drawChart();
    if (!remote) {
      $("working").hidden = !programsOn();
      takeWorkers();
    }
  } else if (page === "history") {
    renderHistory();
    renderLog();
    renderAuto();
    if (s) {
      renderSession(s);
      renderRecords(s);
    }
  } else if (page === "hello") {
    renderHello(s);
  } else if (page === "pc") {
    renderSide();
    renderPlate(s);
    renderCooling(s);
    renderSources(s);
    renderQuality(s);
    renderOwn(s);
    renderTrial();
    renderWhatif(s);
    renderPhone();
    renderData();
    if (s && !remote) {
      renderEvery(s);
      $("cpu-w-field").hidden = s.cpu[1] === "meas";
    }
    if (!remote) renderUsual();
    renderScreens();
    if (!remote) renderPeerList();
  }
  if (gone && s) blankFigures();
  renderGuide();
  aim?.scrollIntoView({ behavior: "instant" });
  if (performance.now() > aimUntil) aim = null;
}

/* ---------- live stream ---------- */
const status = $("status"),
  statusText = $("status-text");
let events = null,
  frame = 0;
function setStatus(state, text) {
  document.body.dataset.state = state;
  status.dataset.state = state;
  setText(statusText, text);
}

// A PC that turns off, or loses its power, does not hang up: the connection looks open and nothing
// comes. So this counts the silence, and does the calling again by itself, without waiting for the
// minutes that a browser waits.
const SHORT_WAIT = 3000,
  LONG_WAIT = 8000,
  AGAIN = 4000; // milliseconds
let heardAt = 0,
  waitsFrom = 0,
  triedAt = 0,
  checkedAt = 0,
  failures = 0,
  again = 0,
  searching = false,
  searchedAt = -Infinity; // `searching`: by hand, with the button
/** How long without a reading is too long: three that did not come, and something else for a slow network. */
const patience = () => (3 * Math.max(Number(meta?.config.every) || 1, remote ? LIGHT_S : 1) + 6) * 1000;
function callLater() {
  clearTimeout(again);
  // Calling a PC that sleeps could wake it up, so from another device it is up to the person.
  if (remote && gone?.why === "asleep") return;
  // From far away and after a while, less often: a phone has a battery to look after.
  again = setTimeout(connect, !gone ? 500 : !remote ? AGAIN : Math.min(AGAIN + (Date.now() - gone.at) / 20, 60_000));
}
function giveUp(why, at) {
  searching = false;
  events?.close();
  goAway(why, at);
  callLater();
}
setInterval(() => {
  const now = performance.now();
  if (now - checkedAt > 3000) {
    heardAt = triedAt = now;
    if (waitsFrom) waitsFrom = now;
  } // it was this page that slept
  checkedAt = now;
  if (document.hidden && pocket) return; // it hung up by itself
  const state = document.body.dataset.state,
    calls = events?.readyState === EventSource.CONNECTING;
  if (state === "live" && now - heardAt > patience()) giveUp("silent");
  else if (state === "wait" && now - waitsFrom > (samples.length ? SHORT_WAIT : LONG_WAIT)) giveUp("silent");
  else if (calls && now - triedAt > LONG_WAIT) giveUp("silent");
  else if (gone) renderAway(); // how long ago it was
}, 1000);

function connect() {
  clearTimeout(again);
  events?.close();
  triedAt = performance.now();
  if (!gone) {
    waitsFrom ||= triedAt;
    setStatus("wait", samples.length ? L("Reconectando", "Reconnecting") : L("Conectando", "Connecting"));
  }
  events = new EventSource(remote && wantsDetail() ? "/events?detail" : "/events");
  events.onopen = () => {
    samples = []; // the collector sends its recent samples again on every connection
    savedAt = null;
    loadHistory();
    loadTrend();
  };
  events.addEventListener("meta", (e) => {
    const fresh = JSON.parse(e.data);
    Object.assign(fresh, { portable: fresh.form === "laptop", desktop: fresh.form === "desktop" });
    if (!fresh.desktop) fresh.psu = null; // one that was chosen for another kind of PC
    if (meta && meta.version !== fresh.version) return location.reload(); // updated meanwhile
    const replaced = meta && meta.history !== fresh.history,
      first = !meta;
    for (const [key, at] of justSaved)
      if (meta && Date.now() - at < 3000) fresh.config[key] = meta.config[key];
      else justSaved.delete(key);
    if (unsaved) Object.assign(fresh.config, unsaved); // chosen on the drawing and still on its way
    if (remote) {
      /* each phone keeps its own language */
    } else if (!fresh.config.lang) {
      // Nobody chose yet: the browser knows better than Windows which language this person reads.
      saveConfig({ lang }).catch(() => {}); // it is tried again on the next visit
    } else if (fresh.lang !== lang) {
      // chosen in another tab
      localStorage.setItem("wattscope.lang", fresh.lang);
      return location.reload();
    }
    if (fresh.config.welcome === "done")
      localStorage.setItem("wattscope.welcomed", "yes"); // from now on, without waiting to know
    else localStorage.removeItem("wattscope.welcomed");
    const switched = meta?.config.programs !== fresh.config.programs;
    meta = fresh;
    setText($("version"), meta.version);
    takeRates();
    takeHouse();
    if (first) greet();
    renderForm();
    renderOptions();
    document.documentElement.classList.toggle("control", canControl());
    renderUpdate();
    if (switched) {
      known = null;
      programs.key = "";
      loadFronts();
      drawHistoryAgain();
    }
    if (!remote && meta.config.phone) askDoor();
    if (replaced) {
      programs.key = "";
      forgetHours();
    }
  });
  events.addEventListener("sessions", (e) => takeSessions(JSON.parse(e.data)));
  events.addEventListener("marks", (e) => takeFlags(JSON.parse(e.data)));
  events.addEventListener("alerts", (e) => takeAlerts(JSON.parse(e.data)));
  events.addEventListener("trial", (e) => takeTrials(JSON.parse(e.data)));
  events.addEventListener("finish", (e) => takeFinish(JSON.parse(e.data)));
  events.addEventListener("peers", (e) => takePeers(JSON.parse(e.data)));
  events.addEventListener("detail", (e) => {
    detail = JSON.parse(e.data);
  }); // drawn with its sample
  events.addEventListener("bye", (e) => giveUp(e.data, Date.now()));
  events.onmessage = (e) => {
    const s = JSON.parse(e.data);
    heardAt = performance.now();
    waitsFrom = failures = 0;
    searching = false;
    if (gone) comeBack();
    const gpus = s.gpus.map((g) => g[0]).filter((w) => w != null);
    s.sum = s.measured; // what the sensors add up to
    const middle = (part) => part[0] ?? 0;
    s.whole = s.plug ?? s.battery?.[0]; // what something that sees all of the PC measures
    s.series = {
      cpu: s.cpu[0],
      gpu: gpus.length ? gpus.reduce((a, b) => a + b, 0) : null,
      ram: s.ram[0],
      others:
        s.whole != null ? Math.max(s.whole - s.sum, 0) : s.total && middle(s.disks) + middle(s.fans) + middle(s.board),
    };
    s.stack = s.whole ?? (s.total ? half(s.total) : s.sum);
    s.measured = s.whole ?? s.sum; // energy and cost leave out what is estimated, like the history
    s.guess = !s.measured && s.total ? half(s.total) : 0;
    watts = s.measured || s.guess;
    if (s.hour) Ledger.put(hours, s.hour);
    if (s.front !== frontsSeen && programsOn()) {
      frontsSeen = s.front;
      if (span === LIVE_S) loadFronts(); // the longer ones wait for their next averages
    }
    samples.push(s);
    const cutoff = s.t - LIVE_S * 1000;
    while (samples.length && samples[0].t < cutoff) samples.shift();
    rimSpeed = (watts / 1000 / 3600) * REV_PER_KWH * RIM;
    setStatus("live", L("En vivo", "Live"));
    watchHwinfo(s);
    setText($("bar-watts"), wattsNow(s));
    document.title = [wattsNow(s), "wattscope"].filter(Boolean).join(", ");
    for (const each of glances) each.update(s);
    if (document.hidden && mini) moveDisc(1); // the small window goes on when the page is hidden
    if (document.hidden) return;
    // The first batch brings up to 300 samples: draw once, not once per sample.
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(render);
  };
  events.onerror = async () => {
    const mine = events,
      refused = mine.readyState === EventSource.CLOSED;
    mine.close();
    if (waiting) {
      waiting = false;
      showPage("now");
    }
    if (refused && (await fetch("/version").catch(() => null))?.status === 401) return location.reload(); // the key changed: the PC asks for the new one
    if (mine !== events) return; // it was called again meanwhile
    // Once can be the wifi, and the figures wait a little. Twice in a row, nobody is there.
    if (gone || ++failures > 1 || !samples.length) return giveUp("silent");
    waitsFrom ||= performance.now();
    setStatus("wait", L("Reconectando", "Reconnecting"));
    callLater();
  };
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    if (pocket) events?.close();
    return;
  } // what nobody sees does not use data
  render();
  if (remote && gone?.why !== "asleep" && events?.readyState !== EventSource.OPEN) connect(); // a phone in the pocket loses it
});
$("retry").addEventListener("click", () => {
  searching = true;
  searchedAt = performance.now();
  connect();
  renderAway();
});
if (pocket) unpack();
route();
connect();
