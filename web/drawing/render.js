"use strict";
/**
 * Draws the PC with WebGL 2 and nothing else.
 */
const Pc3d = (() => {
  const { add, sub, dot, cross, unit, mul, basis, STILL, spun, linear, rainbow, eased, times, sheet } = Solids;
  const { fanFrame, fanRing, fanBlades, fanStator } = Models;
  const { PACE, CELL, airflow, beamsOf, cellsOf } = Light;

  const HALO = 76;
  const halo = () =>
    sheet(
      [
        [-HALO, -HALO, 14.5],
        [HALO, -HALO, 14.5],
        [HALO, HALO, 14.5],
        [-HALO, HALO, 14.5],
      ],
      [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ],
    );

  const VERTEX = `#version 300 es
layout(location=0) in vec3 p; layout(location=1) in vec3 n; layout(location=2) in vec4 c; layout(location=3) in float e;
uniform mat4 view, model, sun; out vec3 at, normal, own; out vec4 tone, shade; out float led;
void main() { vec4 w = model * vec4(p, 1); at = w.xyz; own = p; normal = mat3(model) * n; tone = c; led = e; shade = sun * w; gl_Position = view * w; }`;
  // What both ways of drawing it have in common.
  const SHARED = `#version 300 es
precision highp float; precision highp sampler2DShadow; precision highp sampler3D;
in vec3 at, normal, own; in vec4 tone, shade; in float led; out vec4 color;
const int GLASS = 1, HALO = 2, LABEL = 3, FLOOR = 4, GLOW = 5; const vec3 SUN = vec3(.3796, .6749, .6327);
uniform vec3 eye, dye; uniform float ink, time, alpha, hue0, dim, level, power, there; uniform int mode, lights, lampCount;
uniform vec4 heat, pick; uniform sampler2DShadow map; uniform sampler2D text; uniform vec4 lamps[8]; uniform vec3 dyes[8]; uniform vec2 ground;
float shadow(vec3 n) { vec3 s = shade.xyz / shade.w * .5 + .5; s.z -= .0016 + .003 * (1. - max(dot(n, SUN), 0.)); float v = 0.; for (int i = 0; i < 9; i++) v += texture(map, s + vec3(vec2(i % 3 - 1, i / 3 - 1) / 1400., 0)); return v / 9.; }
/* The two coordinates of a point along the face that it is on, in millimetres. */
vec2 onFace() { vec3 m = abs(normal); return m.x > max(m.y, m.z) ? own.zy : m.y > m.z ? own.xz : own.xy; }
/* How much of a plate with holes is there: 0 in a hole. Far away, the same grey all over. */
float plate() {
  if (led > -.5) return 1.;
  vec2 p = onFace(), s = vec2(1, 1.7320508) * -led;
  vec2 a = mod(p, s) - s * .5, b = mod(p - s * .5, s) - s * .5; float w = length(fwidth(p)) * .6, r = -led * .39, d = min(length(a), length(b));
  return mix(smoothstep(r - w, r + w, d), .45, smoothstep(.25, .8, w / -led));
}
void label() { float t = texture(text, tone.xy).a * .92 * (1. - dim) * there; color = vec4(vec3(ink) * t, t); }
/* What goes away does it grain by grain, so that nothing has to be drawn from the back to the front. */
void crumble() { if (there < 1. && fract(sin(dot(floor(own / 2.6), vec3(12.9898, 78.233, 37.719))) * 43758.5453) >= there) discard; }
`;
  // Each part in the colour of its figure, as on a plan.
  const FIGURES = `
float hash(vec3 p) { p = fract(p * .3183 + vec3(.71, .113, .419)) * 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float land(vec3 x) {
  vec3 i = floor(x), f = fract(x), u = f * f * (3. - 2. * f); vec2 o = vec2(0, 1);
  return mix(mix(mix(hash(i), hash(i + o.yxx), u.x), mix(hash(i + o.xyx), hash(i + o.yyx), u.x), u.y), mix(mix(hash(i + o.xxy), hash(i + o.yxy), u.x), mix(hash(i + o.xyy), hash(i + 1.), u.x), u.y), u.z);
}
// What the lamp number i leaves on a surface.
vec3 lampAt(int i, vec3 n, float soft) { vec3 d = lamps[i].xyz - at; float q = dot(d, d); return dyes[i] * (max(dot(n, normalize(d)), 0.) * .85 + .15) * 3400. / (q + soft); }
/* A part in the colour of its figure: lit from inside, the more the higher, and with the contour lines
   of a map, which are closer together where the figure is higher. The level is that height, and -1 is the
   case, which is only hinted at. */
vec3 painted(vec3 c, vec3 n, vec3 v) {
  float lum = dot(c, vec3(.35)), k = clamp(level, 0., 1.), edge = pow(1. - abs(dot(n, v)), 2.);
  float h = land(own / 58. + 3.) * mix(3., 11., k) - time * .25 * k, rise = fwidth(h), line = (1. - smoothstep(rise * .3, rise * 1.3, abs(fract(h - .5) - .5))) * smoothstep(.5, .2, rise);
  vec3 part = heat.rgb * (.05 + lum * (.75 + .35 * k) + k * k * .4 + edge * (.22 + k * 1.1)) + mix(heat.rgb, vec3(1), .25) * line * (.06 + .5 * k);
  vec3 shell = vec3(.42, .5, .55) * (.008 + lum * .13 + edge * .16);
  return mix(part, shell, clamp(-level, 0., 1.));
}
void main() {
  if (mode == LABEL) { label(); return; }
  if (mode == GLOW) { float r = length(tone.xy); color = vec4(dye * exp(-r * r * 4.5) * smoothstep(1., .6, r) * alpha, 0); return; }
  if (mode == FLOOR) {
    // The shadow of the PC, and its lights on the table.
    vec3 spill = vec3(0); for (int i = 0; i < lampCount; i++) spill += lampAt(i, vec3(0, 1, 0), 14000.);
    float fade = smoothstep(1., .35, length((at.xz - ground) / vec2(620., 480.))) * there;
    color = vec4((1. - exp(-spill * .55 * (1. - dim))) * fade * fade, (1. - shadow(vec3(0, 1, 0))) * .5 * fade); return;
  }
  if (mode != GLASS) crumble();
  vec3 v = normalize(eye - at), n = normalize(normal); if (dot(n, v) < 0.) n = -n;
  vec3 base = tone.rgb; float gloss = tone.a;
  vec3 l2 = normalize(vec3(-.7, .25, .5)), h = normalize(SUN + v);
  float metal = smoothstep(.5, .95, gloss), sharp = mix(12., 160., gloss), rim = pow(1. - max(dot(n, v), 0.), 4.);
  if (mode == GLASS) { float spark = pow(max(dot(n, h), 0.), 220.), a = alpha * .035 * (1. + rim * 14. + spark * 26.); color = vec4(vec3(.72, .75, .76) * min(a, 1.), min(a, 1.)); return; }
  float lit = shadow(n);
  vec3 sky = mix(vec3(.12, .12, .125), vec3(.54, .55, .57), n.y * .5 + .5), glint = mix(vec3(.05), base * 1.6 + .08, metal);
  vec3 c = base * (1. - metal * .55) * (sky + vec3(2.7, 2.6, 2.45) * max(dot(n, SUN), 0.) * lit + vec3(.64, .67, .72) * max(dot(n, l2), 0.));
  c += glint * (pow(max(dot(n, h), 0.), sharp) * lit * mix(.6, 3.2, gloss) + pow(max(dot(n, normalize(l2 + v)), 0.), sharp * .5) * .5) + rim * vec3(.12, .125, .13) * (.4 + gloss);
  if (led > .5) c = base * .5;
  c = mix(c, painted(c, n, v), heat.a);
  vec3 spill = vec3(0); for (int i = 0; i < lampCount; i++) spill += lampAt(i, n, 2400.);
  c += spill * (base + .06) * .8; // what the hot parts leave on the ones beside them
  c += pick.rgb * (pow(1. - max(dot(n, v), 0.), 1.6) * 1.1 + .1) * pick.a;
  c = 1. - exp(-c * 1.35 * (1. - dim));
  color = vec4(pow(c, vec3(1. / 2.2)), 1) * alpha * plate();
}`;
  // How a camera turns light into a picture: what is very bright loses its colour little by little.
  const DEVELOP = `
vec3 develop(vec3 x) { x *= .82; return pow(clamp(x * (2.51 * x + .03) / (x * (2.43 * x + .59) + .14), 0., 1.), vec3(1. / 2.2)); }
`;
  // As in a photo studio in the dark: the parts reflect its lamps, and the LEDs light the rest.
  const STUDIO = `
uniform sampler3D cells, beamsA, beamsB; uniform vec3 low, span; uniform float whole, day, bare; uniform bool raw;
vec3 hue(float h) { return pow(.5 + .5 * cos((h + vec3(0, 2. / 3., 1. / 3.)) * 6.28318), vec3(1.6)); }
vec3 lamp(float h) { return power * (lights == 2 ? hue(h - time * .07) : lights == 1 ? dye : vec3(0)); }
float full(vec3 p, float far) { vec3 q = (p - low) / span, e = abs(q - .5); return textureLod(cells, q, far).r * smoothstep(.6, .5, max(e.x, max(e.y, e.z))) * whole; }
/* How much of the room is seen from here that way, looking up what is in between. */
float open(vec3 way) { return exp(-1.25 * (full(at + way * 15., 0.) * .5 + full(at + way * 36., 1.) * .6 + full(at + way * 80., 2.) * .7 + full(at + way * 160., 3.) * .5)); }
float panel(vec2 p, vec2 size, float soft) { vec2 q = smoothstep(size + soft, size - soft, abs(p)); return q.x * q.y; }
/* What there is around the PC to be reflected: a big soft light over it, a tall one at each side and a
   dim one in front. The rougher the surface, the more they blur. */
vec3 studio(vec3 d, float rough) {
  vec3 p = at - vec3(ground.x, 0, ground.y); float soft = mix(20., 900., rough * rough);
  vec3 c = mix(vec3(.02, .021, .024), vec3(.09, .094, .104), d.y * .5 + .5) * (1. + bare * 3.6);
  if (d.y > .01) c += vec3(3.1, 3., 2.85) * panel(p.xz + d.xz * (1250. - p.y) / d.y - vec2(-60., 210.), vec2(520., 200.), soft);
  if (abs(d.x) > .01) { float side = sign(d.x); c += (side > 0. ? vec3(1.1, 1.15, 1.25) : vec3(.9, .85, .8)) * panel(p.zy + d.zy * (side * 1300. - p.x) / d.x - vec2(260., 420.), vec2(110., 520.), soft); }
  if (d.z > .01) c += vec3(.34, .35, .37) * panel(p.xy + d.xy * (1900. - p.z) / d.z - vec2(-500., 700.), vec2(900., 420.), soft + 120.);
  return c;
}
/* How much of a light a surface throws towards the eye. */
vec3 shine(vec3 n, vec3 v, vec3 l, float rough, vec3 f0) {
  vec3 h = normalize(l + v); float a = rough * rough, a2 = a * a, nh = max(dot(n, h), 0.), lh = max(dot(l, h), 0.), d = nh * nh * (a2 - 1.) + 1.;
  return f0 * a2 / (4. * d * d * max(lh * lh, .1) * (rough + .5));
}
float some(vec2 p) { p = fract(p * vec2(.1031, .1147)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.y); }
float waves(vec2 p) { vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f); return mix(mix(some(i), some(i + vec2(1, 0)), f.x), mix(some(i + vec2(0, 1)), some(i + 1.), f.x), f.y); }
/* What a surface is made of, seen from close by: brushed metal, a printed board with its copper under the
   varnish, the grain of a plastic, the blocks of a chip or what is printed on it. Its lines are thinner than a dot from afar, and
   there it is plain. */
void dressed(inout vec3 base, inout float gloss, inout vec3 n, vec3 v) {
  vec2 q = onFace(), w2 = fwidth(q); float w = max(w2.x, w2.y);
  if (led < .1) {
    float near = smoothstep(.7, .12, w), s = waves(vec2(q.x * .09, q.y * 5.)) * .6 + waves(vec2(q.x * .4 + 9., q.y * 14.)) * .4 - .5;
    gloss = clamp(gloss + s * .1 * near, 0., 1.); base *= 1. + s * .34 * near; n = normalize(n + vec3(0, 1, .4) * s * .02 * near);
  } else if (led < .18) {
    float near = smoothstep(.55, .1, w); vec2 id = floor(q / 9.), f = fract(q / 9.) - .5; float h = some(id + 3.);
    // Bundles of tracks: along one way, along the other or going across, and a contact here and there.
    float u = h < .32 ? f.x : h < .6 ? f.y : h < .8 ? (f.x + f.y) * .7071 : (f.x - f.y) * .7071, k = abs(fract(u * 8.) - .5);
    float track = smoothstep(.2 + w * .9, .1, k) * step(.14, some(id * 1.7 + floor(u * 8.)));
    vec2 c = floor(q / 2.25), o = (fract(q / 2.25) - .5) * 2.25; float r = length(o), there = step(.8, some(c + 7.)) * smoothstep(.62 + w, .5, r), hole = smoothstep(.2, .28 + w, r);
    base = mix(base, base * 1.75 + .006, track * near * .8); base = mix(base, mix(vec3(.02), vec3(.5, .42, .24), hole), there * near * .85);
    gloss = mix(gloss, .8, there * near * hole); n = normalize(n + vec3(dFdx(track), dFdy(track), 0) * .12 * near);
  } else if (led < .26) {
    float near = smoothstep(.5, .08, w), s = some(floor(q / .32)) - .5;
    gloss = clamp(gloss + s * .16 * near, 0., 1.); base *= 1. + s * .22 * near;
  } else if (led > .34) {
    // Letters of three dots by five, that say nothing.
    vec2 s = q / vec2(.72, 1.9), c = floor(s), f = fract(s) * vec2(1.25, 1.7), d = floor(f * vec2(3, 5));
    float said = step(.42, some(c * 3.7 + d + 5.)) * step(max(f.x, f.y), 1.) * step(.16, some(c + 21.));
    base *= mix(.32, said, smoothstep(.5, .12, w)) + .03;
  } else {
    // Each block of a chip scatters the light in its own way, like the back of a disc.
    float near = smoothstep(.6, .08, w); vec2 c = floor(q / vec2(1.7, 1.1)), f = fract(q / vec2(1.7, 1.1)); float s = some(c + 11.), edge = step(.06, f.x) * step(.08, f.y), fine = step(.4, fract(q.x * mix(3., 7., s)));
    vec3 film = .5 + .5 * cos(6.28318 * (dot(n, v) * 1.6 + s * .5 + vec3(0, .33, .67)));
    base = mix(base, base * (.55 + film * 1.3) * mix(.5, 1. + fine * .25, edge), near);
  }
}
void main() {
  if (mode == LABEL) { label(); return; }
  if (mode == HALO) { float r = length(tone.xy), g = (exp(-pow((r - .74) * 8., 2.)) + .3 * exp(-pow((r - .74) * 3.4, 2.))) * smoothstep(1., .86, r); color = vec4(lamp(hue0 + (tone.y / max(r, .01) * .5 + .5) * .35) * g * .42 * there, 0); return; }
  vec3 v = normalize(eye - at);
  if (mode == FLOOR) {
    vec3 spill = vec3(0); for (int i = 0; i < lampCount; i++) { vec3 d = lamps[i].xyz - at; float q = dot(d, d); spill += dyes[i] * d.y * inversesqrt(q) * 3600. / (q + 16000.); }
    // Alpha is how much of a dark room there is around: on paper only the shadow and the squares show.
    float fade = smoothstep(1., .3, length((at.xz - ground) / vec2(660., 600.))) * there, dark = 1. - open(vec3(0, 1, 0)) * mix(.45, 1., shadow(vec3(0, 1, 0)));
    // A square every ten centimetres, to see how big it is.
    vec2 g = at.xz / 100., w = fwidth(g), e = abs(fract(g - .5) - .5); vec2 mark = 1. - smoothstep(w * .6, w * 1.6, e);
    vec3 c = (vec3(.006, .0065, .007) + spill * .3) * (1. + max(mark.x, mark.y) * .9) * (1. - dim) * fade * fade * (1. - dark * .5) * alpha;
    color = vec4(raw ? c : develop(c), mix(dark * .55 + max(mark.x, mark.y) * .07, mix(.5, .8, dark), alpha) * fade); return; // in the dark it also covers some of the relief behind
  }
  if (mode != GLASS) crumble();
  vec3 n = normalize(normal); if (dot(n, v) < 0.) n = -n;
  float facing = max(dot(n, v), .001), graze = pow(1. - facing, 5.);
  vec3 r = reflect(-v, n);
  if (mode == GLASS) {
    // Almost all of it goes through: what shows is the room on it, more the lower one looks.
    vec3 c = studio(r, .06) * (.035 + .9 * graze) + pick.rgb * pick.a * .1;
    color = vec4((raw ? c : develop(c)) * alpha * (1. - dim), (.09 + .4 * graze) * alpha); return;
  }
  vec3 base = tone.rgb / (1. + tone.rgb * 2.6); // white paint next to black parts, both within what a picture can hold
  float gloss = tone.a;
  if (led > .05 && led < .45) dressed(base, gloss, n, v);
  float metal = smoothstep(.55, .9, gloss), rough = mix(.78, .22, gloss);
  vec3 body = base * (1. - metal), f0 = mix(vec3(.04), min(base * 1.6 + .05, 1.), metal);
  float free = open(n), lit = shadow(n) * max(dot(n, SUN), 0.);
  vec3 sun = vec3(1.9, 1.84, 1.74) * lit * day, c = body * (sun + (mix(vec3(.12, .122, .13), vec3(.55, .56, .58), n.y * .5 + .5) + vec3(1.9, 1.93, 2.) * max(dot(n, normalize(v + vec3(-.25, .35, 0))), 0.)) * free * day);
  c += shine(n, v, SUN, max(rough, .3), f0) * sun;
  c += (f0 + (max(vec3(1. - rough), f0) - f0) * graze) * studio(r, rough) * open(r);
  if (lights > 0) {
    vec3 q = (at + n * 9. - low) / span; vec4 a = texture(beamsA, q), b = texture(beamsB, q);
    for (int i = 0; i < lampCount; i++) {
      vec3 d = lamps[i].xyz - at; float far = dot(d, d); d *= inversesqrt(far + 3250.); // it is a ring as wide as a fan and not a point: from close by, its light comes from the sides
      vec3 e = dyes[i] * mix(1., i < 4 ? a[i] : b[i - 4], whole) * 9000. / (far + 3250.);
      c += (body + .008) * (e * (max(dot(n, d), 0.) * .85 + .15) + dyes[i] * .11 / (1. + far / 60000.)) + e * shine(n, v, normalize(d), sqrt(min(max(rough * rough, .12) + 20. * inversesqrt(far + 3250.), 1.)), f0) * max(dot(n, d), 0.); // and from close by its reflection is wide
    }
  }
  if (led > .5) { vec3 e = lamp(led - 1. + hue0); c = mix(base * (.25 + .5 * free), (e + dot(e, vec3(.2, .7, .1)) * .09 + .01) * gloss * 11., lights > 0 ? power : 0.); }
  if (heat.a > 0.) c = mix(c, heat.rgb * (.25 + dot(c, vec3(.6))), heat.a);
  c += pick.rgb * (pow(1. - facing, 2.) * .7 + .05) * pick.a;
  c = min(c, led > .5 ? 12. : 1.1) * (1. - dim); // only the lights glow, and a spark on an edge thinner than a dot would blink
  color = vec4(raw ? c : develop(c), 1) * alpha * plate();
}`;
  const CORNERS =
    "#version 300 es\nout vec2 uv; void main() { uv = vec2(gl_VertexID << 1 & 2, gl_VertexID & 2); gl_Position = vec4(uv * 2. - 1., 0, 1); }";
  // The glow of what is very bright: the picture gets smaller and softer a few times, and comes back.
  const SOFTEN = `#version 300 es
precision highp float; in vec2 uv; uniform sampler2D from; uniform vec2 dot1; uniform float back; uniform bool first; out vec4 color;
vec3 pixel(float x, float y) { return texture(from, uv + vec2(x, y) * dot1).rgb; }
void main() {
  vec3 c;
  if (back > 0.) c = (pixel(0., 0.) * 4. + (pixel(-1., 0.) + pixel(1., 0.) + pixel(0., -1.) + pixel(0., 1.)) * 2. + pixel(-1., -1.) + pixel(1., -1.) + pixel(-1., 1.) + pixel(1., 1.)) / 16.;
  else c = (pixel(-1., -1.) + pixel(1., -1.) + pixel(-1., 1.) + pixel(1., 1.)) * .125 + pixel(0., 0.) * .125 + (pixel(-2., 0.) + pixel(2., 0.) + pixel(0., -2.) + pixel(0., 2.)) * .0625 + (pixel(-2., -2.) + pixel(2., -2.) + pixel(-2., 2.) + pixel(2., 2.)) * .03125;
  if (first) { float top = max(c.r, max(c.g, c.b)); c *= smoothstep(.8, 1.6, top); }
  color = vec4(c, back);
}`;
  // How shut in each point is by what it has around, by how far each point of the picture is: the corners get darker.
  const NOOKS = `#version 300 es
precision highp float; in vec2 uv; uniform highp sampler2D deep; uniform vec4 lens; uniform vec2 ends, dot1; uniform float reach; out vec4 color;
float away(vec2 p) { float d = textureLod(deep, p, 0.).r * 2. - 1.; return 2. * ends.x * ends.y / (ends.y + ends.x - d * (ends.y - ends.x)); }
vec3 spot(vec2 p) { float z = away(p); return vec3((p * 2. - 1. + lens.zw) * z / lens.xy, -z); }
void main() {
  color = vec4(1); if (textureLod(deep, uv, 0.).r >= 1.) return;
  vec3 c = spot(uv), r = spot(uv + vec2(dot1.x, 0)) - c, l = c - spot(uv - vec2(dot1.x, 0)), t = spot(uv + vec2(0, dot1.y)) - c, b = c - spot(uv - vec2(0, dot1.y));
  vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(t.z) < abs(b.z) ? t : b));
  float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) * 6.28318, much = 0.; vec2 size = lens.xy * reach / -c.z * .5;
  for (int i = 0; i < 14; i++) {
    float k = (float(i) + .5) / 14., a = turn + k * 18.85; vec3 v = spot(uv + vec2(cos(a), sin(a)) * k * size) - c; float q = dot(v, v);
    much += max(dot(v, n) + c.z * .0012, 0.) / (q + reach * reach * .012) * smoothstep(1.6, .6, q / (reach * reach));
  }
  color = vec4(pow(max(1. - much * reach / 14. * .62, 0.), 1.4));
}`;
  const FINISH = `#version 300 es
precision highp float; in vec2 uv; uniform sampler2D from, glow, nooks; uniform bool raw, deep; uniform float table; uniform vec2 dot1; out vec4 color;${DEVELOP}
void main() {
  vec4 c = texture(from, uv); color = c; if (!raw) return;
  float shut = deep ? 0. : 4.; if (deep) for (int i = 0; i < 4; i++) shut += texture(nooks, uv + (vec2(i & 1, i >> 1) * 2. - 1.) * dot1).r;
  c.rgb *= mix(shut * .25, 1., smoothstep(.9, 1.8, max(c.r, max(c.g, c.b)))); // the lights have no shade
  // A grain that the eye does not see hides the steps between two almost equal dark tones.
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5;
  color = vec4(develop(c.rgb + texture(glow, uv).rgb * .46 * mix(table, 1., c.a)) + grain / 255. * step(.001, c.a), c.a);
}`;
  // The air: ribbons that always face the camera. Each one is a faint haze with a thin bright thread
  // that goes along it, and specks of dust on it. What each fan has blown so far is in `gone`, so
  // another speed never makes them jump.
  const AIR_VERTEX = `#version 300 es
layout(location=0) in vec3 p; layout(location=1) in vec3 way; layout(location=2) in vec4 k; layout(location=3) in vec2 near;
uniform mat4 view; uniform float gone[17], aspect; uniform vec2 heats; out float along, side, warm, ends, own;
void main() {
  vec4 a = view * vec4(p, 1), b = view * vec4(p + way, 1);
  vec2 t = (b.xy / b.w - a.xy / a.w) * vec2(aspect, 1); t /= max(length(t), 1e-6);
  along = k.x / 190. - gone[int(k.z)] + k.w; side = k.y; warm = clamp(dot(near, heats), 0., 1.); ends = smoothstep(0., 90., k.x); own = k.w;
  gl_Position = vec4(a.xy + vec2(-t.y / aspect, t.x) * k.y * 9. * 3.4, a.zw);
}`;
  const AIR_FRAGMENT = `#version 300 es
precision highp float; in float along, side, warm, ends, own; uniform vec3 tones[3]; uniform float alpha; uniform bool raw; out vec4 color;
// A thread with a soft tail: f is how much of its length has gone by.
float thread(float f, float thin) { return smoothstep(0., .9, f) * smoothstep(1., .955, f) * exp(-side * side * thin * mix(3., 1., f)); }
void main() {
  float slow = along * .62 + own * 7.3, dust = fract(along * 1.4 + own * 3.1);
  vec2 speck = vec2((dust - .5) * 136., (side - sin(own * 40.) * .5) * 9.);
  float a = thread(fract(along), 160.) * .85 + thread(fract(slow), 60.) * .3 + exp(-dot(speck, speck) / 3.) * .9 + .07 * exp(-side * side * 4.) * (1. - side * side);
  vec3 c = mix(mix(tones[0], tones[1], smoothstep(0., .5, warm)), tones[2], smoothstep(.5, 1., warm));
  a *= alpha * ends;
  color = vec4((raw ? c * .8 + .015 : pow(c * 1.5 + .03, vec3(1. / 2.2))) * a, a * .6); // it adds some of its light to what is behind
}`;
  const SHADOWS = "#version 300 es\nprecision highp float; void main() {}";
  const SHADOW = 2048,
    FOCUS = 3.4,
    NEAR = 200,
    FAR = 7000;

  /** Null if this browser cannot do it, or would do it with the processor. */
  function start(canvas) {
    const gl = canvas.getContext("webgl2", {
      antialias: false,
      depth: false,
      alpha: true,
      powerPreference: "low-power",
      failIfMajorPerformanceCaveat: true,
    }); // it smooths its edges by itself
    if (!gl) return null;
    let figures,
      studio,
      flat,
      airy,
      soften,
      nook,
      finish,
      air = null,
      meshes,
      shadows,
      live,
      stage = null,
      shines,
      scene = null,
      moved = true,
      shadowed = "",
      view = STILL,
      eye = [0, 0, 0],
      aim = eye;

    function program(vs, fs) {
      const p = gl.createProgram();
      for (const [type, source] of [
        [gl.VERTEX_SHADER, vs],
        [gl.FRAGMENT_SHADER, fs],
      ]) {
        const s = gl.createShader(type);
        gl.shaderSource(s, source);
        gl.compileShader(s);
        gl.attachShader(p, s);
      }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || "WebGL");
      const known = new Map(),
        at = (name) => {
          if (!known.has(name)) known.set(name, gl.getUniformLocation(p, name));
          return known.get(name);
        };
      return { use: () => gl.useProgram(p), at };
    }
    function upload(solid) {
      const vao = gl.createVertexArray(),
        buffer = gl.createBuffer();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(solid.v), gl.STATIC_DRAW);
      [
        [3, 0],
        [3, 12],
        [4, 24],
        [1, 40],
      ].forEach(([n, from], i) => {
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, n, gl.FLOAT, false, 44, from);
      });
      return { vao, buffer, count: solid.v.length / 11 };
    }
    function prepare() {
      figures = program(VERTEX, SHARED + FIGURES);
      studio = program(VERTEX, SHARED + DEVELOP + STUDIO);
      flat = program(VERTEX, SHADOWS);
      airy = program(AIR_VERTEX, AIR_FRAGMENT);
      soften = program(CORNERS, SOFTEN);
      nook = program(CORNERS, NOOKS);
      finish = program(CORNERS, FINISH);
      shines = !!(gl.getExtension("EXT_color_buffer_float") ?? gl.getExtension("EXT_color_buffer_half_float")); // to keep how bright a light is, beyond white
      air = stage = null;
      meshes = {
        frame: upload(fanFrame()),
        ring: upload(fanRing()),
        blades: upload(fanBlades(7, 0.86)),
        rotor: upload(fanBlades(11, 0.5, true)),
        stator: upload(fanStator()),
        halo: upload(halo()),
        glow: upload(
          sheet(
            [
              [-1, -1, 0],
              [1, -1, 0],
              [1, 1, 0],
              [-1, 1, 0],
            ],
            [
              [-1, -1],
              [1, -1],
              [1, 1],
              [-1, 1],
            ],
          ),
        ),
        floor: null,
      };
      live = [];
      const map = gl.createTexture(),
        target = gl.createFramebuffer();
      gl.bindTexture(gl.TEXTURE_2D, map);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW, SHADOW);
      for (const [k, v] of [
        [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
        [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE],
      ])
        gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, map, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      shadows = { map, target };
    }
    try {
      prepare();
    } catch (error) {
      console.error(error);
      return null;
    }

    /** Where it is drawn before it goes to the page. `bright`: with room for what is brighter than white, which then glows. */
    function stageOf(W, H, bright) {
      const key = [W, H, bright].join(),
        format = bright ? gl.RGBA16F : gl.RGBA8;
      if (stage?.key === key) return stage;
      for (const { target, texture, deep, buffers = [] } of stage?.all ?? []) {
        gl.deleteFramebuffer(target);
        gl.deleteTexture(texture ?? null);
        gl.deleteTexture(deep ?? null);
        buffers.forEach((b) => gl.deleteRenderbuffer(b));
      }
      const all = [],
        own = (one) => {
          all.push(one);
          return one;
        };
      const picture = (w, h) => {
        const texture = gl.createTexture(),
          target = gl.createFramebuffer();
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
        for (const [k, v] of [
          [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
          [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
          [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
          [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
        ])
          gl.texParameteri(gl.TEXTURE_2D, k, v);
        gl.bindFramebuffer(gl.FRAMEBUFFER, target);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
        return own({ w, h, texture, target });
      };
      const whole = picture(W, H),
        small = bright ? times(5, (k) => picture(Math.max(W >> (k + 1), 1), Math.max(H >> (k + 1), 1))) : [],
        shut = bright ? picture(W >> 1, H >> 1) : null;
      if (bright) {
        // How far each point is goes beside the picture, to know which corners are shut in.
        whole.deep = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, whole.deep);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, W, H);
        for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
        for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
        gl.bindFramebuffer(gl.FRAMEBUFFER, whole.target);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, whole.deep, 0);
      }
      const samples = Math.min(
          gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES)?.[0] ?? 0,
          W * H > 4e6 ? 2 : 4,
        ),
        target = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      const buffers = [
        [gl.COLOR_ATTACHMENT0, format],
        [gl.DEPTH_ATTACHMENT, gl.DEPTH_COMPONENT24],
      ].map(([where, kind]) => {
        const buffer = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
        gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, kind, W, H);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, where, gl.RENDERBUFFER, buffer);
        return buffer;
      });
      const many = own({ target, buffers }),
        ready = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      stage = { key, whole, small, shut, many, all };
      if (ready || !bright) return stage;
      shines = false; // this card said that it could, and it cannot
      return stageOf(W, H, false);
    }
    /** The picture that was drawn, with the shade of its corners and the glow of its lights, on the page. `lens`, `ends` and `reach`: what the camera saw, where that began and ended, and how far to look around for what shuts a point in, or 0 not to. */
    function show({ whole, small, shut, many }, W, H, { table, lens, ends, reach }) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, many.target);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, whole.target);
      gl.blitFramebuffer(
        0,
        0,
        W,
        H,
        0,
        0,
        W,
        H,
        gl.COLOR_BUFFER_BIT | (whole.deep ? gl.DEPTH_BUFFER_BIT : 0),
        gl.NEAREST,
      );
      gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]); // a phone would keep it for nothing
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.bindVertexArray(null);
      gl.activeTexture(gl.TEXTURE1);
      const pass = (from, to) => {
        gl.bindTexture(gl.TEXTURE_2D, from.texture);
        gl.bindFramebuffer(gl.FRAMEBUFFER, to?.target ?? null);
        gl.viewport(0, 0, to?.w ?? W, to?.h ?? H);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      };
      if (small.length) {
        soften.use();
        gl.uniform1i(soften.at("from"), 1);
        const step = (from, to, back) => {
          gl.uniform2f(soften.at("dot1"), 1 / from.w, 1 / from.h);
          gl.uniform1f(soften.at("back"), back);
          gl.uniform1i(soften.at("first"), from === whole);
          pass(from, to);
        };
        [whole, ...small].reduce((from, to) => (step(from, to, 0), to));
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        small.toReversed().reduce((from, to) => (step(from, to, 0.8), to));
        gl.disable(gl.BLEND);
        if (reach) {
          nook.use();
          gl.uniform1i(nook.at("deep"), 1);
          gl.uniform4f(nook.at("lens"), lens[0], lens[5], lens[8], lens[9]);
          gl.uniform2f(nook.at("ends"), ...ends);
          gl.uniform2f(nook.at("dot1"), 1 / W, 1 / H);
          gl.uniform1f(nook.at("reach"), reach);
          pass({ texture: whole.deep }, shut);
          gl.activeTexture(gl.TEXTURE6);
          gl.bindTexture(gl.TEXTURE_2D, shut.texture);
        }
        gl.activeTexture(gl.TEXTURE5);
        gl.bindTexture(gl.TEXTURE_2D, small[0].texture);
        gl.activeTexture(gl.TEXTURE1);
      }
      finish.use();
      gl.uniform1i(finish.at("from"), 1);
      gl.uniform1i(finish.at("glow"), 5);
      gl.uniform1i(finish.at("nooks"), 6);
      gl.uniform1i(finish.at("deep"), reach > 0);
      gl.uniform2f(finish.at("dot1"), 2 / W, 2 / H);
      gl.uniform1i(finish.at("raw"), small.length > 0);
      gl.uniform1f(finish.at("table"), table);
      pass(whole, null);
    }
    /** What `cellsOf` worked out, where the shader looks it up. */
    function shade() {
      const {
        low,
        size: [w, h, d],
        full,
        seen,
      } = cellsOf(scene, scene.beams);
      scene.cells = {
        low,
        span: [w, h, d].map((v) => v * CELL),
        textures: [[full, gl.R8, gl.RED], ...seen.map((one) => [one, gl.RGBA8, gl.RGBA])].map(
          ([data, format, kind]) => {
            const texture = gl.createTexture();
            gl.activeTexture(gl.TEXTURE2);
            gl.bindTexture(gl.TEXTURE_3D, texture);
            gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
            gl.texImage3D(
              gl.TEXTURE_3D,
              0,
              format,
              ...(format === gl.R8 ? [w, h, d] : [w / 2, h / 2, d / 2]),
              0,
              kind,
              gl.UNSIGNED_BYTE,
              data,
            );
            gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
            if (format === gl.R8) gl.generateMipmap(gl.TEXTURE_3D);
            for (const [k, v] of [
              [gl.TEXTURE_MIN_FILTER, format === gl.R8 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR],
              [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
              [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
              [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE],
            ])
              gl.texParameteri(gl.TEXTURE_3D, k, v);
            return texture;
          },
        ),
      };
    }

    /** The lines of the air as triangles, two for each step. They are only worked out when somebody wants to see them. */
    function prepareAir() {
      const v = [];
      airflow(scene).forEach(({ i, points }, n) => {
        const corner = (k, side) => {
          const [x, y, z, ...near] = points[k],
            a = points[Math.max(k - 1, 0)],
            b = points[Math.min(k + 1, points.length - 1)];
          v.push(
            x,
            y,
            z,
            ...unit(sub(b.slice(0, 3), a.slice(0, 3))),
            k * PACE,
            side,
            i < 0 ? 16 : i % 16,
            (n * 0.37) % 1,
            ...near,
          );
        };
        for (let k = 1; k < points.length; k++)
          for (const [at, side] of [
            [k - 1, -1],
            [k - 1, 1],
            [k, 1],
            [k - 1, -1],
            [k, 1],
            [k, -1],
          ])
            corner(at, side);
      });
      const vao = gl.createVertexArray(),
        buffer = gl.createBuffer();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
      [
        [3, 0],
        [3, 12],
        [4, 24],
        [2, 40],
      ].forEach(([size, from], k) => {
        gl.enableVertexAttribArray(k);
        gl.vertexAttribPointer(k, size, gl.FLOAT, false, 48, from);
      });
      return { vao, buffer, count: v.length / 12 };
    }
    /** Writes another text on a piece that has one, like the screen of a monitor. */
    function write(p, words) {
      if (!p.drawn || p.label.text === words) return;
      p.label.text = words;
      gl.deleteTexture(p.drawn.texture);
      p.drawn.texture = written(p.label);
    }
    /** A text as a texture, as big as its place on the part allows. */
    function written({ text: words, w, h, middle = false }) {
      const paper = document.createElement("canvas"),
        pen = paper.getContext("2d");
      [paper.width, paper.height] = [Math.round(w * 4), Math.round(h * 4)];
      const font = (px) => {
        pen.font = `600 ${px}px Bahnschrift, "DIN Alternate", system-ui, sans-serif`;
      };
      font(paper.height * 0.8);
      font(Math.min(paper.height * 0.8, (paper.height * 0.8 * paper.width) / pen.measureText(words).width));
      pen.textBaseline = "middle";
      pen.textAlign = middle ? "center" : "left";
      pen.fillText(words, middle ? paper.width / 2 : 0, paper.height * 0.54);
      const texture = gl.createTexture();
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, paper);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      for (const wrap of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
        gl.texParameteri(gl.TEXTURE_2D, wrap, gl.CLAMP_TO_EDGE);
      return texture;
    }
    const own = (solid) => {
      const m = upload(solid);
      live.push(m);
      return m;
    };
    /** Takes what `layout` decided and leaves the drawing ready. */
    function build(next) {
      for (const m of live.splice(0)) {
        gl.deleteVertexArray(m.vao);
        gl.deleteBuffer(m.buffer);
        if (m.texture) gl.deleteTexture(m.texture);
      }
      if (air) {
        gl.deleteVertexArray(air.vao);
        gl.deleteBuffer(air.buffer);
        air = null;
      }
      if (scene?.cells) {
        scene.cells.textures.forEach((texture) => gl.deleteTexture(texture));
        scene.cells = null;
      }
      scene = next;
      scene.beams = beamsOf(scene.lamps);
      for (const p of scene.pieces) {
        p.heat ??= [0, 0, 0, 0, 0];
        if (p.solid) {
          p.drawn = own(p.solid);
          p.solid.v = null;
        } // the graphics card has them now
        else if (p.label) {
          const {
            at: [x, y, z],
            w,
            h,
          } = p.label;
          p.drawn = own(
            sheet(
              [
                [x, y, z],
                [x + w, y, z],
                [x + w, y + h, z],
                [x, y + h, z],
              ],
              [
                [0, 1],
                [1, 1],
                [1, 0],
                [0, 0],
              ],
            ),
          );
          p.drawn.texture = written(p.label);
        } else p.drawn = p.make ? null : meshes[p.mesh]; // the first ones are built when somebody opens their part
      }
      const [[x, , z], [X, , Z]] = scene.box,
        y = scene.floor;
      meshes.floor = own(
        sheet(
          [
            [x - 500, y, z - 400],
            [X + 500, y, z - 400],
            [X + 500, y, Z + 400],
            [x - 500, y, Z + 400],
          ],
          [
            [0, 0],
            [0, 0],
            [0, 0],
            [0, 0],
          ],
        ),
      );
      moved = true;
    }
    /** How much of its way a piece has gone when its part is opened so much: they go one after the other. `when`: from which moment to which one, from 0 to 1. */
    const goneOf = ({ when: [from, to] = [0, 1] }, opened) =>
      eased(Math.min(Math.max((opened - from) / (to - from), 0), 1));
    /** How far a piece is from its place, with the PC taken apart and its own part opened so much. */
    const movedBy = (p, apart, opened = 0) =>
      p.away.map((v, i) => v * eased(apart) + (p.opens?.[i] ?? 0) * goneOf(p, opened));
    /** Where a piece is now: its own turn, and how far it went from its place. */
    function place(p, apart, turned = true, opened = 0) {
      let m = turned && p.turn ? mul(p.base, spun(p.turn)) : p.base;
      if (apart || (opened && p.opens)) {
        const far = movedBy(p, apart, opened);
        m = m.slice();
        for (const i of [0, 1, 2]) m[12 + i] += far[i];
      }
      return m;
    }
    /** The nearest the camera can be with everything inside its part of the window, and how far it has to look aside for the PC to be in its middle: `[distance, x, y]`. */
    function fit({ right, up, out }, wide, high, apart) {
      const boxes = apart
        ? scene.pieces.flatMap((p) => extent(p).map((b) => b.map((v, i) => v + p.away[i % 3])))
        : [[...scene.box[0], ...scene.box[1]]];
      const corners = boxes.flatMap((b) =>
        times(8, (i) => {
          const q = sub([b[i & 1 ? 3 : 0], b[i & 2 ? 4 : 1], b[i & 4 ? 5 : 2]], scene.middle);
          return [dot(q, right), dot(q, up), dot(q, out)];
        }),
      );
      let far = 3000,
        x = 0,
        y = 0;
      for (let round = 0; round < 4; round++) {
        // nearer things look bigger, so it takes a few tries
        const [l, r, b, t] = [0, 1].flatMap((k) => {
          const seen = corners.map((q) => (q[k] * FOCUS) / (far - q[2]));
          return [Math.min(...seen), Math.max(...seen)];
        });
        far *= Math.max((r - l) / 2 / wide, (t - b) / 2 / high);
        [x, y] = [(l + r) / 2, (b + t) / 2];
      }
      return [far, x, y];
    }
    /** Where the light of each painted part is, from the highest figure: `{ at, reach, level, colour }`. */
    function glows(open) {
      const own = scene.pieces.filter(
        (p) =>
          p.key &&
          !p.inner &&
          p.heat[3] > 0 &&
          p.heat[4] > 0.05 &&
          !p.fades &&
          !p.die &&
          p.core == null &&
          extent(p).length,
      );
      return own
        .map((p) => {
          const [b] = extent(p),
            size = [0, 1, 2].map((k) => b[k + 3] - b[k]);
          return {
            at: size.map((v, k) => b[k] + v / 2 + p.away[k] * open),
            reach: Math.hypot(...size) / 2,
            level: p.heat[4] * Math.min(p.heat[3], 1),
            colour: p.heat.slice(0, 3),
          };
        })
        .sort((a, b) => b.level * b.reach - a.level * a.reach)
        .slice(0, 8);
    }
    /** What lets the rest show through. */
    const clear = (p) => p.glass || (p.cover && eye[2] < 0);
    const extent = (p) =>
      (p.extent ??= (() => {
        const all = p.bounds ?? p.solid?.boxes ?? [];
        return all.length ? [[0, 1, 2, 3, 4, 5].map((i) => Math[i < 3 ? "min" : "max"](...all.map((b) => b[i])))] : [];
      })());
    /** The box that some pieces take up, where they are now: of the ones that matter most, if there are some. An opened part shows also what it has inside. */
    function boxOf(mine, apart = 0, opened = 0) {
      const pieces = scene.pieces.filter((p) => !p.fades && !p.far && mine(p)),
        main = pieces.filter((p) => p.pin && !p.inner),
        boxes = (list, much) => {
          const all = list.flatMap((p) => {
            const far = movedBy(p, apart, much);
            return (p.room ?? (p.inner && p.solid ? p.solid.boxes : extent(p))).map((b) =>
              b.map((v, i) => v + far[i % 3]),
            );
          });
          return all.length
            ? [0, 1, 2, 3, 4, 5].map((i) => Math[i < 3 ? "min" : "max"](...all.map((b) => b[i])))
            : null;
        };
      const shut = boxes(main.length ? main : pieces.filter((p) => !p.inner), 0),
        wide = opened
          ? boxes(
              pieces.filter((p) => !p.lid && (p.inner || p.opens || !main.length || p.pin)),
              1,
            )
          : null;
      return shut && wide ? shut.map((v, i) => v + (wide[i] - v) * eased(opened)) : shut;
    }
    const seenFrom = (yaw, pitch) => {
      const [sy, cy, sp, cp] = [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch)];
      return { right: [cy, 0, -sy], up: [-sy * sp, cp, -cy * sp], out: [sy * cp, sp, cy * cp] };
    };

    /**
     * `look`: `{ yaw, pitch, zoom, apart, area: [left, top, right, bottom], lights, dye, time, hot, tint, open, air, focus }`, with the area in fractions of the canvas.
     * `lights`: 0 none, 1 the colour `dye`, 2 all of them, 3 each part shines with the colour of its figure, `heat`: `[r, g, b, how much, height]`.
     * `power`: how much a piece is on, from 0 to 1, without which all of them are.
     * `air`: `{ alpha, gone, heats, tones }`. `focus`: `{ box, near, keep, lone, seen }`: what the camera is going to, as `boxOf` tells it, how much of the way it has gone, how much each piece keeps its light, how much the others have gone away, and its best side, `[yaw, pitch]`, from which it fills its room.
     * `opened`: how much of the way the pieces of the part in sight have gone when it is opened.
     * `table`: how much of the lights shows around the PC, 0 where it is on something as light as paper.
     * Without `quality`, 1, it draws with all the detail of the screen. Without `glow` the lights are flat, which is less work.
     */
    function draw(look, quality = 1, glow = true) {
      if (!scene || gl.isContextLost()) return;
      const { clientWidth, clientHeight } = canvas,
        alone = look.focus?.lone === 1 && quality === 1,
        dpr = Math.min(devicePixelRatio, 1.5) * (alone ? 1.35 : quality), // a part alone is less to draw, and there its texture shows
        W = Math.round(clientWidth * dpr),
        H = Math.round(clientHeight * dpr);
      if (!W || !H) return;
      if (canvas.width !== W || canvas.height !== H) {
        canvas.width = W;
        canvas.height = H;
      }
      const { apart, opened = 0 } = look,
        [l, t, r, b] = look.area,
        aspect = W / H,
        open = eased(apart);
      const { box: all = null, near: approach = 0, keep = () => 1, lone = 0, seen = null } = look.focus ?? {},
        dimOf = (p) => approach * 0.72 * (1 - keep(p));
      /** How much of a piece is there: the ones around a part that is alone go away, and what is inside only shows when it is opened. */
      const thereOf = (p) => {
        const mine = 1 - lone * (1 - keep(p));
        return p.inner
          ? keep(p) && lone
            ? Math.min(opened * 5, 1)
            : 0
          : p.lid && keep(p) && lone
            ? mine * Math.max(1 - opened * 1.6, 0)
            : mine;
      };
      const here = scene.pieces.filter((p) => thereOf(p) > 0);
      for (const p of here)
        if (!p.drawn) {
          p.drawn = own(p.make());
          moved = true;
        }
      // The room comes from the first point of view, so that turning it does not change its size.
      const at = seenFrom(...scene.home),
        wide = aspect * (r - l),
        high = b - t;
      const key = [wide, high].join();
      if (scene.fitted !== key) {
        scene.fitted = key;
        scene.fits = [fit(at, wide, high, false), fit(at, wide, high, true)];
      }
      let [near, aside, above] = [0, 1, 2].map((i) => scene.fits[0][i] + (scene.fits[1][i] - scene.fits[0][i]) * open),
        middle = scene.middle;
      const { right, up, out } = seenFrom(look.yaw, look.pitch);
      let front = NEAR; // where the picture begins: up close, nearer
      if (all && approach > 0) {
        // a good part of its room for the chosen one, in the middle
        const size = [0, 1, 2].map((k) => all[k + 3] - all[k]),
          reach = Math.hypot(...size) / 2,
          k = eased(approach);
        // As big as it goes seen from its best side, and it stays like that when it turns.
        const best = seen && seenFrom(...seen),
          fits = best
            ? Math.max(
                ...times(8, (i) => {
                  const q = size.map((v, axis) => (i & (1 << axis) ? v : -v) / 2),
                    out = dot(q, best.out);
                  return (
                    Math.max(
                      (Math.abs(dot(q, best.right)) * FOCUS) / wide,
                      (Math.abs(dot(q, best.up)) * FOCUS) / high,
                    ) /
                      0.94 +
                    out
                  );
                }),
              )
            : (reach * FOCUS) / (0.7 * Math.min(wide, high));
        const close = Math.min(Math.max(fits, lone ? reach * 1.7 : 560), near);
        near *= (close / near) ** k;
        front = Math.min(NEAR, Math.max(near / look.zoom - reach * 2, 30));
        [aside, above] = [aside * (1 - k), above * (1 - k)];
        middle = add(
          middle,
          sub(
            [0, 1, 2].map((i) => (all[i] + all[i + 3]) / 2),
            middle,
          ),
          k,
        );
      }
      const far = (near * 1.03) / look.zoom;
      eye = add(middle, out, far);
      aim = middle;
      const lens = new Float32Array([
        FOCUS / aspect,
        0,
        0,
        0,
        0,
        FOCUS,
        0,
        0,
        1 - l - r + aside / aspect,
        t + b - 1 + above,
        (FAR + front) / (front - FAR),
        -1,
        0,
        0,
        (2 * FAR * front) / (front - FAR),
        0,
      ]);
      const towards = (x, y, z, from) =>
        new Float32Array([
          x[0],
          y[0],
          z[0],
          0,
          x[1],
          y[1],
          z[1],
          0,
          x[2],
          y[2],
          z[2],
          0,
          -dot(x, from),
          -dot(y, from),
          -dot(z, from),
          1,
        ]);
      view = mul(lens, towards(right, up, out, eye));
      const sz = unit([0.45, 0.8, 0.75]),
        sx = unit(cross([0, 1, 0], sz)),
        sy = cross(sz, sx),
        S = 620,
        deep = 2300;
      const sun = mul(
        new Float32Array([1 / S, 0, 0, 0, 0, 1 / S, 0, 0, 0, 0, -2 / deep, 0, 0, 0, -(deep + 200) / deep, 1]),
        towards(sx, sy, sz, add(scene.middle, sz, 1200)),
      );

      gl.enable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, shadows.map);
      const send = (use, mesh, m) => {
        gl.uniformMatrix4fv(use.at("model"), false, m);
        gl.bindVertexArray(mesh.vao);
        gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
      };
      const faded = (p) => p.fades && apart > 0.05,
        solid = (p) => !clear(p) && !p.sheer && !p.label && p.mesh !== "halo" && !faded(p);
      const still = [apart, opened, lone, lone && all].join();
      if (moved || shadowed !== still) {
        // the shadows only change when something moves
        [moved, shadowed] = [false, still];
        flat.use();
        gl.bindFramebuffer(gl.FRAMEBUFFER, shadows.target);
        gl.viewport(0, 0, SHADOW, SHADOW);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        gl.uniformMatrix4fv(flat.at("view"), false, sun);
        for (const p of here)
          if ((solid(p) || p.cover) && thereOf(p) > 0.5) send(flat, p.drawn, place(p, apart, false, opened));
      }
      const real = look.lights !== 3,
        main = real ? studio : figures,
        bright = stageOf(W, H, real && glow && shines).small.length > 0;
      if (real && !scene.cells) shade();
      gl.bindFramebuffer(gl.FRAMEBUFFER, stage.many.target);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, shadows.map);
      main.use();
      gl.viewport(0, 0, W, H);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const u = main.at,
        mode = (n, alpha = 1) => {
          gl.uniform1i(u("mode"), n);
          gl.uniform1f(u("alpha"), alpha);
        },
        plain = () => {
          gl.uniform4f(u("heat"), 0, 0, 0, 0);
          gl.uniform4f(u("pick"), 0, 0, 0, 0);
          gl.uniform1f(u("level"), 0);
        };
      gl.uniformMatrix4fv(u("view"), false, view);
      gl.uniformMatrix4fv(u("sun"), false, sun);
      gl.uniform3fv(u("eye"), eye);
      gl.uniform1f(u("time"), look.time);
      gl.uniform1i(u("lights"), look.lights);
      gl.uniform3fv(u("dye"), linear(look.dye));
      gl.uniform1i(u("map"), 0);
      gl.uniform1i(u("text"), 1);
      gl.uniform1f(u("hue0"), 0);
      gl.uniform1f(u("there"), 1);
      gl.uniform2f(u("ground"), scene.middle[0], scene.middle[2]);
      if (real) {
        const { low, span, textures } = scene.cells;
        textures.forEach((texture, i) => {
          gl.activeTexture(gl.TEXTURE2 + i);
          gl.bindTexture(gl.TEXTURE_3D, texture);
          gl.uniform1i(u(["cells", "beamsA", "beamsB"][i]), 2 + i);
        });
        gl.uniform3fv(u("low"), low);
        gl.uniform3fv(u("span"), span);
        gl.uniform1f(u("whole"), Math.max(1 - open * 4, 0) * (1 - lone)); // what was in the way moves
        gl.uniform1f(u("bare"), lone); // a part by itself has a brighter room around, or its metals would be black
        gl.uniform1f(u("day"), scene.lamps.length ? 1 + 0.7 * lone : 1.7); // without lights of its own it needs more of the ones of the room
        gl.uniform1i(u("raw"), bright);
      }
      const scaled = real ? [] : glows(open),
        powerOf = (p) => (look.power && p ? look.power(p) : 1);
      const colourOf = (lamp) =>
        (lamp.colour
          ? linear(lamp.colour)
          : look.lights === 1
            ? linear(look.dye)
            : rainbow(lamp.hue - look.time * 0.07)
        ).map((v) => v * powerOf(lamp.of) * (lamp.of ? thereOf(lamp.of) : 1));
      const lit = real
        ? (look.lights ? scene.beams : []).map(({ at, away, own }) => [
            add(at, away, open),
            own.map(colourOf).reduce((a, b) => add(a, b)),
          ])
        : scaled.map(({ at, level, colour }) => [at, colour.map((v) => v * level * 1.6 * (1 - lone))]);
      gl.uniform1i(u("lampCount"), lit.length);
      if (lit.length) {
        gl.uniform4fv(
          u("lamps[0]"),
          lit.flatMap(([at]) => [...at, 0]),
        );
        gl.uniform3fv(
          u("dyes[0]"),
          lit.flatMap(([, colour]) => colour),
        );
      }
      /** With the lights of a piece: none, its own colour or the ones of the whole PC. */
      const lightUp = ({ colour, lit: on = true }) => {
        gl.uniform1i(u("lights"), look.lights === 3 ? 3 : on && look.lights ? (colour ? 1 : look.lights) : 0);
        if (colour || look.lights === 1) gl.uniform3fv(u("dye"), linear(colour || look.dye));
      };

      mode(0);
      const tint = linear(look.tint ?? "#ffffff");
      const dress = (p) => {
        gl.uniform4f(u("heat"), p.heat[0], p.heat[1], p.heat[2], p.heat[3]);
        gl.uniform1f(u("level"), p.heat[4]);
        gl.uniform4f(u("pick"), ...tint, Number(look.hot?.(p) ?? 0) * (look.open ? 0.4 : 1));
        gl.uniform1f(u("dim"), dimOf(p));
        gl.uniform1f(u("there"), thereOf(p));
        gl.uniform1f(u("power"), powerOf(p));
      };
      for (const p of here) {
        if (!solid(p)) continue;
        const m = place(p, apart, true, opened);
        dress(p);
        send(main, p.drawn, m);
        if (p.mesh === "frame") {
          gl.uniform1f(u("hue0"), p.hue);
          lightUp(p);
          send(main, meshes.ring, m);
          lightUp({});
          gl.uniform1f(u("hue0"), 0);
        }
      }
      gl.uniform1f(u("dim"), 0);
      plain();
      gl.enable(gl.BLEND);
      gl.depthMask(false);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      for (const p of here)
        if (p.sheer) {
          dress(p);
          send(main, p.drawn, place(p, apart));
        }
      gl.uniform1f(u("dim"), 0);
      plain();
      gl.uniform1f(u("there"), 1 - lone);
      if (eye[1] > scene.floor && lone < 1) {
        mode(4, look.table ?? 1);
        gl.uniform1f(u("dim"), approach * 0.72);
        send(main, meshes.floor, STILL);
      }
      mode(3);
      gl.activeTexture(gl.TEXTURE1);
      for (const p of here)
        if (p.label) {
          gl.uniform1f(u("dim"), dimOf(p));
          gl.uniform1f(u("there"), thereOf(p));
          gl.uniform1f(u("ink"), p.label.dark ? 0.06 : 0.9);
          gl.bindTexture(gl.TEXTURE_2D, p.drawn.texture);
          send(main, p.drawn, place(p, apart, true, opened));
        }
      gl.uniform1f(u("dim"), 0);
      gl.uniform1f(u("there"), 1);
      if (look.open) {
        mode(0, 0.24);
        gl.uniform4f(u("heat"), ...tint, 1);
        for (const spot of scene.free) send(main, meshes.frame, spot.base);
        plain();
      }
      if (scaled.length) {
        // a glow around the ones with the highest figures
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.disable(gl.DEPTH_TEST);
        for (const { at, reach, level, colour } of scaled) {
          mode(5, 0.34 * level * (1 - approach));
          gl.uniform3fv(u("dye"), colour);
          send(
            main,
            meshes.glow,
            basis(
              right.map((v) => v * reach * 1.7),
              up.map((v) => v * reach * 1.7),
              out,
              at,
            ),
          );
        }
        gl.enable(gl.DEPTH_TEST);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      } else if (look.lights && !bright && approach < 0.5) {
        mode(2);
        gl.blendFunc(gl.ONE, gl.ONE);
        for (const p of here)
          if (p.mesh === "halo") {
            gl.uniform1f(u("hue0"), p.hue);
            gl.uniform1f(u("power"), powerOf(p));
            gl.uniform1f(u("there"), thereOf(p));
            lightUp(p);
            send(main, p.drawn, place(p, apart, true, opened));
          }
        gl.uniform1f(u("there"), 1);
        lightUp({});
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.uniform1f(u("hue0"), 0);
      }
      if (open < 0.98 && !look.open && lone < 1) {
        mode(1, (1 - open) * (1 - lone));
        for (const p of here) if (clear(p)) send(main, p.drawn, place(p, apart));
      }
      if (look.air && open < 0.5 && lone < 1) {
        air ??= prepareAir();
        airy.use();
        gl.uniformMatrix4fv(airy.at("view"), false, view);
        gl.uniform1fv(airy.at("gone[0]"), look.air.gone);
        gl.uniform1f(airy.at("aspect"), aspect);
        gl.uniform1i(airy.at("raw"), bright);
        gl.uniform1f(airy.at("alpha"), look.air.alpha * (1 - 2 * open) * (1 - 0.7 * approach) * (1 - lone)); // near a part it would cover it
        gl.uniform2fv(airy.at("heats"), look.air.heats);
        gl.uniform3fv(airy.at("tones[0]"), look.air.tones);
        gl.bindVertexArray(air.vao);
        gl.drawArrays(gl.TRIANGLES, 0, air.count);
      }
      gl.depthMask(true);
      const reach = quality < 1 ? 0 : 34 - 20 * lone; // the corners of a part alone are smaller than the ones of a case
      show(stage, W, H, { table: look.table ?? 1, lens, ends: [front, FAR], reach });
    }
    /** Where a point shows, in fractions of the canvas. */
    function project(p) {
      const [x, y, w] = [0, 1, 3].map((i) => view[i] * p[0] + view[4 + i] * p[1] + view[8 + i] * p[2] + view[12 + i]);
      return [(x / w) * 0.5 + 0.5, 0.5 - (y / w) * 0.5];
    }
    /** The way from the camera to a spot of the canvas, also in fractions. */
    function ray(x, y) {
      // The point at two depths, by solving the matrix of the last drawing.
      const [nx, ny] = [x * 2 - 1, 1 - y * 2],
        rows = [0, 1].map((i) => [0, 1, 2, 3].map((k) => view[k * 4 + i] - [nx, ny][i] * view[k * 4 + 3]));
      const way = unit(cross(rows[0].slice(0, 3), rows[1].slice(0, 3))),
        ahead = dot(way, sub(aim, eye)) < 0 ? -1 : 1;
      return way.map((v) => v * ahead);
    }
    /** The first piece on the way from a point, or null: maybe one of the case, which has no name. */
    function hit(from, way, apart, pieces = scene.pieces) {
      let best = null,
        near = Infinity;
      for (const p of pieces) {
        if (p.inner || clear(p) || p.sheer || p.label || (p.fades && apart > 0.05)) continue;
        const shift = apart ? p.away.map((v) => v * eased(apart)) : [0, 0, 0],
          o = sub(from, shift);
        const all = p.bounds ?? p.solid?.boxes ?? [];
        if (all.length > 1 && cut(extent(p)[0], o, way) == null) continue;
        for (const b of all) {
          const d = cut(b, o, way);
          if (d != null && d < near) [best, near] = [p, d];
        }
      }
      return best;
    }
    canvas.addEventListener("webglcontextlost", (e) => e.preventDefault()); // the driver restarted
    canvas.addEventListener("webglcontextrestored", () => {
      prepare();
      api.onback?.();
    });
    const api = { build, write, draw, project, ray, hit, extent, boxOf, movedBy, eye: () => eye, onback: null };
    return api;
  }
  /** How far along the way a box begins, or null if it is not there. */
  function cut(b, from, way) {
    let near = 0.5,
      far = Infinity;
    for (let k = 0; k < 3; k++) {
      if (Math.abs(way[k]) < 1e-6) {
        if (from[k] <= b[k] || from[k] >= b[k + 3]) return null;
        continue;
      }
      const [p, q] = [(b[k] - from[k]) / way[k], (b[k + 3] - from[k]) / way[k]];
      near = Math.max(near, Math.min(p, q));
      far = Math.min(far, Math.max(p, q));
    }
    return near < far ? near : null;
  }

  return { ...Models, beamsOf, cellsOf, start, linear, eased, usualFlow: (place) => Models.AIR[place] };
})();
