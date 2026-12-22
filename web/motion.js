/* ---------- motion ---------- */
// Dots, disc and heat share one slow clock, which stops when nobody is looking at the page: what
// measures the consumption should not add to it.
const FRAME_MS = 80;
const PERIOD = 20; // distance between two dots or dashes on a cable
const rim = $("rim"), heat = document.querySelector(".heat svg");
let rimSpeed = 0, rimPos = 0, lastFrame = 0, ticks = 0;
function moveDisc(seconds) {
  rimPos = (rimPos + rimSpeed * seconds) % RIM; // the pattern repeats on every turn
  for (const each of [rim, ...[...glances].map(({ wheel }) => wheel)]) each.style.transform = `translateX(${(-rimPos / 16).toFixed(3)}rem)`;
}
setInterval(() => {
  const now = performance.now(), seconds = Math.min(now - lastFrame, 1000) / 1000;
  const live = document.body.dataset.state === "live" && !document.hidden && (onScreen.size > 0 || !!onView);
  const smooth = live && document.hasFocus() && !reducedMotion.matches && !trials.running; // the test measures the PC, not this
  if (!smooth && (now - lastFrame < 1000 || !live)) return; // the disc still steps every second
  lastFrame = now;
  if (onScreen.has("meter") || onView) moveDisc(seconds);
  if (!smooth) return;
  // So slow that a few frames are enough: 3 per second for the background and 6 behind the PC.
  if (++ticks % 4 === 0) ground.paint(seconds * 4);
  if (ticks % 2 === 0 && onScreen.has("view")) relief.paint(seconds * 2);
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
const onScreen = new Set(); // what does not show does not move either
const watcher = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) onScreen[isIntersecting ? "add" : "delete"](target.id);
});
for (const id of ["diagram", "view", "panel", "meter", "phone", "trial"]) watcher.observe($(id));

/* ---------- relief map ---------- */
// Contour lines that a shader draws. Without WebGL, or if it would run on the processor, there are
// none and nothing else changes.
const RELIEF = `#version 300 es
precision highp float;
uniform vec2 size; uniform float unit, time, peaks, amount; uniform vec3 tones[3]; uniform vec3 hills[8]; out vec4 color;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p), u = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), u.x), u.y); }
float layers(vec2 p) { float v = 0., a = .5; for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= .5; } return v; }
void main() {
  vec2 p = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y) / unit, q = p * .0021 + vec2(4.1, 2.6);
  vec2 w = vec2(layers(q + vec2(0, time * .035)), layers(q + vec2(5.2, -time * .03)));
  float land = layers(q + 1.8 * w), hill = 0.;
  for (int i = 0; i < 8; i++) { vec2 d = (p - hills[i].xy) / 135.; hill += hills[i].z * exp(-dot(d, d)); }
  float height = land * mix(7., 4., peaks) + hill * 5., rise = fwidth(height);
  float g = fract(height + time * mix(-.015, .05, peaks)), line = 1. - smoothstep(rise * .55, rise * 1.6, min(g, 1. - g));
  float hot = clamp(hill, 0., 1.);
  vec3 mixed = mix(mix(tones[0], tones[1], smoothstep(.3, .7, w.x)), tones[2], smoothstep(.35, .75, w.y));
  vec3 heat = mix(mix(tones[0], tones[1], smoothstep(0., .5, hot)), tones[2], smoothstep(.5, 1., hot));
  float a = line * amount * mix(1., .55 + hot, peaks) + hot * .12 * peaks;
  color = vec4(mix(mixed, heat, peaks) * a, a);
}`;
let reliefPower = Number(localStorage.getItem("wattscope.relief") ?? 1); // how strong it was chosen, 0 for none
/** `hills` gives `[x, y, height]` of what rises, if there is something. */
function reliefMap(canvas, { tones, amount, hills }) {
  let gl, at = {}, time = 40;
  function start() {
    gl = canvas.getContext("webgl2", { antialias: false, powerPreference: "low-power", failIfMajorPerformanceCaveat: true });
    if (!gl) return;
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, "#version 300 es\nin vec2 a; void main() { gl_Position = vec4(a, 0, 1); }"], [gl.FRAGMENT_SHADER, RELIEF]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { gl = null; return; }
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const corner = gl.getAttribLocation(program, "a");
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    at = Object.fromEntries(["size", "unit", "time", "peaks", "amount", "tones", "hills"].map((name) => [name, gl.getUniformLocation(program, name)]));
  }
  start();
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); gl = null; }); // the driver restarted
  canvas.addEventListener("webglcontextrestored", () => { start(); paint(0); });
  const heights = new Float32Array(24);
  /** `bigger`: how many times the usual detail, for a photo. */
  function paint(seconds, bigger = 0) {
    const { clientWidth: w, clientHeight: h } = canvas, strength = amount() * reliefPower;
    canvas.style.visibility = strength ? "" : "hidden";
    if (!gl || !w || !h || !strength) return;
    time += seconds * (0.4 + Math.min(watts / 250, 2)); // the more the PC uses, the faster it flows
    const scale = bigger || Math.min(devicePixelRatio, hills ? 1.25 : 1), W = Math.round(w * scale), H = Math.round(h * scale);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    gl.viewport(0, 0, W, H);
    gl.uniform2f(at.size, W, H);
    gl.uniform1f(at.unit, U * scale);
    gl.uniform1f(at.time, time);
    gl.uniform1f(at.peaks, hills ? 1 : 0);
    gl.uniform1f(at.amount, Math.min(strength, 1));
    const style = getComputedStyle(canvas);
    gl.uniform3fv(at.tones, tones.flatMap((name) => [1, 3, 5].map((i) => parseInt(style.getPropertyValue(name).trim().slice(i, i + 2), 16) / 255)));
    if (hills) {
      const goal = hills(), k = seconds ? Math.min(seconds * 2, 1) : 1; // they rise and sink little by little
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
const ground = reliefMap($("ground"), { tones: ["--cpu", "--gpu", "--ram"], amount: () => document.documentElement.dataset.theme === "dark" ? 0.2 : 0.17 });
const relief = reliefMap($("relief"), { tones: ["--land", "--warm", "--glow"], amount: () => 0.7, hills: () => scene.hills ?? [] });
