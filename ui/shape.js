/* Shape an evening: a line from now until it ends, energy up and the clock across. Say how it should go and your
   model draws it (eve.vow); drag its points to change it. Your own songs sit along the line as it will play them,
   from the mood map's places; every third is new to you, named by the model when the evening gets near it. It is
   fed to the room a few songs at a time, so bending the line while it plays changes everything still to come.
   Uses moodmap.js's places and picks, radio.js's queue helpers and ready.js's clock. */

const SONG_MIN = 3.5;              // about how long a song is
const HELPING = 9;                 // songs sent at a time
const PLAIN_SHAPES = {
  "Wind down": [[0, 6, 6], [.35, 5, 5], [.7, 3, 4], [1, 1, 3]],
  "Build up": [[0, 2, 4], [.4, 4, 5], [.75, 7, 7], [1, 9, 8]],
  "A lift in the middle": [[0, 3, 4], [.5, 7, 7], [1, 3, 4]],
};
const eve = { name: "", minutes: 120, turns: [], stream: 0, by: "", said: "", mixNew: true,
                on: false, group: "", begun: 0, sent: [], feeding: false, checked: 0, strays: 0, song: "", bend: 0 };

const clockAt = min => new Date((eve.on ? eve.begun : Date.now()) + min * 60000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
const gone = () => eve.on ? Math.min(eve.minutes, (Date.now() - eve.begun) / 60000) : 0;      // minutes into it

// How it should feel at a minute: easing from one point to the next, never past either
function feelAt(min) {
  const t = eve.turns, i = Math.max(1, t.findIndex(x => x.at >= min)), a = t[i - 1], b = t[i] || a;
  const k = ease01((min - a.at) / Math.max(1, b.at - a.at));
  return { e: a.energy + (b.energy - a.energy) * k, b: a.brightness + (b.brightness - a.brightness) * k };
}
const turnAt = min => [...eve.turns].reverse().find(t => t.at <= min + .01) || eve.turns[0];

function takeShape(s) {
  Object.assign(eve, { name: s.name, minutes: s.minutes, turns: s.turns.map(t => ({ ...t })) });
}
const plainShape = name => ({ name, minutes: eve.minutes, turns: PLAIN_SHAPES[name].map(([k, energy, brightness]) => ({ at: Math.round(k * eve.minutes), energy, brightness, label: "" })) });

// ---------- the songs along it ----------

// Yours from a minute on, one every SONG_MIN: the closest unused song to the line there, not by the artist just
// before when another is nearly as close; a slot kept for a new song has none. Songs you turned down are left out.
function songsAlong(from) {
  const used = new Set(eve.sent.map(key)), pool = placed().filter(s => !isDisliked(s) && !used.has(key(s))), out = [];
  let last = eve.sent.at(-1)?.artist || "";
  for (let i = 0, min = from; min < eve.minutes - 1; i++, min += SONG_MIN) {
    if (eve.mixNew && i % 3 === 2) { out.push({ min, fresh: true }); continue; }
    const p = feelAt(min);
    let best = -1, cost = Infinity;
    pool.forEach((s, k) => { const c = dist(s, p) + (s.artist && s.artist === last ? 1.5 : 0); if (c < cost) { cost = c; best = k; } });
    if (best < 0) { out.push({ min, fresh: true }); continue; }
    const [s] = pool.splice(best, 1);
    last = s.artist;
    out.push({ min, title: s.title, artist: s.artist, song: s });
  }
  return out;
}

// New songs for a feel, from the model; none if it can't
async function newFor(p) {
  const near = [...placed()].sort((x, y) => dist(x, p) - dist(y, p)).slice(0, 5).map(s => `${s.title} | ${s.artist}`).join("\n");
  const s = await vow.mood_start(Math.round(p.e), Math.round(p.b), near).catch(() => ({ stream: 0 }));
  if (!s.stream) return [];
  let text = "";
  for (const until = Date.now() + 60000; Date.now() < until;) {
    const r = await streamPoll(s.stream).catch(() => ({ text: "", done: true }));
    text += r.text;
    if (r.done) break;
    await wait(300);
  }
  const had = new Set(eve.sent.map(key));
  return (await vow.mood_songs_from(text, near).catch(() => [])).filter(x => !had.has(key(x)));
}

// The next helping: your songs, with new ones from the model in the slots kept for them. Quick skips the model.
async function helping(from, count, quick) {
  const slots = songsAlong(from).slice(0, count);
  const kept = slots.filter(s => s.fresh), picks = kept.length && !quick ? await newFor(feelAt(kept[Math.floor(kept.length / 2)].min)) : [];
  return slots.map(s => s.fresh ? { ...picks.shift(), min: s.min, fresh: true } : s).filter(s => s.title);
}

// ---------- playing it ----------

const shapeGroup = () => home?.groups.find(g => g.id === eve.group);

async function startShape() {
  const g = current();
  if (!g || eve.feeding) return;
  if (!radioReady()) { complain("Add your Spotify key in Settings first"); return; }
  if (radio.on && radio.group === g.id) radioStop();
  Object.assign(eve, { sent: [], said: "", feeding: true });
  let first = await helping(0, 5, true);                            // yours start at once
  if (!first.length) { eve.said = "Choosing the first songs…"; renderShape(); first = await helping(0, 6, false); }
  eve.said = "";
  if (!first.length) { eve.feeding = false; eve.said = "Play a few songs first, so there is something to choose from."; renderShape(); return; }
  Object.assign(eve, { on: true, group: g.id, begun: Date.now(), sent: first, strays: 0, song: "", checked: Date.now() });
  renderShape();
  const { why, sent } = await playList(g, eve.name || "Your evening", first);
  eve.feeding = false;
  if (!why) eve.sent = thatPlay(sent);
  if (why) { eve.on = false; eve.sent = []; renderShape(); return; }
  await feedShape(true);                                           // then the rest of the first helping, new ones with them
}

function stopShape() {
  Object.assign(eve, { on: false, sent: [], group: "" });
  clearTimeout(eve.bend);
  renderShape(); renderShapeStrip();
}

// Songs from the one playing to the end of what the room has been sent
function shapeLeft(g) {
  const at = eve.sent.findLastIndex(s => sameSong(s, g.track));
  return at < 0 ? -1 : eve.sent.length - 1 - at;
}

// Another helping at the end of the queue; bent: in place of everything after the song playing
async function feedShape(soon = false, bent = false) {
  const g = shapeGroup();
  if (!g || !eve.on || eve.feeding) return;
  eve.feeding = true;
  try {
    let left = Math.max(0, shapeLeft(g)), keep = -1;
    if (soon) left = eve.sent.length - 1;
    if (bent) {
      const at = await queueSpot(g);
      if (at < 0) return;
      keep = at + 1;
      eve.sent = eve.sent.slice(0, eve.sent.length - left);
      left = 0;
    }
    const from = gone() + (left + 1) * SONG_MIN;
    if (from >= eve.minutes - 1) return;
    const songs = await helping(from, HELPING, false);
    if (!songs.length || !eve.on) return;
    const r = await vow.queue_songs(g.host, g.id, songJson(songs), keep);
    if (r.error) { say(r.error); eve.checked = Date.now() + 5 * 60000; return; }     // asking again at once would only make it worse
    eve.sent.push(...thatPlay(asSent(songs, r)));
    if (bent) say("The rest of it follows the new line.");
  } catch (_) {
    eve.checked = Date.now() + 60000;
  } finally {
    eve.feeding = false;
    renderShape();
  }
}

// The line changed while it plays: once it has been still a moment, what comes next follows it
function bentShape() {
  if (!eve.on) return;
  clearTimeout(eve.bend);
  eve.bend = setTimeout(() => eve.feeding ? bentShape() : feedShape(false, true), 1800);
}

// app.js calls this with each new house: follows the song, ends when the room has moved on, sends more when it runs low
function shapeFollows() {
  if (eve.on) {
    const g = shapeGroup();
    if (!g) stopShape();
    else {
      const song = songOf(g.track), ours = shapeLeft(g) >= 0;
      if (g.track.title && song !== eve.song) {
        eve.song = song;
        eve.strays = ours || eve.feeding ? 0 : eve.strays + 1;
        if (eve.strays >= 2) stopShape();
        renderShape();
      }
      if (eve.on && ours && playing(g) && Date.now() - eve.checked > 15000) {
        eve.checked = Date.now();
        if (shapeLeft(g) <= 3) feedShape();
      }
      if (eve.on && gone() >= eve.minutes) stopShape();        // what was sent plays out
    }
  }
  renderShapeStrip();
}

// ---------- the line ----------

const BRIGHTS = [[0, [92, 96, 226]], [.4, [186, 104, 214]], [.7, [255, 150, 104]], [1, [255, 214, 120]]];   // dark to bright, until there are songs to go by
// The colour of a feel: that of your own songs nearest to it, as their covers and your model have them
function feelInk({ e, b }) {
  const near = placed().sort((x, y) => dist(x, { e, b }) - dist(y, { e, b })).slice(0, 5);
  if (near.length === 5) {
    const pull = near.map(s => 1 / (.4 + dist(s, { e, b }))), all = pull.reduce((n, v) => n + v, 0);
    return near.reduce((sum, s, i) => rgbOf(moodOf(s)).map((v, k) => sum[k] + v * pull[i] / all), [0, 0, 0]);
  }
  const v = b / 10, i = Math.max(1, BRIGHTS.findIndex(([k]) => k >= v)), [ka, a] = BRIGHTS[i - 1], [kb, z] = BRIGHTS[i];
  return mixRgb(a, z, (v - ka) / (kb - ka));
}
const inkText = rgb => `rgb(${rgb.map(Math.round).join(" ")})`;

// Its path in a box: x across the minutes, y down from energy 10 to 0
function shapeLine(x, y) {
  let d = "";
  for (let i = 0; i <= 120; i++) { const m = eve.minutes * i / 120; d += `${i ? "L" : "M"}${x(m).toFixed(1)} ${y(feelAt(m).e).toFixed(1)}`; }
  return d;
}
function shapeInk(defs, id, x) {
  const g = svg("linearGradient", { id, gradientUnits: "userSpaceOnUse", x1: x(0), x2: x(eve.minutes), y1: 0, y2: 0 }, defs);
  for (let i = 0; i <= 16; i++) svg("stop", { offset: i / 16, style: `stop-color: ${inkText(feelInk(feelAt(eve.minutes * i / 16)))}` }, g);
  return `url(#${id})`;
}

let shapeDrag = -1;                // the point held
function drawShape() {
  const area = $("shape-plot"), w = area.clientWidth, h = area.clientHeight;
  if (!w || !eve.turns.length) return;
  const L = w < 560 ? 22 : 30, R = w - L, T = 46, B = h - 34;
  const x = m => L + (R - L) * m / eve.minutes, y = e => B - (B - T) * e / 10;
  const box = svg("svg", { viewBox: `0 0 ${w} ${h}`, width: w, height: h, role: "group", "aria-label": "How it goes: energy up, time across" });
  const defs = svg("defs", {}, box), ink = shapeInk(defs, "shape-ink", x), line = shapeLine(x, y);
  const fade = svg("linearGradient", { id: "shape-fade", x1: 0, x2: 0, y1: 0, y2: 1 }, defs);
  svg("stop", { offset: 0, "stop-color": "#fff", "stop-opacity": .34 }, fade); svg("stop", { offset: 1, "stop-color": "#fff", "stop-opacity": 0 }, fade);
  svg("rect", { x: 0, y: T, width: w, height: B - T, fill: "url(#shape-fade)" }, svg("mask", { id: "shape-under" }, defs));
  const words = (tx, ty, text, cls, anchor = "middle") => { const e = svg("text", { x: tx, y: ty, class: cls, "text-anchor": anchor }, box); e.textContent = text; return e; };

  // the clock along the foot: every hour, or every quarter for a short one
  const step = eve.minutes <= 75 ? 15 : eve.minutes <= 180 ? 30 : 60, start = new Date(Date.now() - gone() * 60000), room = w < 560 ? 74 : 52;
  svg("line", { x1: L, x2: R, y1: B, y2: B, class: "floor" }, box);
  words(L, B + 20, eve.on ? clockAt(0) : "Now", "tick", "start");
  words(R, B + 20, clockAt(eve.minutes), "tick", "end");
  for (let m = step - (start.getMinutes() % step); m < eve.minutes; m += step) {
    svg("line", { x1: x(m), x2: x(m), y1: T - 10, y2: B, class: "hour" }, box);
    if (x(m) > L + room && x(m) < R - room) words(x(m), B + 20, clockAt(m), "tick");
  }
  svg("path", { d: `${line}L${R} ${B}L${L} ${B}Z`, fill: ink, mask: "url(#shape-under)" }, box);

  // the songs: yours in their own colours, near the line where they fit it; rings are kept for new ones
  const beads = svg("g", { class: "beads" }, box), sent = eve.sent.map(s => ({ ...s, song: mm.songs.find(m => sameSong(m, s)), sent: true }));
  const next = songsAlong(eve.on ? (sent.at(-1)?.min ?? 0) + SONG_MIN : 0), now = eve.on && shapeGroup()?.track;
  const packed = (R - L) * SONG_MIN / eve.minutes < 13;               // a long evening: only the songs there are, or the rings hide the line
  for (const s of [...sent, ...next]) {
    if (packed && s.fresh && !s.sent) continue;
    const line = feelAt(s.min).e, own = s.song?.card ? s.song.card.scores.energy : line, e = line + (own - line) * .45;
    const here = now && s.title && sameSong(s, now);
    const c = svg("circle", { cx: x(s.min).toFixed(1), cy: y(e).toFixed(1), r: here ? 6.5 : s.fresh ? 3.6 : 4.6, class: `bead${s.fresh ? " fresh" : ""}${s.sent ? " sent" : ""}${here ? " here" : ""}`,
                              style: `--mood: ${s.song?.card ? moodOf(s.song) : "rgb(var(--on))"}` }, beads);
    c.dataset.tip = s.title ? `${s.title} · ${s.artist}` : "Something new to you, chosen nearer the time";
  }
  svg("path", { d: line, class: "line", stroke: ink }, box);

  if (eve.on) {
    const at = x(gone());
    svg("line", { x1: at, x2: at, y1: T - 14, y2: B, class: "head" }, box);
    svg("circle", { cx: at, cy: y(feelAt(gone()).e), r: 5, class: "head-dot" }, box);
  }

  // the points, each named above it, or below when its neighbour is in the way
  let clear = -Infinity, clearY = 0;
  eve.turns.forEach((t, i) => {
    const px = x(t.at), py = y(t.energy), last = i === eve.turns.length - 1, wide = t.label.length * 6.6;
    const anchor = !i ? "start" : last ? "end" : "middle", left = !i ? px - 6 : last ? px + 6 - wide : px - wide / 2;
    const below = left < clear && Math.abs(py - clearY) < 20;
    if (t.label && !(below && w < 560)) words(!i ? px - 6 : last ? px + 6 : px, Math.min(B - 8, py + (below ? 26 : -17)), t.label, "turn-name", anchor);
    if (!below) { clear = left + wide + 8; clearY = py; }
    const p = svg("g", { class: `turn${shapeDrag === i ? " held" : ""}`, tabindex: "0", role: "slider", "aria-label": `${t.label || `Point ${i + 1}`}, ${clockAt(t.at)}: energy`,
                         "aria-valuemin": 0, "aria-valuemax": 10, "aria-valuenow": Math.round(t.energy), transform: `translate(${px} ${py})`, "data-turn": i }, box);
    svg("circle", { r: 18, class: "reach" }, p);
    svg("circle", { r: 7.5, class: "knob", style: `--ink: ${inkText(feelInk({ e: t.energy, b: t.brightness }))}` }, p);
  });

  const moveTurn = (i, at, energy) => {
    const t = eve.turns, gap = eve.minutes * .03, ends = !i || i === t.length - 1;
    if (!ends) t[i].at = Math.round(Math.max(t[i - 1].at + gap, Math.min(t[i + 1].at - gap, at)));
    const e = Math.max(0, Math.min(10, energy));
    t[i].brightness = Math.max(0, Math.min(10, t[i].brightness + (e - t[i].energy) * .5));      // livelier is usually brighter too
    t[i].energy = e;
    drawShape(); renderShapeWords(); bentShape();
  };
  box.onpointerdown = e => {
    const held = e.target.closest?.("[data-turn]");
    if (!held) return;
    shapeDrag = Number(held.dataset.turn);
    const r = area.getBoundingClientRect();
    const move = m => moveTurn(shapeDrag, (m.clientX - r.left - L) / (R - L) * eve.minutes, (B - (m.clientY - r.top)) / (B - T) * 10);
    const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); shapeDrag = -1; drawShape(); };
    addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up);
    e.preventDefault();
    drawShape();
  };
  box.onkeydown = e => {
    const i = Number(e.target.dataset?.turn ?? -1), by = { ArrowUp: [0, .5], ArrowDown: [0, -.5], ArrowLeft: [-.02, 0], ArrowRight: [.02, 0] }[e.key];
    if (i < 0 || !by) return;
    e.preventDefault(); e.stopPropagation();
    moveTurn(i, eve.turns[i].at + by[0] * eve.minutes, eve.turns[i].energy + by[1]);
    area.querySelector(`[data-turn="${i}"]`).focus();
  };
  const focused = area.contains(document.activeElement) ? document.activeElement.dataset?.turn : undefined;
  area.replaceChildren(box);
  if (focused !== undefined) area.querySelector(`[data-turn="${focused}"]`)?.focus();
}

// ---------- the words round it ----------

function renderShapeWords() {
  const g = eve.on ? shapeGroup() : current(), here = g ? whoIs(g) : "";
  $("shape-name").textContent = eve.name || "Shape an evening";
  $("shape-when").textContent = `${clockAt(0)} to ${clockAt(eve.minutes)}, about ${Math.round(eve.minutes / SONG_MIN)} songs`;
  for (const b of document.querySelectorAll("#shape-long button")) b.setAttribute("aria-checked", String(Number(b.dataset.min) === eve.minutes));
  $("shape-new").checked = eve.mixNew;
  $("shape-ask").classList.toggle("asking", Boolean(eve.stream));
  $("shape-play").textContent = eve.on ? "Stop" : `Play it in ${here === "This Mac" ? "This Mac" : `the ${here}`}`.replace("in This Mac", "on This Mac");
  $("shape-play").classList.toggle("second", eve.on);
  $("shape-play").disabled = eve.feeding && !eve.on;
  const now = eve.on ? turnAt(gone()) : null;
  $("shape-said").textContent = eve.said || (eve.on ? `${now.label ? `${now.label}, in` : "In"} the ${here}. Drag the line and what comes next follows it.`.replace("the This Mac", "This Mac")
    : !placed().length ? "Your own songs join the line once they have a place on the mood map." : "Drag the points to change it.");
}
function renderShape() {
  if ($("shape").hidden) return;
  renderShapeWords();
  if (shapeDrag < 0) drawShape();
}

// On Now playing, while it plays: the line in small, how far along it is, and what it is up to
function renderShapeStrip() {
  const g = current(), show = eve.on && g?.id === eve.group;
  $("shape-strip").hidden = !show;
  if (!show) return;
  const W = 132, H = 26, x = m => 2 + (W - 4) * m / eve.minutes, y = e => H - 4 - (H - 8) * e / 10;
  const box = svg("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, "aria-hidden": "true" }), defs = svg("defs", {}, box);
  svg("path", { d: shapeLine(x, y), class: "line", stroke: shapeInk(defs, "shape-strip-ink", x) }, box);
  svg("circle", { cx: x(gone()), cy: y(feelAt(gone()).e), r: 3.6, class: "head-dot" }, box);
  const now = turnAt(gone());
  $("shape-strip").replaceChildren(box, el("span", "", [eve.name || "Your evening", now.label].filter(Boolean).join(" · ")));
}

// ---------- saying it ----------

async function askShape(request) {
  if (eve.stream) vow.stream_stop(eve.stream).catch(() => {});
  eve.said = "Drawing it…";
  const s = await vow.shape_start(request, stamp()).catch(() => ({ stream: 0, error: "failed" }));
  eve.stream = s.stream;
  if (!s.stream) { eve.said = ""; renderShape(); complain(noModel(s.error) || "The model didn't answer.", () => askShape(request)); return; }
  renderShape();
  let text = "", failed = "";
  for (;;) {
    if (eve.stream !== s.stream) return;                        // asked again, or left
    const p = await streamPoll(s.stream).catch(() => ({ text: "", done: true, error: "failed" }));
    text += p.text;
    if (p.done) { failed = p.error; break; }
    await wait(200);
  }
  const got = failed ? null : await vow.read_shape(text).catch(() => null);
  eve.stream = 0; eve.said = "";
  if (got?.turns.length) { glideTo(got); $("shape-text").value = ""; $("shape-go").disabled = true; }
  else { renderShape(); say("That didn't make a line. Say it another way?"); }
}

// The line bends into its new shape rather than jumping there
function glideTo(next) {
  if (calm() || !eve.turns.length) { takeShape(next); renderShape(); bentShape(); return; }
  const was = next.turns.map(t => feelAt(eve.minutes * t.at / next.minutes)), begun = performance.now();
  takeShape(next);
  const to = next.turns.map(t => [t.energy, t.brightness]);
  const step = now => {
    const k = ease01((now - begun) / 650);
    if (shapeDrag >= 0) return;
    eve.turns.forEach((t, i) => { t.energy = was[i].e + (to[i][0] - was[i].e) * k; t.brightness = was[i].b + (to[i][1] - was[i].b) * k; });
    renderShape();
    if (k < 1 && !$("shape").hidden) requestAnimationFrame(step); else eve.turns.forEach((t, i) => { [t.energy, t.brightness] = to[i]; });
  };
  requestAnimationFrame(step);
  bentShape();
}

function setShapeLength(min) {
  if (eve.minutes === min) return;
  const k = min / eve.minutes;
  eve.turns.forEach(t => { t.at = Math.round(t.at * k); });
  eve.minutes = min;
  eve.turns.at(-1).at = min;
  renderShape(); bentShape();
}

// Until you say otherwise: down in the evening, up before it
const firstShape = () => takeShape(plainShape(["evening", "night"].includes(partNow()) ? "Wind down" : "Build up"));

// request: words to draw it from at once (Ask sends them here)
async function openShape(request = "") {
  over("shape");
  if (!eve.turns.length) firstShape();
  renderShape();
  if (request) askShape(request);
  mm.songs = withCards(await vow.mood_songs().catch(() => []));
  renderShape();
}
onArrive("shape", { close: () => { if (eve.stream) { vow.stream_stop(eve.stream).catch(() => {}); eve.stream = 0; eve.said = ""; } } });

$("shape-open").onclick = () => openShape();
$("shape-strip").onclick = () => openShape();
$("shape-play").onclick = () => eve.on ? stopShape() : startShape();
$("shape-ideas").replaceChildren(...Object.keys(PLAIN_SHAPES).map(name => {
  const b = el("button", "idea", name);
  b.onclick = () => glideTo(plainShape(name));
  return b;
}));
for (const b of document.querySelectorAll("#shape-long button")) b.onclick = () => setShapeLength(Number(b.dataset.min));
$("shape-new").onchange = () => { eve.mixNew = $("shape-new").checked; renderShape(); bentShape(); };
$("shape-ask").onsubmit = e => { e.preventDefault(); const q = $("shape-text").value.trim(); if (q) askShape(q); };
$("shape-text").oninput = () => { $("shape-go").disabled = !$("shape-text").value.trim(); };
$("shape-text").onkeydown = e => { if (e.key !== "Escape") e.stopPropagation(); else $("shape-text").blur(); };
new ResizeObserver(() => renderShape()).observe($("shape-plot"));
setInterval(() => { if (eve.on && !document.hidden) { renderShape(); renderShapeStrip(); } }, 20000);
