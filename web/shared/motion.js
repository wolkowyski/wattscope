/* ---------- motion ---------- */
// Dots, disc and heat share one slow clock, which stops when nobody is looking at the page: what
// measures the consumption should not add to it. The relief has another one, as fast as each one chose.
const FRAME_MS = 80;
const PERIOD = 20; // distance between two dots or dashes on a cable
const rim = $("rim"),
  heat = document.querySelector(".heat svg");
let rimSpeed = 0,
  rimPos = 0,
  lastFrame = 0;
function moveDisc(seconds) {
  rimPos = (rimPos + rimSpeed * seconds) % RIM; // the pattern repeats on every turn
  for (const each of [rim, ...[...glances].map(({ wheel }) => wheel)])
    each.style.transform = `translateX(${(-rimPos / 16).toFixed(3)}rem)`;
}
/** Whether what moves by itself may move: the guided test measures the PC, not this page. */
const goesByItself = () =>
  document.body.dataset.state === "live" &&
  !document.hidden &&
  document.hasFocus() &&
  !reducedMotion.matches &&
  !trials.running;
setInterval(() => {
  const now = performance.now(),
    seconds = Math.min(now - lastFrame, 1000) / 1000;
  const live = document.body.dataset.state === "live" && !document.hidden && (onScreen.size > 0 || !!onView),
    smooth = live && goesByItself();
  if (!flowing) flow();
  if (!smooth && (now - lastFrame < 1000 || !live)) return; // the disc still steps every second
  lastFrame = now;
  if (onScreen.has("meter") || onView) moveDisc(seconds);
  if (!smooth) return;
  if (onScreen.has("diagram")) {
    for (const c of cables.values()) {
      if (c.kind === "none") continue;
      c.at = (c.at + c.speed * seconds) % PERIOD;
      (c.kind === "est" ? c.core : c.dots).style.strokeDashoffset = -c.at.toFixed(1);
    }
    heat.style.transform = `translateY(${(Math.sin(now / 400) * 2).toFixed(1)}px)`;
  }
  for (const r of [...(onScreen.has("diagram") ? treeRotors : []), ...(onScreen.has("panel") ? spinning : [])]) {
    r.at = (r.at + (r.turns ?? 0) * seconds * 360) % 360;
    r.blades.setAttribute("transform", `rotate(${r.at.toFixed(1)} 32 32)`);
  }
}, FRAME_MS);
/** Calls back so many times per second. A plain requestAnimationFrame would wake the page up on every one of the 240 of some monitors. */
const paced = (rate, run) => setTimeout(() => requestAnimationFrame(run), 1000 / rate - 1000 / 120);
const USUAL_MOTION = pocket ? "3" : "30"; // a phone has a battery to look after
let flowRate = Number(localStorage.getItem("wattscope.motion") ?? USUAL_MOTION),
  flowing = false,
  flowedAt = 0,
  lateFrames = 0,
  coarse = 1;
function flow(now = performance.now()) {
  flowing = flowRate > 0 && reliefPower > 0 && page !== "obs" && goesByItself();
  if (!flowing) return;
  const passed = now - flowedAt,
    seconds = Math.min(passed, 400) / 1000,
    late = passed > Math.max((2.5 * 1000) / flowRate, 250 * (samples.at(-1)?.battery?.[0] ? 1 : 0)) && passed < 1000;
  flowedAt = now;
  // A video card that cannot keep up gets fewer dots to work out, and then fewer pictures.
  lateFrames = Math.max(lateFrames + (late ? 1 : -0.1), 0);
  if (lateFrames > 15) {
    lateFrames = 0;
    if (coarse > 0.5) coarse -= 0.25;
    else flowRate = Math.min(flowRate, 10);
  }
  ground.paint(seconds);
  if (onScreen.has("view")) relief.paint(seconds);
  paced(samples.at(-1)?.battery?.[0] ? Math.min(flowRate, 10) : flowRate, flow); // on a battery, less
}
const onScreen = new Set(); // what does not show does not move either
const watcher = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) onScreen[isIntersecting ? "add" : "delete"](target.id);
});
for (const id of [
  "diagram",
  "view",
  "panel",
  "lesson",
  "plate-figure",
  "meter",
  "phone",
  "trial",
  "working",
  "tour",
  "hello-phone",
])
  watcher.observe($(id));

/* ---------- relief map ---------- */
// Contour lines that a shader draws. Without WebGL, or if it would run on the processor, there are
// none and nothing else changes.
const RELIEF = `#version 300 es
precision highp float;
uniform vec2 size; uniform float unit, time, peaks, amount; uniform vec3 tones[3]; uniform vec3 hills[8]; out vec4 color;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p), u = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), u.x), u.y); }
float layers(vec2 p, int fine) { float v = 0., a = .5; for (int i = 0; i < fine; i++) { v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= .5; } return v; }
void main() {
  vec2 p = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y) / unit, q = p * .0021 + vec2(4.1, 2.6);
  vec2 w = vec2(layers(q + vec2(0, time * .035), 2), layers(q + vec2(5.2, -time * .03), 2)) + .09; // what the finer layers would add on average
  float land = layers(q + 1.8 * w, 4), hill = 0.;
  for (int i = 0; i < 8; i++) { vec2 d = (p - hills[i].xy) / 135.; hill += hills[i].z * exp(-dot(d, d)); }
  // Every fifth line is thicker, as on a map: that is how a height is counted.
  float height = land * mix(19., 4., peaks) + hill * 5. + time * mix(-.03, .05, peaks), rise = fwidth(height), level = floor(height + .5), main = step(abs(mod(level + .5, 5.) - .5), .5) * (1. - peaks);
  float line = 1. - smoothstep(rise * (.4 + .5 * main), rise * (1.3 + .8 * main), abs(height - level));
  line *= mix(.5, 1., max(main, peaks)) * (1. - smoothstep(.3, .7, rise) * (1. - peaks)); // where they would touch, they fade
  float hot = clamp(hill, 0., 1.);
  vec3 mixed = mix(mix(tones[0], tones[1], smoothstep(.3, .7, w.x)), tones[2], smoothstep(.35, .75, w.y));
  vec3 heat = mix(mix(tones[0], tones[1], smoothstep(0., .5, hot)), tones[2], smoothstep(.5, 1., hot));
  // Each step of the land a little fuller than the one below, and the crosses of the survey.
  vec2 c = abs(fract(p / 192. + .5) - .5) * 192.;
  float step5 = mod(floor(height), 5.) / 5. * .2, mark = step(min(c.x, c.y), .6) * step(max(c.x, c.y), 5.) * .8;
  float a = max(line, mark * (1. - peaks)) * amount * mix(1., .55 + hot, peaks) + step5 * amount * (1. - peaks) + hot * .12 * peaks;
  color = vec4(mix(mixed, heat, peaks) * a, a);
}`;
let reliefPower = Number(localStorage.getItem("wattscope.relief") ?? 1); // how strong it was chosen, 0 for none
/** `hills` gives `[x, y, height]` of what rises, if there is something. */
function reliefMap(canvas, { tones, amount, hills }) {
  let gl,
    at = {},
    time = 40;
  function start() {
    gl = canvas.getContext("webgl2", {
      antialias: false,
      powerPreference: "low-power",
      failIfMajorPerformanceCaveat: true,
    });
    if (!gl) return;
    const program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, "#version 300 es\nin vec2 a; void main() { gl_Position = vec4(a, 0, 1); }"],
      [gl.FRAGMENT_SHADER, RELIEF],
    ]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl = null;
      return;
    }
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const corner = gl.getAttribLocation(program, "a");
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    at = Object.fromEntries(
      ["size", "unit", "time", "peaks", "amount", "tones", "hills"].map((name) => [
        name,
        gl.getUniformLocation(program, name),
      ]),
    );
  }
  start();
  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    gl = null;
  }); // the driver restarted
  canvas.addEventListener("webglcontextrestored", () => {
    start();
    paint(0);
  });
  const heights = new Float32Array(24);
  /** `bigger`: how many times the usual detail, for a photo. */
  function paint(seconds, bigger = 0) {
    const { clientWidth: w, clientHeight: h } = canvas,
      strength = amount() * reliefPower;
    canvas.style.visibility = strength ? "" : "hidden";
    if (!gl || !w || !h || !strength) return;
    time += seconds * (0.8 + Math.min(watts / 250, 2)); // the more the PC uses, the faster it flows
    const scale = bigger || Math.min(devicePixelRatio, hills ? 1.25 : 1) * coarse,
      W = Math.round(w * scale),
      H = Math.round(h * scale);
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }
    gl.viewport(0, 0, W, H);
    gl.uniform2f(at.size, W, H);
    gl.uniform1f(at.unit, U * scale);
    gl.uniform1f(at.time, time);
    gl.uniform1f(at.peaks, hills ? 1 : 0);
    gl.uniform1f(at.amount, Math.min(strength, 1));
    const style = getComputedStyle(canvas);
    gl.uniform3fv(
      at.tones,
      tones.flatMap((name) =>
        [1, 3, 5].map(
          (i) =>
            parseInt(
              style
                .getPropertyValue(name)
                .trim()
                .slice(i, i + 2),
              16,
            ) / 255,
        ),
      ),
    );
    if (hills) {
      const goal = hills(),
        k = seconds ? Math.min(seconds * 2, 1) : 1; // they rise and sink little by little
      for (let i = 0; i < 8; i++) {
        const [x, y, z] = goal[i] ?? [heights[i * 3], heights[i * 3 + 1], 0];
        heights.set([x, y, heights[i * 3 + 2] + (z - heights[i * 3 + 2]) * k], i * 3);
      }
      gl.uniform3fv(at.hills, heights);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  new ResizeObserver(() => paint(0)).observe(canvas);
  return { paint };
}
const ground = reliefMap($("ground"), {
  tones: ["--cpu", "--gpu", "--ram"],
  amount: () => (document.documentElement.dataset.theme === "dark" ? 0.2 : 0.17) * (page === "hello" ? 1.4 : 1),
});
const relief = reliefMap($("relief"), {
  tones: ["--land", "--warm", "--glow"],
  amount: () => 0.7,
  hills: () => scene.hills ?? [],
});
