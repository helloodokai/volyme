/* The show: the whole window given to the song. Several thousand points of light take a form chosen by your model
   for each song (scene.vow) and move to the same beat as the glow round the cover (vu.js). When the song changes
   they pour from one form into the next. Without a model the form comes from the song's sound card. Every point's
   place is worked out on the graphics chip from its own four fixed numbers and the time, so nothing is kept
   between frames. V opens and closes it. */

const FORMS = ["tide", "rain", "embers", "galaxy", "bloom", "aurora", "city", "flock", "tunnel", "snow"];
const SHOW_DOTS = 16000;
const POUR_S = 3.2;                // from one form into the next
const show = { on: false, gl: null, at: {}, key: "", scene: null, was: 0, form: 0, pour: 1, time: 0, last: 0, ink: null, beat: 0, idle: 0, from: null };
const scenes = new Map();          // song -> its scene, for this run

const SHOW_VERTEX = `
attribute vec4 seed;
uniform float time, beat, level, was, form, pour, aspect, dot;
varying float tone, glow;
const float TAU = 6.2831853;
float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
mat2 turn(float a) { return mat2(cos(a), -sin(a), sin(a), cos(a)); }

// Each form: where the point is (xy, the window's height being 2), how big it is, how bright; tone picks its colour.
vec4 tide(vec4 s, out float c) {
  float row = floor(s.y * 64.) / 64., near = 1. / (1. + 3.2 * row), x = (s.x * 2. - 1.) * 3.6 * aspect;
  float h = .26 * sin(x * .9 + time * .55 + row * 6.) + .15 * sin(x * 2.1 - time * .8 + row * 11.) + .05 * sin(x * 5.3 + time * 1.5 + row * 3.);
  h *= .75 + level * .7 + beat * .35;
  c = clamp(.42 + h * 1.5, 0., 1.);
  return vec4(x * near, .32 - 1.12 * near + h * near, .5 + 1.5 * near, (.16 + .84 * smoothstep(-.1, .4, h)) * smoothstep(0., .25, 1.05 - row));
}
vec4 rain(vec4 s, out float c) {
  float thread = floor(s.x * 210.), away = hash(thread + 3.), fall = fract(hash(thread) + time * (.07 + .12 * away));
  float back = s.y * s.y, y = 1.25 - fall * 2.9 + back * (.35 + .55 * away);
  float x = (hash(thread + 7.) * 2. - 1.) * aspect * 1.08 + .035 * sin(time * .3 + y * 2. + thread);
  float land = smoothstep(-.86, -.9, y);                       // it spreads where it lands
  x += land * (s.z - .5) * .5; y = mix(y, -.88 + .02 * s.w - .05 * (s.z - .5) * (s.z - .5), land);
  c = 1. - back;
  return vec4(x, y, .6 + 1.2 * away * (1. - back), (1. - back) * (.25 + .75 * away) * (1. + beat * .5) * mix(1., .5 * s.w, land));
}
vec4 embers(vec4 s, out float c) {
  float x, y, life, fire = step(s.y, .42);                      // the bed of coals, and the sparks off it
  float a = fract(s.x + time * (.04 + .06 * s.y)), sway = time * .5 + s.z * TAU;
  life = mix(a, s.z * s.z, fire);
  float sx = (s.w * 2. - 1.) * aspect * (.35 + .4 * s.y) + (.2 * sin(sway + a * 6.) + .08 * sin(sway * 2.3 + a * 13.)) * a * aspect;
  float bx = (s.w * 2. - 1.) * aspect * 1.05;
  float heap = .34 * exp(-bx * bx / (aspect * aspect * .5)) + .05 * sin(bx * 3. + time * .4) + .04 * sin(bx * 7. - time * .7);
  x = mix(sx, bx, fire);
  y = mix(-.85 + 2.1 * pow(a, .8) + beat * .07 * (1. - a), -1.03 + (heap + .12 + beat * .06) * life * 1.4, fire);
  c = 1. - life * .8;
  float flick = .55 + .45 * sin(time * 3. * (.5 + s.z) + s.w * 40.);
  return vec4(x, y, mix((1.5 - a) * (.6 + 2. * s.z * s.z), 1.3 + 1.2 * s.x, fire), mix((1. - a) * flick * 1.3, (1. - life) * (.3 + .5 * flick + .35 * beat), fire));
}
vec4 galaxy(vec4 s, out float c) {
  float r = pow(s.x, .62) * 1.35 + .03, arm = floor(s.y * 3.) / 3. * TAU, loose = (s.z + s.w - 1.);
  float a = arm + 2.6 * log(r + .12) - time * .1 / (r + .35) + loose * (.55 + .25 / (r + .3));
  vec2 p = vec2(cos(a), sin(a)) * r * (1. + beat * .03);
  float lift = (hash(s.x * 91. + s.w) - .5) * .16 * exp(-r * 1.4);
  p = vec2(p.x * 1.32, p.y * .5 + lift) * turn(.32);
  c = clamp(1.08 - r * .85, 0., 1.);
  return vec4(p, .55 + 1.1 * s.w * s.w + .5 * exp(-r * 5.), (.36 + .7 * exp(-r * 1.6)) * (.8 + .5 * level + beat * .25));
}
vec4 bloom(vec4 s, out float c) {
  float ring = floor(s.y * 7.), size = (ring + 1.) / 7., a = s.x * TAU, petals = 3. + ring;
  float open = .74 + .16 * sin(time * .25 + ring * .5) + beat * .16 * (1. - size * .4);
  float r = size * open * (.72 + .28 * cos(a * petals + time * .1 * (mod(ring, 2.) * 2. - 1.)));
  r += (s.z - .5) * .035 + (s.w - .5) * .02;
  a += time * .035 * (mod(ring, 2.) * 2. - 1.);
  c = 1. - size * .85;
  return vec4(vec2(cos(a), sin(a)) * r * 1.05, .7 + .7 * s.w, .22 + .5 * (1. - size) + .3 * beat);
}
vec4 aurora(vec4 s, out float c) {
  float veil = floor(s.y * 3.), ray = floor(s.x * 300.) / 300., x = (ray * 2. - 1.) * aspect * 1.12;
  float foot = -.3 + veil * .24 + .2 * sin(x * 1.1 + time * .16 + veil * 2.) + .08 * sin(x * 2.9 - time * .23 + veil);
  float fold = .5 + .5 * sin(x * 6. + 3.2 * sin(x * 1.3 + time * .2 + veil * 1.7) + time * .3), shard = hash(ray * 37. + veil);
  float up = s.z * s.z, tall = (.45 + .6 * fold) * (.6 + .5 * shard) * (.95 + .4 * level + beat * .14);
  c = clamp(1.05 - up * 1.25, 0., 1.);
  return vec4(x + up * .1 * sin(time * .2 + veil) + (s.w - .5) * .012, foot + up * tall, 1.1 + .9 * up, (.1 + .75 * fold * (.4 + .6 * shard)) * (1. - up) * (1. - veil * .18));
}
vec4 city(vec4 s, out float c) {
  float n = floor(17. * aspect), k = floor(s.x * n), j = hash(k + 1.), mid = 1. - abs(k / n * 2. - 1.);
  float jump = pow(.5 + .5 * sin(time * (.9 + j) * 1.6 + j * TAU), 2.);
  float tall = (.2 + .55 * j * (.4 + .6 * mid)) * (.75 + .45 * level) + (.12 + .55 * jump) * (level * .6 + beat * .55) * (.4 + .6 * mid);
  float cells = 30., row = floor(s.y * cells) / cells, col = floor(s.z * 4.) / 4.;
  float lit = step(row, tall), y = -.5 + row * 1.35, x = ((k + .2 + col * .8) / n * 2. - 1.) * aspect * 1.02;
  float below = step(.84, s.w);                                 // its reflection in the wet street
  y = mix(y, -.57 - row * .45, below);
  c = clamp(.25 + .75 * row / max(tall, .05), 0., 1.);
  return vec4(x, y, 1.25, lit * mix(.45 + .55 * c, .3 * (1. - row * 1.4), below));
}
vec4 flock_(vec4 s, out float c) {
  float along = s.x * 2. - 1., t = time * .3 - along * 1.05;    // a long sheet of birds, following its leader
  vec2 mid = vec2(aspect * .6 * sin(t * .9) + .18 * sin(t * 2.3), .1 + .4 * sin(t * 1.35 + .6) + .14 * cos(t * 2.9));
  float roll = t * 1.6 + 1.2 * sin(t * .7), wide = (.4 + .14 * sin(t * 2.1)) * (1.05 - along * along * .8) * (1. + beat * .1);
  float a = s.y * TAU, r = sqrt(s.z) * wide;
  vec2 p = mid + vec2(cos(a) * .8, sin(a) * (.22 + .78 * abs(cos(roll)))) * r * turn(.8 * sin(t * 1.1));
  p += .02 * vec2(sin(time * 1.9 + s.w * 50.), cos(time * 1.6 + s.x * 60.));
  float dark = .5 + .5 * sin(along * 11. - time * 1.3 + s.z * 2.);   // the dark waves that run through a murmuration
  c = clamp(.25 + .75 * dark, 0., 1.);
  return vec4(p, .8 + .6 * s.w, (.2 + .6 * dark) * (1.1 - .5 * s.z) + .15 * level);
}
vec4 tunnel(vec4 s, out float c) {
  float deep = fract(floor(s.x * 46.) / 46. - time * .055 - beat * .004), z = .06 + deep * deep * 2.4;
  float a = s.y * TAU + .6 * sin(time * .13 + deep * 3.) , r = .16 / z * (1. + .06 * sin(a * 6. + time + deep * 20.) * (1. + 2. * beat));
  vec2 bend = vec2(sin(time * .21 + deep * 2.6), cos(time * .17 + deep * 2.2)) * .22 * deep;
  c = clamp(1. - deep * .9, 0., 1.);
  return vec4(vec2(cos(a), sin(a)) * r + bend, .55 + .16 / z, smoothstep(.86, .45, deep) * smoothstep(0., .12, deep) * (.45 + .5 * level + .3 * beat));
}
vec4 snow(vec4 s, out float c) {
  float near = .25 + .75 * s.w * s.w, y = 1.15 - fract(s.y + time * .02 * near) * 2.3;
  float x = (s.x * 2. - 1.) * aspect * 1.1 + .1 * near * sin(time * .22 + s.z * TAU + y * 1.5);
  c = near;
  return vec4(x, y, .45 + 2.6 * near * near, (.1 + .55 * near) * (.8 + .4 * sin(time * .5 + s.z * 30.)) * (1. + beat * .25));
}
vec4 place(float k, vec4 s, out float c) {
  if (k < .5) return tide(s, c);
  if (k < 1.5) return rain(s, c);
  if (k < 2.5) return embers(s, c);
  if (k < 3.5) return galaxy(s, c);
  if (k < 4.5) return bloom(s, c);
  if (k < 5.5) return aurora(s, c);
  if (k < 6.5) return city(s, c);
  if (k < 7.5) return flock_(s, c);
  if (k < 8.5) return tunnel(s, c);
  return snow(s, c);
}
void main() {
  float c; vec4 p = place(form, seed, c);
  if (pour < 1.) {                                              // each point leaves in its own time and swings across
    float c0; vec4 o = place(was, seed, c0);
    float go = smoothstep(0., 1., clamp(pour * 1.7 - hash(seed.x * 57. + seed.w) * .7, 0., 1.)), arc = sin(go * 3.14159);
    p = mix(o, p, go); c = mix(c0, c, go);
    p.xy = p.xy * turn(arc * .5 * (seed.z - .3)) * (1. - arc * .12);
    p.w = mix(p.w, max(p.w, .3), arc);
  }
  tone = c; glow = clamp(p.w, 0., 1.4);
  gl_Position = vec4(p.x / aspect, p.y, 0., 1.);
  gl_PointSize = glow < .004 ? 0. : max(1.5, dot * p.z * (1. + beat * .18));
}`;
const SHOW_FRAGMENT = `
precision mediump float;
uniform vec3 deep, mid, high;
uniform float dim;
varying float tone, glow;
void main() {
  float d = length(gl_PointCoord - .5) * 2.;
  float a = smoothstep(1., .0, d); a = a * a * .75 + smoothstep(.45, .2, d) * .55;
  vec3 ink = tone < .5 ? mix(deep, mid, tone * 2.) : mix(mid, high, tone * 2. - 1.);
  gl_FragColor = vec4(ink * a * glow * dim, 0.);                // light only: it covers nothing
}`;

// The graphics chip made ready, once; null where there is none (the scene's colours still fill the window)
function showGl() {
  const gl = $("show-gl").getContext("webgl", { antialias: false, alpha: true, premultipliedAlpha: true, powerPreference: "low-power" });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [kind, source] of [[gl.VERTEX_SHADER, SHOW_VERTEX], [gl.FRAGMENT_SHADER, SHOW_FRAGMENT]]) {
    const s = gl.createShader(kind);
    gl.shaderSource(s, source); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.error(gl.getShaderInfoLog(s)); return null; }
    gl.attachShader(program, s);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  const rnd = dealer(hashOf("volyme")), seeds = new Float32Array(SHOW_DOTS * 4).map(() => rnd());
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, seeds, gl.STATIC_DRAW);
  const a = gl.getAttribLocation(program, "seed");
  gl.enableVertexAttribArray(a);
  gl.vertexAttribPointer(a, 4, gl.FLOAT, false, 0, 0);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);                                   // light adds up
  show.at = Object.fromEntries(["time", "beat", "level", "was", "form", "pour", "aspect", "dot", "deep", "mid", "high", "dim"].map(n => [n, gl.getUniformLocation(program, n)]));
  return gl;
}
$("show-gl").addEventListener("webglcontextlost", e => { e.preventDefault(); show.gl = null; });
$("show-gl").addEventListener("webglcontextrestored", () => { if (show.on) show.gl = showGl(); });

// ---------- the scene ----------

const mixRgb = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

// Without a model: a form that suits the song's energy, the same one each time, in the cover's own colours
function plainScene(key) {
  const calmOnes = ["snow", "aurora", "tide"], middling = ["flock", "galaxy", "rain"], lively = ["city", "bloom", "embers", "tunnel"];
  const from = vu.energy <= 3 ? calmOnes : vu.energy <= 6 ? middling : lively;
  const accent = rgbOf(vu.colour || getComputedStyle(document.documentElement).getPropertyValue("--accent").trim());
  return { form: from[hashOf(key) % from.length], inks: [mixRgb(accent, [6, 8, 26], .72), accent, mixRgb(accent, [255, 255, 255], .6)], pace: vu.energy, line: "" };
}
const sceneOf = text => { const s = JSON.parse(text); return { form: s.form, inks: s.colours.map(rgbOf), pace: s.pace, line: s.line }; };

function setScene(scene) {
  const next = FORMS.indexOf(scene.form);
  if (show.scene && next !== show.form) { show.was = show.form; show.pour = 0; }
  show.form = next;
  show.scene = scene;
  if (!show.ink) show.ink = scene.inks.map(c => [...c]);
  showWords();
}

// The scene for the song on now: kept from last time, else asked of the model, else a plain one
async function askScene() {
  const g = current(), t = g?.track;
  if (!show.on || !t) return;
  const key = songOf(t);
  if (key === show.key) return;
  show.key = key;
  if (scenes.has(key)) { setScene(scenes.get(key)); return; }
  await vuTrack(t);
  if (show.key !== key) return;
  if (!t.title || isProgramme(t)) { setScene(plainScene(key)); return; }
  const wanted = () => show.on && show.key === key;
  const holding = setTimeout(() => { if (wanted()) setScene(plainScene(key)); }, show.scene ? 6000 : 0);   // the last scene stays up while the next is chosen
  const s = await vow.scene_start(t.title, t.artist).catch(() => ({ stream: 0, cached: "" }));
  let text = s.cached || "";
  if (s.stream) {
    let said = "";
    for (;;) {
      if (!wanted()) { vow.stream_stop(s.stream).catch(() => {}); clearTimeout(holding); return; }
      const p = await streamPoll(s.stream).catch(() => ({ text: "", done: true }));
      said += p.text;
      if (p.done) break;
      await wait(200);
    }
    text = await vow.keep_scene(t.title, t.artist, said).catch(() => "");
  }
  clearTimeout(holding);
  if (text) scenes.set(key, sceneOf(text));
  if (wanted()) setScene(scenes.get(key) || plainScene(key));
}

// The same colours in another form, for this run
function anotherScene() {
  if (!show.scene) return;
  const next = { ...show.scene, form: FORMS[(show.form + 1) % FORMS.length], line: "" };
  scenes.set(show.key, next);
  setScene(next);
}

// ---------- the words ----------

function showWords() {
  const g = current();
  if (!show.on || !g) return;
  const t = g.track, song = songOf(t);
  if ($("show-title").dataset.song !== song) {
    $("show-title").dataset.song = song;
    $("show-title").textContent = t.title || "Nothing playing";
    $("show-artist").textContent = t.artist;
    for (const id of ["show-title", "show-artist"]) { $(id).classList.remove("swap"); void $(id).offsetWidth; $(id).classList.add("swap"); }
  }
  $("show-art").style.backgroundImage = $("art").style.backgroundImage;
  $("show-art").classList.toggle("none", !t.title);
  const dj = $("dj").hidden || $("dj").classList.contains("gone") ? "" : $("dj").textContent;
  const line = dj || show.scene?.line || "";
  if ($("show-line").textContent !== line) {
    $("show-line").textContent = line;
    $("show-line").classList.remove("swap"); void $("show-line").offsetWidth; $("show-line").classList.add("swap");
  }
  $("show-toggle").querySelector("use").setAttribute("href", playing(g) ? "#i-pause" : "#i-play");
  $("show-toggle").setAttribute("aria-label", playing(g) ? "Pause" : "Play");
}

// app.js calls this with each new house
function showFollows() {
  $("show-open").hidden = !current()?.track.title;
  if (!show.on) return;
  showWords();
  askScene();
}

// ---------- drawing ----------

function drawShow(now) {
  if (!show.on) return;
  requestAnimationFrame(drawShow);
  if (document.hidden || !show.scene) return;
  const dt = Math.min(.1, (now - (show.last || now)) / 1000), still = stillVu.matches, g = current();
  show.last = now;
  const on = g && playing(g), level = still ? .5 : (vu.needles[0] + vu.needles[1]) / 2;
  if (!still) show.time += dt * (.45 + show.scene.pace * .14) * (on ? 1 : .2);
  show.pour = still ? 1 : Math.min(1, show.pour + dt / POUR_S);
  const { beats } = g ? beatsNow(g, now) : { beats: 0 };
  const hit = still || !on ? 0 : Math.exp(-(beats % 1) * 4.5) * Math.min(1, level * 1.4);
  show.beat += (hit - show.beat) * (1 - Math.exp(-dt / (hit > show.beat ? .04 : .16)));
  show.ink = show.ink.map((c, i) => mixRgb(c, show.scene.inks[i], still ? 1 : 1 - Math.exp(-dt / 1.1)));
  $("show").style.setProperty("--ground", `rgb(${show.ink[0].map(Math.round).join(" ")})`);
  $("show").style.setProperty("--ink", `rgb(${show.ink[2].map(Math.round).join(" ")})`);
  if (g?.track.duration) $("show-done").style.transform = `scaleX(${Math.min(1, beatsNow(g, now).secs / g.track.duration)})`;
  const gl = show.gl;
  if (!gl) return;
  const canvas = gl.canvas, dpr = Math.min(2, devicePixelRatio || 1), w = Math.round(innerWidth * dpr), h = Math.round(innerHeight * dpr);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  gl.viewport(0, 0, w, h);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  const set = (name, v) => gl.uniform1f(show.at[name], v);
  set("time", show.time + 20); set("beat", show.beat); set("level", level); set("was", show.was); set("form", show.form); set("pour", show.pour);
  set("aspect", w / h); set("dot", Math.max(3, h / dpr / 165) * dpr); set("dim", on ? 1 : .55);
  // the deepest ink is the ground's; on the points it is lifted towards the middle one, or it could not be seen
  const [deep, mid, high] = show.ink, lit = [mixRgb(deep, mid, .55), mid, high];
  ["deep", "mid", "high"].forEach((n, i) => gl.uniform3fv(show.at[n], lit[i].map(v => v / 255)));
  gl.drawArrays(gl.POINTS, 0, Math.min(SHOW_DOTS, Math.round(innerWidth * innerHeight / 60) + 7000));
}

// ---------- opening and closing ----------

// The buttons and the pointer go when nothing has moved for a while
function showStirs() {
  $("show").classList.remove("quiet");
  clearTimeout(show.idle);
  show.idle = setTimeout(() => { if (!$("show").matches(":focus-within:has(:focus-visible)")) $("show").classList.add("quiet"); }, 2600);
}

function openShow() {
  const g = current();
  if (show.on || !g?.track.title) return;
  Object.assign(show, { on: true, key: "", scene: null, ink: null, pour: 1, last: 0, from: document.activeElement });
  vu.staged = true;                                               // the glow and the dots round the cover rest behind it
  $("show").hidden = false;
  show.gl = show.gl || showGl();
  showStirs();
  $("show").focus();
  showWords();
  askScene();
  requestAnimationFrame(drawShow);
}

// true if it was open, for the Escape key
function closeShow() {
  if (!show.on) return false;
  show.on = vu.staged = false;
  clearTimeout(show.idle);
  $("show").classList.add("going");
  setTimeout(() => { if (!show.on) $("show").hidden = true; $("show").classList.remove("going"); }, stillVu.matches ? 0 : 420);
  show.from?.focus?.();
  return true;
}

$("show-open").onclick = openShow;
$("show-close").onclick = closeShow;
$("show-another").onclick = anotherScene;
$("show-toggle").onclick = toggle;
$("show-prev").onclick = () => skips.prev();
$("show-next").onclick = () => skips.next();
$("show").onpointermove = $("show").onpointerdown = showStirs;
$("show").onkeydown = e => { if (e.key === "Tab") showStirs(); };
