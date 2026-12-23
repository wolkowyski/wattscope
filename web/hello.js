/* ---------- the welcome ---------- */
// What somebody new sees first. The PC of the drawing comes apart while the text says where each
// figure comes from, and everything on the page is of this PC and of right now.
const LOOKS = { // where the camera goes in each stop
  whole: { near: 0, apart: 0 }, cpu: { focus: "cpu", near: 1, apart: 0 }, gpu0: { focus: "gpu0", near: 0.8, apart: 0 },
  apart: { near: 0, apart: 1 }, psu: { focus: "psu", near: 0.6, apart: 1 }, // in some cases it hides behind the motherboard
};
const LIT = { more: ["ram", "fans", "board", "disks"], rest: ["disks", "fans", "board"] }; // what shines while it is told
const tour = { pc: null, layout: null, made: "", stop: null, look: LOOKS.whole, focus: null, near: 0, apart: 0, time: 0, turned: 0, looping: false, at: 0 };
let helloCanvas = $("hello-pc");

function lookAt(stop) {
  if (tour.stop === stop) return;
  tour.stop = stop;
  tour.look = LOOKS[stop.dataset.look];
  for (const other of document.querySelectorAll(".stop")) other.classList.toggle("now", other === stop);
  roll();
}
const stops = new IntersectionObserver((entries) => { for (const { target, isIntersecting } of entries) if (isIntersecting) lookAt(target); }, { rootMargin: "-48% 0px -48% 0px" });
for (const stop of document.querySelectorAll(".stop")) stops.observe(stop);

/** The drawing exists only while the welcome shows: two at once would be a waste. */
function openTour(s) {
  if (!tour.pc && !tour.failed) {
    tour.pc = Pc3d.start(helloCanvas);
    tour.failed = !tour.pc;
    if (tour.pc) tour.pc.onback = () => { tour.made = ""; };
    $("tour").classList.toggle("flat", !tour.pc);
  }
  const pc = describePc(s), made = JSON.stringify(pc);
  if (!tour.pc) return;
  if (tour.made !== made) {
    Object.assign(tour, { made, layout: Pc3d.layout(pc) });
    tour.pc.build(tour.layout);
  }
  writeScreens(tour.pc, tour.layout, s);
}
/** One picture. Everything goes little by little to where the stop wants it. */
function drawTour(seconds) {
  const { pc, layout, look } = tour, s = samples.at(-1);
  if (!pc || !layout || !s) return false;
  const go = (from, to, speed) => Math.abs(to - from) < 0.002 || reducedMotion.matches ? to : from + (to - from) * Math.min(seconds * speed, 1);
  const wanted = look.focus && layout.pieces.some((p) => p.key === look.focus) ? look.focus : null;
  // From one part to another the camera goes through the whole PC.
  if (tour.focus !== wanted && tour.near < 0.04) tour.focus = wanted;
  tour.near = go(tour.near, tour.focus === wanted && wanted ? look.near : 0, 3);
  tour.apart = go(tour.apart, look.apart, 2.2);
  tour.time += seconds;
  tour.turned = go(tour.turned, look.near ? 0 : Math.sin(tour.time * 0.22) * 0.32, 1.5);
  for (const p of layout.pieces) if (p.spins) p.turn = ((p.turn ?? 0) + ((s.rpm.length ? READINGS.fans(p.i ?? 0, s).rpm : null) ?? 900) / 60 / SLOWED * seconds * 2 * Math.PI) % (2 * Math.PI);
  const [yaw, pitch] = layout.home, lit = LIT[tour.stop?.id.slice(6)] ?? [], tint = getComputedStyle(helloCanvas);
  pc.draw({
    yaw: yaw + tour.turned, pitch, zoom: 1, apart: tour.apart, area: narrow.matches ? [0.02, 0.04, 0.98, 0.96] : [0.04, 0.08, 0.96, 0.92], time: tour.time,
    focus: { key: tour.focus, near: tour.near }, ...lightsNow(), table: document.documentElement.dataset.theme === "dark" ? 1 : 0, tint: tint.getPropertyValue("--ink").trim(), hot: (p) => lit.includes(p.key) ? 0.35 * tour.apart : 0,
  }, sharpness(), glows());
  return tour.focus !== wanted || Math.abs(tour.near - (wanted ? look.near : 0)) > 0.002 || Math.abs(tour.apart - look.apart) > 0.002;
}
function rollTour(now) {
  const shows = page === "hello" && !document.hidden && onScreen.has("tour"), seconds = Math.min(now - tour.at, 100) / 1000;
  if (tour.looping) keepUp(now - tour.at);
  tour.at = now;
  tour.looping = shows && (drawTour(seconds) || goesByItself());
  if (tour.looping) paced(40, rollTour);
}
function roll() {
  if (tour.looping || page !== "hello") return;
  tour.looping = true;
  tour.at = performance.now();
  requestAnimationFrame(rollTour);
}
addEventListener("focus", roll);
new ResizeObserver(roll).observe($("hello-stage"));

/** What is said under each stop, with the line of its kind: `[kind, figure, text]`. */
function liveOf(s) {
  const gpus = s.gpus.map((g, i) => [g, shortName(meta.gpus[i])]).filter(([g]) => g[0] != null), limit = meta.gpu_needs_limit && !meta.config.gpu_w;
  const estimated = s.total && [s.total[0] - s.sum, s.total[1] - s.sum], sees = hwinfoSees(s);
  return {
    cpu: s.cpu[0] == null ? ["none", "", L("En esta PC, Windows no lo informa. Con HWiNFO abierto se mide igual.", "On this PC, Windows does not report it. With HWiNFO open it is measured all the same.")]
      : s.cpu[1] === "est" ? ["est", `≈ ${fmtRange(s.cpu.slice(3))}`, L("ahora. En esta PC nada lo mide, así que se estima por cuánto trabaja.", "now. On this PC nothing measures it, so it is estimated by how much it works.")]
      : ["meas", fmtW(s.cpu[0]), s.cpu[2] === "HWiNFO" ? L("ahora. En esta PC lo mide HWiNFO.", "now. On this PC HWiNFO measures it.") : L("ahora, en esta PC", "now, on this PC")],
    gpu: !meta.gpus.length ? ["none", "", L("Esta PC no tiene una placa de video aparte.", "This PC has no video card of its own.")]
      : gpus.length ? [gpus[0][0][1], gpus.map(([[w, kind]]) => `${kind === "est" ? "≈ " : ""}${fmtW(w)}`).join(" + "), L(`ahora, tu ${gpus.map(([, name]) => name).join(L(" y tu ", " and your "))}`, `now, your ${gpus.map(([, name]) => name).join(" and your ")}`)]
      : ["none", "", limit ? L("A la tuya le falta el límite: se carga en Tu PC.", "Yours needs its limit: it is filled in in Your PC.") : L("El driver de la tuya no lo informa.", "The driver of yours does not report it.")],
    hwinfo: s.hwinfo === "on" ? ["meas", s.ram[2] === "HWiNFO" ? fmtW(s.ram[0]) : L("Listo", "Done"), s.ram[2] === "HWiNFO" ? L("ahora, tu memoria RAM", "now, your RAM") : L(`Ya lee ${sees}.`, `It already reads ${sees}.`)] : s.hwinfo === "silent" ? ["none", "", L("Está abierto, pero todavía no comparte sus datos.", "It is open, but it does not share its data yet.")] : ["none", "", L("Todavía no está abierto en esta PC.", "It is not open on this PC yet.")],
    rest: estimated && estimated[1] > 0.5 ? ["est", `≈ ${fmtRange(estimated)}`, L("ahora, entre todos", "now, among all of them")] : ["none", "", L("Todavía faltan datos para estimarlo.", "There is not enough data to estimate it yet.")],
    outlet: s.plug != null ? ["meas", fmtW(s.plug), L("ahora, en tu enchufe", "now, at your plug")] : s.outlet ? ["est", `≈ ${fmtRange(s.outlet)}`, L("ahora, desde el enchufe", "now, from the outlet")] : ["none", "", L("En esta PC no hay con qué estimarlo.", "There is nothing to estimate it with on this PC.")],
  };
}
/** What HWiNFO adds on this PC, in a few words. */
function hwinfoSees(s) {
  const modules = (detail?.ram.modules ?? []).filter(([w]) => w != null).length, temps = [detail?.cpu.temp, ...(detail?.board ?? []).map((b) => b[1])].filter((t) => t != null).length;
  const list = [modules && L(modules === 1 ? "los watts de un módulo de RAM" : `los watts de ${modules} módulos de RAM`, modules === 1 ? "the watts of one RAM module" : `the watts of ${modules} RAM modules`), s.rpm.length && L(`la velocidad de ${s.rpm.length} conectores de ventiladores`, `the speed of ${s.rpm.length} fan headers`), temps && L(`${temps} temperaturas`, `${temps} temperatures`)].filter(Boolean);
  return list.length > 1 ? `${list.slice(0, -1).join(", ")}${L(" y ", " and ")}${list.at(-1)}` : list[0] ?? L("sus sensores", "its sensors");
}

/* What only the user knows: the same settings of Your PC, in the order of the guide. */
let yoursDrawn = "";
function renderYours() {
  const steps = guideSteps().filter(({ id }) => id !== "phone"), now = JSON.stringify(steps.map((step) => step.done()));
  if (now === yoursDrawn) return;
  yoursDrawn = now;
  $("yours").replaceChildren(...steps.map((step, i) => {
    const done = step.done(), button = el("button", { type: "button", className: !done && steps.findIndex((one) => !one.done()) === i ? "primary" : "" }, done ? L("Cambiar", "Change") : L("Elegir", "Choose"));
    button.ariaLabel = `${button.textContent}: ${step.title}`;
    button.addEventListener("click", () => guideTo(guideSteps().indexOf(step)));
    const node = el("li", {}, icon({ setup: "psu", inside: "fans", price: "outlet" }[step.id] ?? "board"), el("div", {}, el("h3", {}, step.title), el("p", {}, step.text)), el("span", { className: "done" }, done ? L("Listo", "Done") : ""), button);
    node.dataset.done = done;
    return node;
  }));
}

let helloPhone = "";
function renderHelloPhone() {
  const key = meta.config.phone, { nodes, shut, link } = phoneScreen(), now = JSON.stringify([key, door, shut, phoneError]);
  if (now === helloPhone) return;
  helloPhone = now;
  $("hello-handset").replaceChildren(...nodes);
  const go = (text, className = "") => el("a", { className: `button ${className}`, href: "#phone" }, text), on = el("button", { type: "button", className: "primary" }, L("Activar", "Turn on"));
  on.addEventListener("click", async () => { on.disabled = true; await setPhone("new"); on.disabled = false; });
  $("hello-phone-text").replaceChildren(
    el("p", {}, L("Los watts, el costo y las temperaturas, desde el teléfono. Sirve para dejar la PC trabajando y mirarla desde el sillón.", "The watts, the cost and the temperatures, on your phone. It is for leaving the PC at work and looking at it from the sofa.")),
    ...(!key ? [el("p", { className: "note" }, L("Está apagado hasta que lo actives. En tu casa va por el wifi sin cifrar, y nadie entra sin el código.", "It is off until you turn it on. At home it goes through the wifi without encryption, and nobody comes in without the code.")), el("p", { className: "save" }, on)]
      : shut ? [el("p", {}, L("Falta un permiso de Windows para que el teléfono pueda entrar.", "A permission of Windows is missing for the phone to come in.")), el("p", { className: "save" }, go(L("Ver cómo darlo", "See how to give it"), "primary"))]
      : link ? [el("ol", {}, el("li", {}, L("Conectá el teléfono al mismo wifi que la PC.", "Connect the phone to the same wifi as the PC.")), el("li", {}, L("Abrí la cámara y apuntá al código.", "Open the camera and point it at the code."))), el("p", { className: "save" }, go(L("Más opciones", "More options")))]
      : [el("p", { className: "save" }, go(L("Más opciones", "More options")))]),
    ...(phoneError ? [el("p", { role: "alert" }, phoneError)] : []),
  );
}

/** Its icon is read from the copy on this PC, so it shows as soon as there is one. */
let logoFor = "";
function showLogo(state) {
  if (logoFor === state) return;
  logoFor = state;
  for (const img of document.querySelectorAll(".hwinfo-logo")) {
    img.onload = () => { img.hidden = false; img.parentNode.classList.add("with-logo"); };
    img.src = `/hwinfo.ico?${state}`;
  }
}
function renderHello(s) {
  if (!s) return;
  const some = wattsNow(s);
  setText($("hello-watts"), some);
  setText($("hello-say"), some ? L("usa tu PC ahora mismo", "is what your PC uses right now") : L("Cuánta electricidad usa tu PC", "How much electricity your PC uses"));
  for (const node of document.querySelectorAll("[data-live]")) {
    const [kind, figure, text] = liveOf(s)[node.dataset.live];
    node.closest(".stop").dataset.kind = kind;
    setText(node.firstElementChild, figure);
    setText(node.lastElementChild, text);
  }
  showLogo(s.hwinfo);
  const check = $("hwinfo-check"), [title, text] = {
    on: [L("Listo", "Done"), L(`wattscope ya lee ${hwinfoSees(s)}.`, `wattscope already reads ${hwinfoSees(s)}.`)],
    silent: [L("Falta un paso", "One step to go"), HWINFO_SILENT],
    closed: [L("Esperando a HWiNFO", "Waiting for HWiNFO"), L("Cuando lo abras, acá dice qué encontró. No hace falta volver a cargar la página.", "When you open it, this says what it found. There is no need to load the page again.")],
  }[s.hwinfo];
  check.dataset.state = s.hwinfo;
  setText(check.children[0], title);
  setText(check.children[1], text);
  openTour(s);
  renderYours();
  renderHelloPhone();
  roll();
}
/** Whoever goes on to the figures has seen it: it does not come back, unless they want it to. */
function leaveHello() {
  const welcome = $("hello-once").checked ? "done" : "";
  if (meta && meta.config.welcome !== welcome) {
    meta.config.welcome = welcome;
    saveConfig({ welcome }).catch(() => {}); // it is offered again next time
  }
  if (!tour.pc) return;
  helloCanvas.getContext("webgl2").getExtension("WEBGL_lose_context")?.loseContext();
  const fresh = helloCanvas.cloneNode(); // a canvas that lost its drawing for good does not get another one
  helloCanvas.replaceWith(fresh);
  helloCanvas = fresh;
  Object.assign(tour, { pc: null, layout: null, made: "" });
}
