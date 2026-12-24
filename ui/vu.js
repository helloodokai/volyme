/* The aura: the cover breathes. Soft shapes in the song's colours swell out from behind the cover with the sound
   ear.js hears in the room, lean towards the bass or the treble, and send a ripple out on each strong hit. Where it
   can't hear the music it does not pretend to: it sways slowly at the song's own tempo (Deezer's BPM, else the
   card's tempo score), with its energy and the room's volume. It settles into a faint still glow when nothing plays
   or the room is muted. */

const vu = { key: "", bpm: 100, energy: 5, colour: "", needles: [0, 0], last: 0, hits: 0, ripples: [], staged: false };   // staged: the show (show.js) is up, in place of the glow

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
  Object.assign(vu, { bpm: 100, energy: 5, colour: "" });
  if (!t.title) return;
  let text = await vow.kept_card(t.title, t.artist).catch(() => "");
  if (text && !text.includes('"facts"')) text = await vow.card_facts(t.title, t.artist).catch(() => text);
  if (key !== vu.key || !text) return;
  try {
    const k = JSON.parse(text);
    const s = k.scores || {};
    vu.energy = s.energy ?? 5;
    vu.colour = readable(k.colour) || "";
    vu.bpm = feltBpm(k.facts && k.facts.bpm ? k.facts.bpm : 60 + 8 * (s.tempo ?? 5));
  } catch (_) {}
}

// The same numbers for the same text every time
function hashOf(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}
function dealer(seed) {
  let x = seed || 1;
  return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) / 4294967296; };
}

// Where in the song we are, in beats: from the song's own clock when it has one, else (radio) from
// the wall clock.
function beatsNow(g, now) {
  const t = g.track.duration && typeof clock === "object"
    ? clock.pos + (Date.now() - clock.at) / 1000
    : now / 1000;
  return { beats: Math.max(0, t) * vu.bpm / 60, secs: t };
}

// where each needle wants to be now, 0 (rest) to 1 (full scale): the bass on one side and the treble on the other
function vuTargets(now) {
  const g = current();
  if (!g || !playing(g) || g.rooms.every(r => r.muted)) return [0, 0];
  vuTrack(g.track);
  if (ear.heard) return [ear.bass, ear.high].map(side => Math.min(1.05, .1 + ear.level * .55 + side * .3 + ear.hit * .3));
  const { beats, secs } = beatsNow(g, now), { duration } = g.track;
  const edge = duration ? Math.min(1, .5 + secs / 12, Math.max(.3, (duration - secs) / 15)) : 1;      // in at the start, away at the end
  return [0, 1].map(i => (.3 + .03 * vu.energy + .09 * Math.sin(beats * Math.PI / 8 + i * 1.3)) * edge * (.3 + .7 * Math.sqrt(g.volume / 100)));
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
    return n + (want - n) * (1 - Math.exp(-dt / (ear.heard ? (want > n ? .03 : .16) : .5)));   // quick to swell, slow to settle, and slower still when only swaying
  });
  // a ripple on each strong hit
  if (ear.hits !== vu.hits) {
    vu.hits = ear.hits;
    if (!stillVu.matches && ear.hit > .7 && t - (vu.ripples.at(-1)?.born ?? 0) > .3) vu.ripples.push({ born: t, seed: Math.random() * 6, strength: ear.hit });
  }
  vu.ripples = vu.ripples.filter(r => t - r.born < 1.6);
  if (!vu.staged) drawAura(canvas, vu.needles, stillVu.matches ? 0 : t);
}
requestAnimationFrame(tickVu);
