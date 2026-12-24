/* The ear: what the room sounds like right now. Sonos and Spotify never share the sound itself, so Volyme listens
   for it through this computer's microphone, once you say it may, and everything that moves (the glow, the dots and
   the show) moves to what it hears: 32 bands from bass to treble, and each hit as it lands. The sound is turned into
   those few numbers on the spot and dropped; it is never recorded, kept or sent. It listens only while something
   that moves is on screen and music plays. When it hears no music (headphones on, or not allowed) heard is false
   and vu.js falls back on the song's tempo. */

const EAR_BANDS = 32;
const EAR_RANGE = [20, 30];        // decibels from a band's quietest to its loudest: the least and most it may be
const EAR_FFT = 1024;              // about 21 ms of sound at a time: longer lags the beat, shorter takes hiss for music

// What it has heard so far, from nothing
const earFresh = () => ({ bands: new Float32Array(EAR_BANDS), tops: new Float32Array(EAR_BANDS).fill(-200), feet: new Float32Array(EAR_BANDS).fill(200), past: [], flux: [], loud: [],
                          bass: 0, mid: 0, high: 0, level: 0, hit: 0, hits: 0, struck: -1, slow: 0, swell: 0, heard: false, last: 0 });
const ear = { ...earFresh(), stream: null, context: null, node: null, data: null, opening: false, silent: 0, mics: [], dead: new Set(), alive: 0 };

const mean = a => a.reduce((s, v) => s + v, 0) / (a.length || 1);
const spread = a => { const m = mean(a); return Math.sqrt(mean(a.map(v => (v - m) ** 2))); };

// Band b's edges in hertz: evenly spaced to the ear, from 45 Hz to 11 kHz
const bandHz = b => 45 * (11000 / 45) ** (b / EAR_BANDS);

// One look at the sound: db is the loudness of each slice of hz hertz, now is in seconds. Each band is measured
// between its own recent quietest and loudest, so quiet rooms and thin microphones move as much as loud ones and a
// band with nothing in it but hiss stays low. A hit is the bands
// (the bass counting double) jumping together, well past how much they usually jump.
function hearSound(s, db, hz, now) {
  const dt = Math.min(.1, Math.max(.001, now - (s.last || now - .016)));
  s.last = now;
  let sum = 0;
  const next = new Float32Array(EAR_BANDS);
  for (let b = 0; b < EAR_BANDS; b++) {
    const from = Math.max(1, Math.round(bandHz(b) / hz)), to = Math.max(from + 1, Math.round(bandHz(b + 1) / hz));
    let power = 0;
    for (let i = from; i < to; i++) power += 10 ** (Math.max(-160, db[i]) / 10);
    const loud = 10 * Math.log10(power / (to - from) + 1e-16);
    sum += loud;
    s.tops[b] = Math.max(s.tops[b] - 1.2 * dt, loud);
    s.feet[b] = Math.max(s.tops[b] - EAR_RANGE[1], Math.min(s.feet[b] + .5 * dt, loud));
    next[b] = Math.max(0, Math.min(1, (loud - s.feet[b]) / Math.max(EAR_RANGE[0], s.tops[b] - s.feet[b])));
  }
  // music or not: its loudness keeps moving, where a quiet room's hum stays put
  const loud = sum / EAR_BANDS;
  s.loud.push([now, loud]);
  while (s.loud[0][0] < now - 3) s.loud.shift();
  const steps = [];                                               // the last three seconds in tenths
  for (const [at, v] of s.loud) { const k = Math.floor(at * 10); if (steps.at(-1)?.k === k) steps.at(-1).v.push(v); else steps.push({ k, v: [v] }); }
  const moves = spread(steps.map(x => mean(x.v)));
  s.heard = now - s.loud[0][0] > .8 && s.loud.some(x => x[1] > -115) && moves > (s.heard ? .7 : 1.1);

  // the jump since about 40 ms ago
  s.past.push([now, next]);
  while (s.past.length > 2 && s.past[1][0] <= now - .04) s.past.shift();
  const before = s.past[0][1];
  let flux = 0;                                                    // the smallest jumps are only the hiss
  for (let b = 0; b < EAR_BANDS; b++) flux += Math.max(0, next[b] - before[b] - .14) * (b < 9 ? 2 : 1);
  const usual = s.flux.map(x => x[1]), most = Math.max(...usual, 1), bar = Math.min(most * .45, mean(usual) + 1.5 * spread(usual));
  s.hit *= Math.exp(-dt * 6);
  const rising = flux > (s.flux.at(-1)?.[1] ?? 0);
  if (s.heard && rising && flux > Math.max(1, bar) && now - s.struck > .16) {
    s.struck = now;
    s.hits++;
    s.hit = Math.max(s.hit, Math.min(1, .35 + .65 * flux / most));
  }
  s.flux.push([now, flux]);
  while (s.flux[0][0] < now - 2) s.flux.shift();

  // quick to rise, slower to fall, so it reads as movement and not flicker
  for (let b = 0; b < EAR_BANDS; b++) s.bands[b] += (next[b] - s.bands[b]) * (1 - Math.exp(-dt / (next[b] > s.bands[b] ? .012 : .11)));
  const part = (from, to) => mean([...s.bands.subarray(from, to)]);
  s.bass = part(0, 9); s.mid = part(9, 22); s.high = part(22, 32);
  s.level = s.bass * .45 + s.mid * .35 + s.high * .2;
  // the song opening up: louder over the last second or two than it has been
  s.slow += (loud - s.slow) * (s.slow ? 1 - Math.exp(-dt / 14) : 1);
  s.swell += (Math.max(0, Math.min(1, (loud - s.slow) / 8)) - s.swell) * (1 - Math.exp(-dt / 1.4));
  return s;
}

// ---------- the microphone ----------

const earWanted = () => localStorage.getItem("volyme.listen") === "on";
const earChosen = () => localStorage.getItem("volyme.listen") !== null;
const earCan = () => Boolean(navigator.mediaDevices?.getUserMedia);

// As the sound is, not tidied up for a call: voice processing would take the music out, and turn other apps down
const EAR_ASK = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };

// The microphones worth trying, best first: this computer's own, then the one the system uses, then the rest. Opening
// a headset's would drop its music to call quality, and a phone's wakes the phone, so those are left alone.
const EAR_LEAVE = /iphone|ipad|airpods|headset|headphone|earbud|buds|beats/i;
function earMics(all, used) {
  const own = all.filter(d => /built-?in|macbook|internal|imac|studio display/i.test(d.label));
  return [...new Set([...own, ...all.filter(d => d.deviceId === used), ...all])].filter(d => !EAR_LEAVE.test(d.label)).map(d => d.deviceId);
}

// The best of them not found dead. Their names only show once one is open, so the system's is opened first.
async function earStream() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: EAR_ASK });
  const track = stream.getAudioTracks()[0], used = track.getSettings().deviceId;
  const all = await navigator.mediaDevices.enumerateDevices().catch(() => []);
  ear.mics = earMics(all.filter(d => d.kind === "audioinput"), used);
  const best = ear.mics.find(id => !ear.dead.has(id)) ?? used;
  if (best === used) return stream;
  track.stop();
  return navigator.mediaDevices.getUserMedia({ audio: { ...EAR_ASK, deviceId: { exact: best } } });
}

// A room is never perfectly silent, so a microphone that gives nothing at all is switched off: a laptop's own is, with
// its lid closed. After a moment of that, on to the next.
const EAR_DEAD_MS = 2500;
function earAlive(now) {
  if (ear.context.state !== "running" || ear.data.some(v => v > -130)) ear.alive = now;
  const id = ear.stream.getAudioTracks()[0].getSettings().deviceId;
  if (now - ear.alive < EAR_DEAD_MS || ear.dead.has(id)) return;
  ear.dead.add(id);
  if (ear.mics.some(m => !ear.dead.has(m))) { closeEar(); openEar(); } else renderEar();
}
if (earCan()) navigator.mediaDevices.addEventListener?.("devicechange", () => ear.dead.clear());

async function openEar() {
  if (ear.stream || ear.opening) return;
  ear.opening = true;
  try {
    const stream = await earStream();
    if (!earWanted()) { stream.getTracks().forEach(t => t.stop()); return; }
    const context = ear.context || new AudioContext({ latencyHint: "interactive" });
    context.resume().catch(() => {});                              // not waited for: some web views hold it until a click
    const node = context.createAnalyser(), quiet = context.createGain();
    node.fftSize = EAR_FFT; node.smoothingTimeConstant = 0;
    quiet.gain.value = 0;                                          // pulled along by the output, and never heard from it
    context.createMediaStreamSource(stream).connect(node).connect(quiet).connect(context.destination);
    stream.getAudioTracks()[0].onended = closeEar;
    Object.assign(ear, earFresh(), { stream, context, node, data: new Float32Array(node.frequencyBinCount), alive: performance.now() });
    requestAnimationFrame(tickEar);
  } catch (e) {
    complain(e.name === "NotAllowedError" ? "Your computer isn't letting Volyme use the microphone. You can allow it in the system's privacy settings." : "No microphone was found.");
    localStorage.setItem("volyme.listen", "off");
  } finally {
    ear.opening = false;
    renderEar();
  }
}

function closeEar() {
  if (!ear.stream) return;
  ear.stream.getTracks().forEach(t => { t.onended = null; t.stop(); });
  ear.node.disconnect();
  ear.context.suspend().catch(() => {});
  Object.assign(ear, earFresh(), { stream: null, node: null });
  renderEar();
}

function tickEar(now) {
  if (!ear.node) return;
  requestAnimationFrame(tickEar);
  ear.node.getFloatFrequencyData(ear.data);
  const heard = ear.heard;
  hearSound(ear, ear.data, ear.context.sampleRate / EAR_FFT, now / 1000);
  if (ear.heard !== heard) renderEar();
  earAlive(now);
}

// Open while there is music to hear and something on screen to move, and closed a little after there isn't
function earFollows() {
  const g = current(), onShow = vu.staged || (auraStrength && !$("stage").hidden);
  const needed = earWanted() && g && playing(g) && !g.rooms.every(r => r.muted) && !document.hidden && onShow;
  if (needed) { ear.silent = 0; openEar(); return; }
  if (!ear.stream) return;
  if (!earWanted() || document.hidden) { closeEar(); return; }
  ear.silent ||= Date.now();
  if (Date.now() - ear.silent > 15000) closeEar();
}
document.addEventListener("visibilitychange", earFollows);
for (const kind of ["pointerdown", "keydown"]) addEventListener(kind, () => { if (ear.stream && ear.context.state !== "running") ear.context.resume().catch(() => {}); });

function setEar(on) {
  localStorage.setItem("volyme.listen", on ? "on" : "off");
  earFollows();
  renderEar();
}

function renderEar() {
  const top = $("ear-toggle"), on = earWanted();
  top.hidden = !earCan();
  top.setAttribute("aria-pressed", String(on));
  top.dataset.tip = on ? "Microphone on: moving with the music" : "Microphone off";
  top.querySelector("use").setAttribute("href", on ? "#i-mic" : "#i-mic-off");
  for (const b of document.querySelectorAll("#ear-on button")) b.setAttribute("aria-checked", String((b.dataset.on === "1") === on));
  const track = ear.stream?.getAudioTracks()[0], through = track?.label || "the microphone";
  $("ear-now").textContent = !track ? "" : ear.heard ? `Hearing the music through ${through}.`
    : ear.dead.has(track.getSettings().deviceId) ? `No sound is coming from ${through}. With a laptop's lid closed its own microphone is off.` : `Listening through ${through}. No music heard yet.`;
  $("ear-set").hidden = !earCan();
  $("show-ear").hidden = !earCan() || earChosen();
}
for (const b of document.querySelectorAll("#ear-on button")) b.onclick = () => setEar(b.dataset.on === "1");
$("ear-toggle").onclick = () => setEar(!earWanted());
$("show-ear-yes").onclick = () => setEar(true);
$("show-ear-no").onclick = () => setEar(false);
renderEar();
