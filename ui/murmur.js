/* The murmuration: Odokai's mark, drawn in dots, round the cover. At rest the dots sit in the mark's ring, with
   its accent arc in the page's accent, and the ring answers the music like a bank of meter segments. Every
   eight bars or so of a playing song the dots lift out of their seats as one flock, wheel round the cover as a
   bent band, and settle back; a new song gathers them in from the flock. The flight is Odokai's own (murmur.ts
   in its front end), moved from the centre of a box to an orbit round the cover. It draws on its own canvas,
   sharp, over the blurred aura and behind the cover, never past the window's edge, and goes with the aura's
   strength: off is off. */

const MARK = { from: 274, sweep: 42.5, gap: 3.5 };   // the accent arc and its hairline breaks, in degrees from east
const FLOCK_DOTS = 300;
const FLOCK_ARRIVE_S = 2.4;
const FLOCK_TURN = Math.PI * 2;
const flock = { seats: [], loose: 0, key: "", born: 0, last: 0 };

// a number in 0..1 from an index alone: the same mark every time, but no visible pattern
function hush(i) { const v = Math.sin(i * 12.9898) * 43758.5453; return v - Math.floor(v); }
function ease01(x) { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); }

// the ring's seats, in units of the ring's radius: evenly round, each at its own depth across the stroke,
// minus the two breaks either side of the accent
for (let i = 0; i < FLOCK_DOTS; i++) {
  const deg = (i / FLOCK_DOTS) * 360;
  const past = ((deg - MARK.from) % 360 + 360) % 360;
  if (past > MARK.sweep && (past <= MARK.sweep + MARK.gap || past >= 360 - MARK.gap)) continue;
  flock.seats.push({ angle: deg * Math.PI / 180, depth: hush(i + 3) - 0.5, accent: past <= MARK.sweep });
}

// where dot i flies in the flock at time t: a bent band that rolls along an orbit round the cover
function flockAt(i, t) {
  const along = (hush(i * 1.7 + 5) - 0.5) * 1.6;
  const offset = hush(i * 1.7 + 5) - 0.5;
  const thick = 0.3 * (1 - Math.abs(offset) * 1.5);
  const across = (hush(i * 2.3 + 11) - 0.5) * thick + 0.14 * Math.sin(offset * 5 + t * 0.9);
  const orbit = 1.32 + 0.1 * Math.sin(t * 0.31);
  const turn = t * 0.22 + 0.5 * Math.sin(t * 0.13) + along / orbit;
  const r = orbit + across + 0.02 * Math.sin(t * 2.1 + i);
  return { x: Math.cos(turn) * r, y: Math.sin(turn) * r };
}

// each dot leaves and lands at its own moment, so the flock peels away from the ring
function ownLoose(i, loose) { return ease01(loose * 1.5 - hush(i + 41) * 0.5); }

// one part of the ring's meter, 0..1: the bass at its foot, up both sides to the treble at the top. Where ear.js
// hears no music, a slow swell goes round instead.
function bandLevel(angle, t) {
  const up = Math.abs(((angle - Math.PI / 2) / Math.PI + 3) % 2 - 1);   // 0 at the top, 1 at the foot
  if (ear.heard) return ear.bands[Math.min(EAR_BANDS - 1, Math.floor((1 - up) * EAR_BANDS))];
  return .4 + .3 * Math.sin(angle * 2 + t * vu.bpm / 60 * Math.PI / 4);
}

// how far into the flock the dots should be now: a lift every 32 beats while a song plays, more for an energetic one
function flockWant(t, level) {
  const g = current();
  if (stillVu.matches || !g || !playing(g) || level < 0.15) return 0;
  const phase = (t * vu.bpm / 60) / 32;
  return ease01((-Math.cos(phase * FLOCK_TURN) - 0.3) / 0.7) * (0.6 + 0.04 * vu.energy);
}

function drawFlock(now) {
  requestAnimationFrame(drawFlock);
  const canvas = $("flock");
  if (!canvas || vu.staged || document.hidden || now - flock.last < 33) return;
  const dt = Math.min(0.1, (now - (flock.last || now)) / 1000);
  flock.last = now;
  const c = canvas.getContext("2d");
  const dpr = devicePixelRatio || 1, w = Math.round(innerWidth * dpr), h = Math.round(innerHeight * dpr);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  c.clearRect(0, 0, w, h);
  const cover = $("art").getBoundingClientRect();
  if (!auraStrength || !cover.width || $("stage").hidden) return;
  const t = stillVu.matches ? 0 : now / 1000;
  const level = (vu.needles[0] + vu.needles[1]) / 2;

  // a new song: the dots gather into the ring from the flock
  if (vu.key !== flock.key) { flock.key = vu.key; flock.loose = 1; flock.born = t; }
  const want = flockWant(t, level);
  flock.loose += (want - flock.loose) * (1 - Math.exp(-dt / (flock.loose > want ? FLOCK_ARRIVE_S / 3 : 1.2)));

  // the ring clears the cover's corners and fits the window; a flying dot fades out as it nears the window's
  // edge, so nothing is ever cut off
  const cx = (cover.left + cover.width / 2) * dpr, cy = (cover.top + cover.height / 2) * dpr;
  const edge = 8 * dpr, fadeOut = 40 * dpr;
  const ring = Math.max(cover.width * 0.53 * dpr, Math.min(cover.width * 0.74 * dpr, Math.min(cx, cy, w - cx, h - cy) - edge));
  const room = (dx, dy) => {
    const tx = dx > 1e-6 ? (w - cx - edge) / dx : dx < -1e-6 ? (cx - edge) / -dx : Infinity;
    const ty = dy > 1e-6 ? (h - cy - edge) / dy : dy < -1e-6 ? (cy - edge) / -dy : Infinity;
    return Math.max(0, Math.min(tx, ty));
  };
  const dot = Math.max(0.9 * dpr, cover.width * dpr / 300);
  const power = Math.min(1.4, auraStrength / 0.6);
  const css = getComputedStyle(document.documentElement);
  const accent = css.getPropertyValue("--accent").trim() || "#fff";
  const on = `rgb(${css.getPropertyValue("--on").trim() || "255, 255, 255"})`;
  const breath = 1 + Math.sin(t * 0.2 * FLOCK_TURN) * 0.012;
  // the words, controls and the row of icons stay clear: a dot fades out as it passes behind them
  const keepClear = [".now .info", ".top"].map(q => document.querySelector(q)).filter(Boolean).map(e => e.getBoundingClientRect());
  const soft = 28 * dpr;
  const clear = (x, y) => Math.min(1, ...keepClear.map(r => {
    const dx = Math.max(r.left * dpr - x, 0, x - r.right * dpr), dy = Math.max(r.top * dpr - y, 0, y - r.bottom * dpr);
    return Math.hypot(dx, dy) / soft;
  }));

  for (const [colour, accentDots] of [[on, false], [accent, true]]) {
    c.fillStyle = colour;
    flock.seats.forEach((s, i) => {
      if (s.accent !== accentDots) return;
      const meter = stillVu.matches ? 0 : (ear.heard ? 1 : level) * bandLevel(s.angle, t);
      const sr = (1 + s.depth * 0.09 + meter * (ear.heard ? .2 : .06)) * breath;
      let x = Math.cos(s.angle) * sr, y = Math.sin(s.angle) * sr;
      const own = ownLoose(i, flock.loose);
      if (own > 0) { const f = flockAt(i, t), push = 1 + ear.hit * .07 * hush(i + 9); f.x *= push; f.y *= push; x += (f.x - x) * own; y += (f.y - y) * own; }
      const alpha = Math.min(1, ((s.accent ? 0.75 : 0.32) + meter * 0.45) * (1 - own * 0.25) * power);
      const px = x * ring, py = y * ring;
      const far = Math.hypot(px, py), most = far ? room(px / far, py / far) : Infinity;
      const near = Math.min(1, (most - far) / fadeOut, clear(cx + px, cy + py));
      if (near <= 0) return;
      c.globalAlpha = alpha * near;
      c.beginPath();
      c.arc(cx + px, cy + py, dot * (1 - own * 0.25) * (1 + meter * 0.5), 0, FLOCK_TURN);
      c.fill();
    });
  }
  c.globalAlpha = 1;
}
requestAnimationFrame(drawFlock);
