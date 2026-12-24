/* The show: the whole window given to the song. Several thousand points of light take a form chosen by your model
   for each song (scene.vow) and move to the sound of the room (ear.js): each form is built on the 32 bands now and
   over the last two seconds, so a hit can be seen to land and then roll away through it. When the song changes
   they pour from one form into the next. Without a model the form comes from the song's sound card. Every point's
   place is worked out on the graphics chip from its own four fixed numbers and the time, so nothing is kept
   between frames. V opens and closes it. */

const FORMS = ["tide", "rain", "embers", "galaxy", "bloom", "aurora", "city", "flock", "tunnel", "snow"];
const SHOW_DOTS = 16000;
const POUR_S = 3.2;                // from one form into the next
const PAST = 64, PAST_HZ = 30;      // looks at the sound kept, and how many a second: about two seconds of it
const show = { on: false, gl: null, at: {}, key: "", scene: null, was: 0, form: 0, pour: 1, time: 0, last: 0, head: 0, bands: new Float32Array(EAR_BANDS), ink: null, lately: [], beat: 0, idle: 0, from: null };
const scenes = new Map();          // song -> its scene, for this run

const SHOW_VERTEX = `
attribute vec4 seed;
uniform float time, beat, bass, was, form, pour, aspect, dot, head, bands[32];
uniform sampler2D past;
varying float tone, glow;
const float TAU = 6.2831853;
float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
// the sound now at k, from the bass (0) to the treble (1); and as it was, ago running from 0 (now) to 1 (two seconds back)
float band(float k) { float f = clamp(k, 0., 1.) * 31., i = min(floor(f), 30.); return mix(bands[int(i)], bands[int(i) + 1], f - i); }
float then(float k, float ago) { return texture2DLod(past, vec2((clamp(k, 0., 1.) * 31. + .5) / 32., (head - ago * 61. + .5) / 64.), 0.).r; }
mat2 turn(float a) { return mat2(cos(a), -sin(a), sin(a), cos(a)); }

// Each form: where the point is (xy, the window's height being 2), how big it is, how bright; tone picks its colour.
vec4 tide(vec4 s, out float c) {
  float row = floor(s.y * 64.) / 64., near = 1. / (1. + 3.2 * row), out_ = s.x * 2. - 1., x = out_ * 3.6 * aspect;
  float heard = then(abs(out_) * 1.5 * (.35 + row), row);        // each wave is a moment of the sound, going out to sea
  float h = .13 * sin(x * .9 + time * .55 + row * 6.) + .07 * sin(x * 2.1 - time * .8 + row * 11.) + .62 * heard * heard - .06;
  c = clamp(.2 + h * 1.7, 0., 1.);
  return vec4(x * near, .32 - 1.12 * near + h * near, .5 + 1.5 * near, (.14 + 1.05 * smoothstep(-.1, .5, h)) * smoothstep(0., .25, 1.05 - row));
}
vec4 rain(vec4 s, out float c) {
  float thread = floor(s.x * 210.), away = hash(thread + 3.), fall = fract(hash(thread) + time * (.07 + .12 * away));
  float back = s.y * s.y, y = 1.25 - fall * 2.9 + back * (.35 + .55 * away), heard = band(hash(thread + 11.));   // each thread listens to its own band
  float x = (hash(thread + 7.) * 2. - 1.) * aspect * 1.08 + .035 * sin(time * .3 + y * 2. + thread);
  float land = smoothstep(-.86, -.9, y);                       // it spreads where it lands, further on a hit
  x += land * (s.z - .5) * (.3 + .7 * beat); y = mix(y, -.88 + (.02 + .22 * beat * s.w) * (1. - abs(s.z * 2. - 1.)), land);
  c = 1. - back;
  return vec4(x, y, (.6 + 1.2 * away * (1. - back)) * (.75 + .8 * heard), (1. - back) * (.3 + 1.2 * heard * heard) * mix(1., .4 + .5 * s.w, land));
}
vec4 embers(vec4 s, out float c) {
  float x, y, life, fire = step(s.y, .42);                      // the bed of coals, and the sparks off it
  float a = fract(s.x + time * (.04 + .06 * s.y)), sway = time * .5 + s.z * TAU;
  life = mix(a, s.z * s.z, fire);
  float sx = (s.w * 2. - 1.) * aspect * (.35 + .4 * s.y) + (.2 * sin(sway + a * 6.) + .08 * sin(sway * 2.3 + a * 13.)) * a * aspect;
  float side = s.w * 2. - 1., bx = side * aspect * 1.05, heard = band(abs(side)), threw = then(.08, clamp(a + .14 * (s.z - .5), 0., 1.));   // a hit throws sparks, and they carry it up
  float heap = .2 * exp(-bx * bx / (aspect * aspect * .5)) + .03 * sin(bx * 3. + time * .4) + .55 * heard * heard;
  x = mix(sx, bx, fire);
  y = mix(-.85 + 2.1 * pow(a, .8) + bass * .12 * (1. - a), -1.03 + (heap + .1) * life * 1.4, fire);
  c = 1. - life * .8;
  float flick = .55 + .45 * sin(time * 3. * (.5 + s.z) + s.w * 40.);
  return vec4(x, y, mix((1.5 - a) * (.6 + 2. * s.z * s.z) * (.8 + .5 * threw), 1.3 + 1.2 * s.x, fire), mix((1. - a) * flick * (.25 + 1.6 * threw * threw), (1. - life) * (.2 + .35 * flick + .8 * heard), fire));
}
vec4 galaxy(vec4 s, out float c) {
  float r = pow(s.x, .62) * 1.35 + .03, arm = floor(s.y * 3.) / 3. * TAU, loose = (s.z + s.w - 1.);
  float a = arm + 2.6 * log(r + .12) - time * .1 / (r + .35) + loose * (.55 + .25 / (r + .3));
  float heard = then(.05 + .5 * hash(s.z * 31.), clamp(r * .5, 0., 1.));      // the sound goes out from the heart
  vec2 p = vec2(cos(a), sin(a)) * r * (.94 + .16 * heard);
  float lift = (hash(s.x * 91. + s.w) - .5) * .16 * exp(-r * 1.4) * (1. + 2.5 * bass);
  p = vec2(p.x * 1.32, p.y * .5 + lift) * turn(.32);
  c = clamp(1.08 - r * .85, 0., 1.);
  return vec4(p, (.55 + 1.1 * s.w * s.w + .5 * exp(-r * 5.)) * (.8 + .5 * heard), (.36 + .7 * exp(-r * 1.6)) * (.3 + 1.5 * heard * heard) + .12 * beat * exp(-r * 2.));
}
vec4 bloom(vec4 s, out float c) {
  float ring = floor(s.y * 7.), size = (ring + 1.) / 7., a = s.x * TAU, petals = 3. + ring, heard = band(ring / 7.);   // the bass at its heart, the treble its edge
  float open = .55 + .08 * sin(time * .25 + ring * .5) + .42 * heard;
  float r = size * open * (.72 + (.2 + .2 * heard) * cos(a * petals + time * .1 * (mod(ring, 2.) * 2. - 1.)));
  r += (s.z - .5) * .035 * (1. + 3. * beat) + (s.w - .5) * .02;
  a += time * .035 * (mod(ring, 2.) * 2. - 1.);
  c = 1. - size * .85;
  return vec4(vec2(cos(a), sin(a)) * r * 1.05, (.7 + .7 * s.w) * (.8 + .5 * heard), .1 + .35 * (1. - size) + .8 * heard * heard);
}
vec4 aurora(vec4 s, out float c) {
  float veil = floor(s.y * 3.), ray = floor(s.x * 300.) / 300., x = (ray * 2. - 1.) * aspect * 1.12;
  float foot = -.3 + veil * .24 + .2 * sin(x * 1.1 + time * .16 + veil * 2.) + .08 * sin(x * 2.9 - time * .23 + veil);
  float fold = .5 + .5 * sin(x * 6. + 3.2 * sin(x * 1.3 + time * .2 + veil * 1.7) + time * .3), shard = hash(ray * 37. + veil);
  float heard = then(abs(ray * 2. - 1.), veil * .12);            // each ray stands as tall as its band, the far veils a moment later
  float up = s.z * s.z, tall = (.25 + .3 * fold) * (.6 + .5 * shard) + 1.05 * heard * heard * (.7 + .3 * shard);
  c = clamp(1.05 - up * 1.25, 0., 1.);
  return vec4(x + up * .1 * sin(time * .2 + veil) + (s.w - .5) * .012, foot + up * tall, 1.1 + .9 * up, (.08 + .5 * fold * (.4 + .6 * shard) + .75 * heard * heard) * (1. - up) * (1. - veil * .18));
}
vec4 city(vec4 s, out float c) {
  float n = floor(17. * aspect), k = floor(s.x * n), j = hash(k + 1.), mid = 1. - abs((k + .5) / n * 2. - 1.);
  float heard = band(1. - mid), tall = .06 + .13 * j + (.45 + .4 * mid) * heard;            // a skyline of the sound: the bass downtown
  float cells = 30., row = floor(s.y * cells) / cells, col = floor(s.z * 4.) / 4.;
  float lit = step(row, tall), y = -.5 + row * 1.35, x = ((k + .2 + col * .8) / n * 2. - 1.) * aspect * 1.02;
  float below = step(.84, s.w);                                 // its reflection in the wet street
  y = mix(y, -.57 - row * .45, below);
  c = clamp(.25 + .75 * row / max(tall, .05), 0., 1.);
  return vec4(x, y, 1.25, lit * mix(.4 + .5 * c + .3 * beat * mid, .3 * (1. - row * 1.4), below));
}
vec4 flock_(vec4 s, out float c) {
  float along = s.x * 2. - 1., t = time * .3 - along * 1.05;    // a long sheet of birds, following its leader
  float heard = then(.1 + .3 * s.z, s.x);                        // the sound runs back through them from the front
  vec2 mid = vec2(aspect * .6 * sin(t * .9) + .18 * sin(t * 2.3), .1 + .4 * sin(t * 1.35 + .6) + .14 * cos(t * 2.9));
  float roll = t * 1.6 + 1.2 * sin(t * .7), wide = (.3 + .1 * sin(t * 2.1) + .42 * heard) * (1.05 - along * along * .8);
  float a = s.y * TAU, r = sqrt(s.z) * wide;
  vec2 p = mid + vec2(cos(a) * .8, sin(a) * (.22 + .78 * abs(cos(roll)))) * r * turn(.8 * sin(t * 1.1));
  p += (.02 + .05 * beat) * vec2(sin(time * 1.9 + s.w * 50.), cos(time * 1.6 + s.x * 60.));
  c = clamp(.15 + .95 * heard, 0., 1.);
  return vec4(p, .8 + .6 * s.w, (.16 + 1.05 * heard * heard) * (1.1 - .5 * s.z));
}
vec4 tunnel(vec4 s, out float c) {
  float deep = fract(floor(s.x * 46.) / 46. - time * .055), z = .06 + deep * deep * 2.4;
  float round_ = abs(fract(s.y + .25) * 2. - 1.), heard = then(round_, clamp(deep * 1.1, 0., 1.));   // each ring is a moment of the sound, going away
  float a = s.y * TAU + .6 * sin(time * .13 + deep * 3.), r = .16 / z * (.86 + .55 * heard * heard);
  vec2 bend = vec2(sin(time * .21 + deep * 2.6), cos(time * .17 + deep * 2.2)) * .22 * deep;
  c = clamp(1. - deep * .9 + .3 * heard, 0., 1.);
  return vec4(vec2(cos(a), sin(a)) * r + bend, (.55 + .16 / z) * (.8 + .5 * heard), smoothstep(.86, .45, deep) * smoothstep(0., .12, deep) * (.2 + 1.2 * heard * heard));
}
vec4 snow(vec4 s, out float c) {
  float near = .25 + .75 * s.w * s.w, y = 1.15 - fract(s.y + time * .02 * near) * 2.3, heard = band(s.z);   // each flake glints with its own band
  float x = (s.x * 2. - 1.) * aspect * 1.1 + .1 * near * sin(time * .22 + s.z * TAU + y * 1.5);
  c = clamp(near * .7 + .5 * heard, 0., 1.);
  return vec4(x, y + .05 * bass * near, (.45 + 2.6 * near * near) * (.7 + .7 * heard), (.1 + .45 * near) * (.7 + 1.3 * heard * heard));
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
  tone = clamp(c + beat * .15, 0., 1.); glow = clamp(p.w * (.85 + .75 * beat), 0., 1.6);     // whatever the form, a hit lights all of it
  gl_Position = vec4(p.x / aspect, p.y, 0., 1.);
  gl_PointSize = glow < .004 ? 0. : max(1.5, dot * p.z * (1. + beat * .3));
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
  vec3 light = min(ink * a * glow * dim, 1.);
  gl_FragColor = vec4(light, max(light.r, max(light.g, light.b)));   // as solid as it is bright: WebKit drops light with no body, and any more would darken what is behind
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
  show.at = Object.fromEntries(["time", "beat", "bass", "was", "form", "pour", "aspect", "dot", "head", "bands", "deep", "mid", "high", "dim"].map(n => [n, gl.getUniformLocation(program, n)]));
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);                         // the last two seconds of sound, a row for each look
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, EAR_BANDS, PAST, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, new Uint8Array(EAR_BANDS * PAST));
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.REPEAT]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  return gl;
}

// The 32 bands as the room has them; where ear.js hears nothing, a slow swell at the song's tempo and energy instead
function showSound(now, on, level) {
  const { beats } = beatsNow(current(), now);
  return show.bands.map((_, b) => !on ? .08 : ear.heard ? ear.bands[b] : .25 + level * (.75 + .5 * Math.sin(beats * Math.PI / 8 - b * .35) + .2 * Math.sin(now / 1900 + b * 1.7)));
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

// The cover's main colour, as the page took it from the picture
const coverHex = () => "#" + rgbOf(getComputedStyle(document.documentElement).getPropertyValue("--accent").trim()).map(v => Math.round(v).toString(16).padStart(2, "0")).join("");

function setScene(scene) {
  const next = FORMS.indexOf(scene.form);
  if (show.scene && next !== show.form) { show.was = show.form; show.pour = 0; }
  show.form = next;
  show.scene = scene;
  show.lately = [scene.form, ...show.lately.filter(f => f !== scene.form)].slice(0, 3);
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
  const s = await vow.scene_start(t.title, t.artist, coverHex(), show.lately.join(", ")).catch(() => ({ stream: 0, cached: "" }));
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
  earFollows();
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
  if (!still) show.time += dt * (.45 + show.scene.pace * .14) * (!on ? .2 : ear.heard ? .5 + ear.level : 1);
  show.pour = still ? 1 : Math.min(1, show.pour + dt / POUR_S);
  show.bands = g && !still ? showSound(now, on, level) : show.bands.fill(.35);
  show.beat = still || !on ? 0 : ear.hit;
  show.ink = show.ink.map((c, i) => mixRgb(c, show.scene.inks[i], still ? 1 : 1 - Math.exp(-dt / 1.1)));
  $("show").style.setProperty("--ground", `rgb(${show.ink[0].map(Math.round).join(" ")})`);
  $("show").style.setProperty("--ink", `rgb(${show.ink[2].map(Math.round).join(" ")})`);
  if (g?.track.duration) $("show-done").style.transform = `scaleX(${Math.min(1, beatsNow(g, now).secs / g.track.duration)})`;
  const gl = show.gl;
  if (!gl) return;
  const canvas = gl.canvas, dpr = Math.min(2, devicePixelRatio || 1), w = Math.round(innerWidth * dpr), h = Math.round(innerHeight * dpr);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  gl.viewport(0, 0, w, h);
  const head = Math.floor(now / 1000 * PAST_HZ), row = Uint8Array.from(show.bands, v => Math.min(1, v) * 255);
  for (let k = Math.max(show.head + 1, head - PAST + 1); k <= head; k++) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, k % PAST, EAR_BANDS, 1, gl.LUMINANCE, gl.UNSIGNED_BYTE, row);
  show.head = head;
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  const set = (name, v) => gl.uniform1f(show.at[name], v);
  set("time", show.time + 20); set("beat", show.beat); set("bass", mean([...show.bands.subarray(0, 9)])); set("head", (now / 1000 * PAST_HZ - 1) % PAST); gl.uniform1fv(show.at.bands, show.bands); set("was", show.was); set("form", show.form); set("pour", show.pour);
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
  earFollows();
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
