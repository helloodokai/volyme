/* The aura: the cover breathes. Soft shapes in the song's colours swell out from behind the cover on each beat,
   lean towards the louder channel, and send ripples out on the strong beats. Sonos never shares the sound
   itself, so this is an impression, not a measurement: it moves to the song's tempo (Deezer's BPM, else the
   card's tempo score), its energy and danceability from the sound card, and the room's volume. It keeps time
   with the song's own clock, and each song gets a groove of its own: its hits, swing, and sections that rise,
   build and fall away at the end. It settles into
   a faint still glow when nothing plays or the room is muted. */

const vu = { key: "", bpm: 100, energy: 5, dance: 5, colour: "", needles: [0, 0], walk: [0, 0], last: 0, beat: 0, ripples: [], groove: null, grooveKey: "", staged: false };   // staged: the show (show.js) is up, in place of the glow

// a felt pulse between 70 and 140: Deezer often gives double or half
function feltBpm(bpm) {
  let b = bpm > 0 ? bpm : 100;
  while (b > 140) b /= 2;
  while (b < 70) b *= 2;
  return b;
}

async function vuTrack(t) {
  const key = `${t.title}\n${t.artist}`;
  if (key === vu.key) return;
  vu.key = key;
  Object.assign(vu, { bpm: 100, energy: 5, dance: 5, colour: "" });
  if (!t.title) return;
  let text = await vow.kept_card(t.title, t.artist).catch(() => "");
  if (text && !text.includes('"facts"')) text = await vow.card_facts(t.title, t.artist).catch(() => text);
  if (key !== vu.key || !text) return;
  try {
    const k = JSON.parse(text);
    const s = k.scores || {};
    vu.energy = s.energy ?? 5;
    vu.dance = s.dance ?? 5;
    vu.colour = readable(k.colour) || "";
    vu.bpm = feltBpm(k.facts && k.facts.bpm ? k.facts.bpm : 60 + 8 * (s.tempo ?? 5));
  } catch (_) {}
}

// Each song gets its own groove, dealt from its title and artist so it is the same every time it plays: a
// 16-step pattern of kicks, snares and hats (four on the floor when it is danceable, a backbeat otherwise,
// half time when it is slow and heavy), a swing, and how its sections rise and fall.
function hashOf(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}
function dealer(seed) {
  let x = seed || 1;
  return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) / 4294967296; };
}
function grooveFor(key, energy, dance, bpm) {
  const rnd = dealer(hashOf(key));
  const steps = Array.from({ length: 16 }, () => ({ hit: 0, pan: 0 }));
  const add = (i, v, pan) => { steps[i].hit = Math.max(steps[i].hit, v); steps[i].pan += pan * v; };
  const halfTime = bpm < 92 && energy >= 6 && rnd() < 0.6;
  if (dance >= 6) for (const i of [0, 4, 8, 12]) add(i, 1, 0);           // four on the floor
  else { add(0, 1, 0); add(rnd() < 0.5 ? 10 : 8, 0.85, 0); if (rnd() < 0.4) add(7, 0.6, 0); }
  for (const i of halfTime ? [8] : [4, 12]) add(i, 0.9, -0.5);           // the snare, a little to the left
  const hats = energy >= 7 ? 1 : energy >= 4 ? 2 : 4;                    // busier when it has more energy
  for (let i = hats === 1 ? 1 : 2; i < 16; i += hats) add(i, 0.35 + rnd() * 0.2, i % 4 < 2 ? 0.4 : -0.2);
  for (let i = 0; i < 16; i++) if (!steps[i].hit && rnd() < 0.12 + dance * 0.015) add(i, 0.25 + rnd() * 0.2, rnd() - 0.5);   // ghost notes
  const shape = Array.from({ length: 16 }, () => rnd());                // how each 8-bar section sits
  return { steps, swing: dance >= 5 ? 0.04 + rnd() * 0.12 : rnd() * 0.05, shape, sway: 0.6 + rnd() * 0.8, intro: 1 + Math.floor(rnd() * 2) };
}

// Where in the song we are, in beats: from the song's own clock when it has one, so the pulse starts with the
// song and stops with it, else (radio) from the wall clock.
function beatsNow(g, now) {
  const t = g.track.duration && typeof clock === "object"
    ? clock.pos + (Date.now() - clock.at) / 1000
    : now / 1000;
  return { beats: Math.max(0, t) * vu.bpm / 60, secs: t };
}

// how loud this 8-bar section is, 0.55 to 1.1: quieter in the first sections, a lift into each new one, the
// song's own rises and falls in between, and a fade over the last fifteen seconds
function sectionLevel(gv, beats, secs, duration) {
  const section = Math.floor(beats / 32);
  const into = (beats % 32) / 32;
  let level = section < gv.intro ? 0.6 + 0.1 * section : 0.72 + 0.38 * gv.shape[section % 16];
  if (into > 0.875) level += 0.12 * (into - 0.875) / 0.125;              // the build in the last bar
  if (duration && secs > duration - 15) level *= Math.max(0.3, (duration - secs) / 15);
  return level;
}

// where each needle wants to be now, 0 (rest) to 1 (full scale)
function vuTargets(now) {
  const g = current();
  if (!g || !playing(g) || g.rooms.every(r => r.muted)) return [0, 0];
  vuTrack(g.track);
  const gk = `${vu.key}|${vu.bpm}|${vu.energy}|${vu.dance}`;
  if (vu.grooveKey !== gk) { vu.grooveKey = gk; vu.groove = grooveFor(vu.key, vu.energy, vu.dance, vu.bpm); }
  const gv = vu.groove;
  const { beats, secs } = beatsNow(g, now);
  // the step we are on, with the off-beats pushed late by the swing
  const sixteenth = beats * 4;
  let hit = 0, pan = 0;
  for (const back of [0, 1, 2]) {                                         // a hit rings on for a moment
    const n = Math.floor(sixteenth) - back;
    if (n < 0) continue;
    const step = gv.steps[n % 16];
    if (!step.hit) continue;
    const at = n + (n % 2 ? gv.swing * 2 : 0);
    const since = (sixteenth - at) / 4;                                   // in beats
    if (since < 0) continue;
    const jitter = 0.85 + 0.3 * dealer(hashOf(`${n}${vu.key}`))();       // no two hits quite alike
    const ring = step.hit * jitter * Math.exp(-since * (step.hit > 0.8 ? 6 : 10));
    hit += ring; pan += step.pan * ring / step.hit;
  }
  if (Math.floor(beats / 4) % 8 === 7 && Math.floor(sixteenth) % 16 >= 8) hit += 0.25 * ((sixteenth % 16) - 8) / 8;   // a fill into the next section
  const section = sectionLevel(gv, beats, secs, g.track.duration);
  const gain = 0.3 + 0.7 * Math.sqrt(g.volume / 100);
  const body = 0.22 + 0.04 * vu.energy;                                   // the sustained sound under the hits
  return [0, 1].map(i => {
    vu.walk[i] = Math.max(-0.1, Math.min(0.1, vu.walk[i] + (Math.random() - 0.5) * 0.025));
    const side = i ? pan : -pan;
    const sway = 0.05 * gv.sway * Math.sin(beats * Math.PI / 8 + i * 1.3); // a slow lean across two bars
    const level = (body + (0.32 + 0.03 * vu.energy) * hit * (1 + 0.35 * side) + sway + vu.walk[i]) * section;
    return Math.max(0, Math.min(1.05, level * gain));
  });
}

// the shape's edge at an angle: a circle bent by a few slow waves, pushed out by the beat
function auraRadius(a, base, swell, t, seed, lean) {
  const waves = Math.sin(a * 3 + t * 0.7 + seed) * 0.05 + Math.sin(a * 5 - t * 1.1 + seed * 2) * 0.03 * (1 + swell)
              + Math.sin(a * 2 + t * 0.4 + seed * 3) * 0.04;
  return base * (1 + waves * 0.7 + swell * 0.18 + lean * Math.cos(a) * 0.08);
}

// How strong the aura is, from Settings: 0 (off) to 1
let auraStrength = 0.6;
function showAuraStrength() {
  $("aura-strength").value = Math.round(auraStrength * 100);
  $("aura-strength-n").textContent = auraStrength ? `${Math.round(auraStrength * 100)}` : "Off";
  fill($("aura-strength"));
  $("aura").hidden = !auraStrength;
}
vow.aura_strength().then(n => { auraStrength = n / 100; showAuraStrength(); }).catch(() => {});
$("aura-strength").oninput = () => {
  auraStrength = Number($("aura-strength").value) / 100;
  showAuraStrength();
  vow.set_aura_strength(Math.round(auraStrength * 100)).catch(() => {});
};

// The canvas covers the whole window behind everything (see .aura), and the glow is centred on the cover. Its
// shapes, blur and all, are kept inside the window, so nothing is ever cut off at an edge. It is drawn at half
// size and blurred by the canvas's own CSS filter, which every web view draws (a canvas context's filter is not
// drawn everywhere). Strength 60 is the glow as first designed; 100 is stronger.
const AURA_SCALE = 0.5;

// A colour the glow can wear: any CSS colour made mid-dark and fairly rich, so the glow tints the page and
// never washes it out to white behind the type. A colour with almost no hue (a grey cover) gives a quiet slate.
const tints = new Map();
function auraTint(colour) {
  if (tints.has(colour)) return tints.get(colour);
  const probe = document.createElement("canvas").getContext("2d");
  probe.fillStyle = "#000"; probe.fillStyle = colour;
  const hex = probe.fillStyle;                                             // always #rrggbb (or rgba for alpha)
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  let out = "hsl(225 14% 42%)";
  if (m) {
    const [r, g, b] = m.slice(1).map(v => parseInt(v, 16) / 255);
    const hi = Math.max(r, g, b), lo = Math.min(r, g, b), l = (hi + lo) / 2, d = hi - lo;
    const sat = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
    if (sat > 0.12) {
      let h = hi === r ? ((g - b) / d) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h = Math.round(h * 60 + 360) % 360;
      out = `hsl(${h} ${Math.round(Math.min(Math.max(sat, .45), .7) * 100)}% ${Math.round(Math.min(Math.max(l, .36), .5) * 100)}%)`;
    }
  }
  tints.set(colour, out);
  return out;
}
function drawAura(canvas, needles, t) {
  const box = canvas.getBoundingClientRect();
  const cover = canvas.parentElement.getBoundingClientRect();
  const w = Math.round(box.width * AURA_SCALE), h = Math.round(box.height * AURA_SCALE);
  if (!w || !h) return;
  const size = Math.min(cover.width, cover.height) * AURA_SCALE;        // the cover, in canvas pixels
  const blur = Math.round(size * 0.09);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w; canvas.height = h;
    canvas.style.filter = `blur(${Math.round(blur / AURA_SCALE)}px)`;
  }
  const c = canvas.getContext("2d");
  c.clearRect(0, 0, w, h);
  if (!auraStrength) return;
  const power = auraStrength / 0.6;
  const css = getComputedStyle(document.documentElement);
  const accent = css.getPropertyValue("--accent").trim() || "#fff";
  const colours = [vu.colour || accent, accent, vu.colour || accent].map(auraTint);
  const level = (needles[0] + needles[1]) / 2, lean = needles[1] - needles[0];
  const cx = (cover.left + cover.width / 2 - box.left) * AURA_SCALE, cy = (cover.top + cover.height / 2 - box.top) * AURA_SCALE;
  const base = size * 0.8;                                               // well past the cover's corners
  // the furthest it may reach at angle a, blur and all: up to the window's edge in that direction, so it is big
  // where there is space and gives way where the cover is near an edge
  const margin = blur * 2.5;
  const room = a => {
    const dx = Math.cos(a), dy = Math.sin(a);
    const tx = dx > 1e-6 ? (w - cx) / dx : dx < -1e-6 ? cx / -dx : Infinity;
    const ty = dy > 1e-6 ? (h - cy) / dy : dy < -1e-6 ? cy / -dy : Infinity;
    return Math.max(0, Math.min(tx, ty) - margin);
  };
  colours.forEach((colour, k) => {
    c.beginPath();
    for (let i = 0; i <= 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      const r = Math.min(room(a), auraRadius(a, base * (1 + k * 0.06), level * (1 - k * 0.25), t + k * 1.7, k * 2.3, lean));
      const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
      if (i) c.lineTo(x, y); else c.moveTo(x, y);
    }
    c.globalAlpha = Math.min(.6, (0.15 + level * 0.3 - k * 0.03) * power);
    c.fillStyle = colour;
    c.fill();
  });
  for (const r of vu.ripples) {
    const age = (t - r.born) / 1.6;
    c.beginPath();
    for (let i = 0; i <= 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      const rr = Math.min(room(a), auraRadius(a, base * (1 + age * 0.35), 0, r.born, r.seed, 0));
      const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
      if (i) c.lineTo(x, y); else c.moveTo(x, y);
    }
    c.globalAlpha = Math.max(0, Math.min(1, (1 - age) * (1 - age) * 0.5 * r.strength * power));
    c.strokeStyle = colours[0];
    c.lineWidth = 1.5;
    c.stroke();
  }
  c.globalAlpha = 1;
}

const stillVu = matchMedia("(prefers-reduced-motion: reduce)");
function tickVu(now) {
  requestAnimationFrame(tickVu);
  const canvas = $("aura");
  if (!canvas || (!auraStrength && !vu.staged) || document.hidden || now - vu.last < 33) return;   // about 30 frames a second is plenty
  const dt = Math.min(0.1, (now - (vu.last || now)) / 1000);
  vu.last = now;
  const t = now / 1000;
  const targets = vuTargets(stillVu.matches ? 0 : now);
  vu.needles = vu.needles.map((n, i) => {
    const want = stillVu.matches && targets[i] ? 0.4 : targets[i];
    return n + (want - n) * (1 - Math.exp(-dt / (want > n ? 0.07 : 0.28)));   // quick to swell, slow to settle
  });
  // a ripple on the first beat of each bar when it is loud, and a bigger one as each new section comes in
  const g = current();
  const beat = g ? Math.floor(beatsNow(g, now).beats) : 0;
  if (beat !== vu.beat) {
    vu.beat = beat;
    const level = (vu.needles[0] + vu.needles[1]) / 2;
    const section = beat % 32 === 0, bar = beat % 4 === 0;
    if (!stillVu.matches && (section ? level > 0.2 : bar && level > 0.45))
      vu.ripples.push({ born: t, seed: Math.random() * 6, strength: Math.min(1, level * (section ? 1.8 : 1.1)) });
  }
  vu.ripples = vu.ripples.filter(r => t - r.born < 1.6);
  if (!vu.staged) drawAura(canvas, vu.needles, stillVu.matches ? 0 : t);
}
requestAnimationFrame(tickVu);
