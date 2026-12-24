/* The mood map: every song heard, placed by its sound card (brightness across, energy up), over a soft field
   coloured by where your listening lives. Drag the dot to a feel to see your own songs near it, play them, or ask
   the model for new ones there. A trail joins the last songs heard. Uses listen.js's askCard, readable, svg, wait
   and openNotes, and extras.js's playSongs and playlist.js's serviceLinks. */

const mm = {
  songs: [],          // [{title, artist, album, source, plays, card}], card parsed or null
  spot: { e: 6, b: 6 },   // the dot: energy and brightness, 0..10
  mapping: false,     // filling in cards for songs that have none
  mapped: 0,          // how many this round
  toMap: 0,
  stream: 0,          // the model's new songs for the spot, still arriving
  near: "",           // the listener's songs near the spot, sent with the ask
  picks: [],          // [{title, artist}]
  by: "",
  error: "",
  trail: [],          // the last songs heard, newest first: [{title, artist}]
  intro: false,       // the map has just opened: it blooms in once
  playing: "",        // the song on now, as key(), so a change redraws the trail
  shown: [],          // keys of the songs listed near the spot, so only new rows slide in
  way: "stay",        // mood radio: "stay" near the dot, or "drift" from the dot to the ring
  to: { e: 3, b: 3 }, // where a drift ends
  minutes: 60,
  mixNew: true,       // mix in new songs from the model along the way
  radio: [],          // keys of your songs in the radio last started, in play order, drawn on the map
  tuning: false,      // choosing the radio's songs
  said: "",           // how the radio's last start went
  view: { x: 0, y: 0, w: 100 },   // the part of the map in view, zoomed in when w < 100
  places: [],         // where your songs gather, named: [{name, e, b, songs}]
  zoomed: null,       // told the zoom as it changes, to show the zoom buttons
  zoomBy: null,
  zoomOut: null,
};

const PAD = 8, SIZE = 100, IN = 4;                         // IN keeps the songs inside the frame
const at = v => PAD + IN + (SIZE - 2 * PAD - 2 * IN) * v / 10;   // a score as a place on the plot
const score = px => Math.max(0, Math.min(10, Math.round((px - PAD - IN) / (SIZE - 2 * PAD - 2 * IN) * 100) / 10));
const key = s => `${s.title}\n${s.artist}`;
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

const ENERGY = ["Still", "Still", "Still", "Calm", "Calm", "Steady", "Steady", "Lively", "Lively", "Intense", "Intense"];
const LIGHT = ["dark", "dark", "dark", "moody", "moody", "even", "even", "warm", "warm", "bright", "bright"];
const spotWords = s => `${ENERGY[Math.round(s.e)]} and ${LIGHT[Math.round(s.b)]}`;

// a small fixed nudge per song, so songs with the same scores do not hide one another
function nudge(t) {
  let h = 0;
  for (const c of t) h = (h * 31 + c.charCodeAt(0)) | 0;
  return [((h & 255) / 255 - .5) * 3, (((h >> 8) & 255) / 255 - .5) * 3];
}

const placed = () => mm.songs.filter(s => s.card);
const unplaced = () => mm.songs.filter(s => !s.card && !isProgramme(s));   // radio shows are never placed
const dist = (s, p) => Math.hypot(s.card.scores.brightness - p.b, s.card.scores.energy - p.e);
const nearest = () => placed().sort((x, y) => dist(x, mm.spot) - dist(y, mm.spot)).slice(0, 6);
const asTrack = s => ({ title: s.title, artist: s.artist, album: s.album, source: s.source, art: "" });
const moodOf = s => readable(s.card.colour) || "var(--accent)";

// ---------- places: where your songs gather, each with a name from your model ----------

const PLACES_FROM = 12;            // songs on the map before it has places

// The songs in groups that feel alike: start from songs far apart, then settle (k-means). The same songs always give
// the same groups; a group of one or two is no place.
function gatherings(songs) {
  if (songs.length < PLACES_FROM) return [];
  const spots = songs.map(s => ({ s, e: s.card.scores.energy, b: s.card.scores.brightness })), far = (x, y) => Math.hypot(x.e - y.e, x.b - y.b);
  const middle = list => ({ e: list.reduce((n, x) => n + x.e, 0) / list.length, b: list.reduce((n, x) => n + x.b, 0) / list.length });
  const most = (list, f) => list.reduce((x, y) => f(y) > f(x) ? y : x), whole = middle(spots);
  let centres = [most(spots, x => far(x, whole))];
  while (centres.length < Math.max(3, Math.min(6, Math.round(Math.sqrt(songs.length / 4))))) centres.push(most(spots, x => Math.min(...centres.map(c => far(x, c)))));
  let groups = [];
  for (let i = 0; i < 12; i++) {
    groups = centres.map(() => []);
    for (const x of spots) groups[centres.reduce((k, c, j) => far(x, c) < far(x, centres[k]) ? j : k, 0)].push(x);
    groups = groups.filter(g => g.length);
    centres = groups.map(middle);
  }
  return groups.map((g, i) => ({ ...centres[i], songs: g.sort((x, y) => far(x, centres[i]) - far(y, centres[i])).map(x => x.s) })).filter(g => g.songs.length > 2);
}

// Names kept from last time while the places have hardly moved; else asked for, once each time the map opens
async function namePlaces() {
  const found = gatherings(placed());
  const kept = JSON.parse(localStorage.getItem("volyme.places") || "[]");
  const same = found.length === kept.length && found.every((g, i) => Math.hypot(g.e - kept[i].e, g.b - kept[i].b) < .8);
  if (same) { mm.places = found.map((g, i) => ({ ...g, name: kept[i].name })); renderMoodMap(); return; }
  mm.places = [];
  if (!found.length) return;
  const about = s => `${s.title} | ${s.artist}${s.card.genre ? ` (${[s.card.genre, ...(s.card.moods || [])].slice(0, 3).join(", ")})` : ""}`;
  const s = await vow.places_start(found.map((g, i) => `Place ${i + 1}: ${spotWords(g).toLowerCase()}\n${g.songs.slice(0, 8).map(about).join("\n")}`).join("\n\n"), found.length).catch(() => ({ stream: 0 }));
  if (!s.stream) return;
  let text = "";
  for (;;) {
    if ($("moodmap").hidden) { vow.stream_stop(s.stream).catch(() => {}); return; }
    const p = await streamPoll(s.stream).catch(() => ({ text: "", done: true, error: "failed" }));
    text += p.text;
    if (p.done) { if (p.error) return; break; }
    await wait(300);
  }
  const names_ = await vow.read_places(text, found.length).catch(() => []);
  if (!names_.length) return;
  mm.places = found.map((g, i) => ({ ...g, name: names_[i] }));
  localStorage.setItem("volyme.places", JSON.stringify(mm.places.map(({ name, e, b }) => ({ name, e, b }))));
  mm.arrived = true;
  renderMoodMap();
  mm.arrived = false;
}
// The place a feel is in, if it is near one
const placeAt = p => mm.places.map(g => ({ g, d: Math.hypot(g.e - p.e, g.b - p.b) })).filter(x => x.d < 1.6).sort((x, y) => x.d - y.d)[0]?.g;

const withCards = list => list.map(s => { let card = null; try { card = s.card ? JSON.parse(s.card) : null; } catch (_) {} return { ...s, card }; });

async function openMoodMap() {
  over("moodmap");
  const [list, heard] = await Promise.all([vow.mood_songs().catch(() => []), vow.history("", 12).catch(() => [])]);
  mm.songs = withCards(list);
  mm.trail = heard;
  const g = current();
  mm.playing = g ? key(g.track) : "";
  const now = g && mm.songs.find(s => sameTrack(s, g.track) && s.card);
  if (now) mm.spot = { e: now.card.scores.energy, b: now.card.scores.brightness };
  mm.intro = !calm();
  mm.shown = [];
  mm.view = { x: 0, y: 0, w: SIZE };
  renderMoodMap();
  mm.intro = false;
  namePlaces();
}

function closeMoodMap() {
  mm.mapping = false;
  stopMoodPicks();
}

// the song on now changed while the map is open: the trail and the ripple follow it (app.js calls this)
async function moodMapFollows() {
  const g = current();
  if ($("moodmap").hidden || !g || key(g.track) === mm.playing) return;
  mm.playing = key(g.track);
  mm.trail = await vow.history("", 12).catch(() => mm.trail);
  renderMoodMap();
}

// ---------- the field: a soft wash of the songs' own colours, thickest where most of them sit ----------

const RGB = document.createElement("canvas").getContext("2d");
function rgbOf(colour) {
  RGB.fillStyle = "#c8c8dc";
  RGB.fillStyle = colour;
  const h = RGB.fillStyle;
  return h.startsWith("#") ? [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)) : [200, 200, 220];
}

function field() {
  const N = 64, c = document.createElement("canvas");
  c.width = c.height = N;
  const x = c.getContext("2d"), img = x.createImageData(N, N);
  const pts = placed().map(s => ({ b: s.card.scores.brightness, e: s.card.scores.energy, w: 1 + Math.min(s.plays, 8) * .2, rgb: rgbOf(moodOf(s)) }));
  const span = SIZE - 2 * PAD, inner = SIZE - 2 * PAD - 2 * IN, spread = 2 * 1.3 * 1.3;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const b = (span * (i + .5) / N - IN) / inner * 10, e = 10 - (span * (j + .5) / N - IN) / inner * 10;
    let sum = 0, r = 0, g = 0, bl = 0;
    for (const p of pts) {
      const k = p.w * Math.exp(-((p.b - b) ** 2 + (p.e - e) ** 2) / spread);
      sum += k; r += k * p.rgb[0]; g += k * p.rgb[1]; bl += k * p.rgb[2];
    }
    const o = (j * N + i) * 4;
    if (sum > 1e-4) { img.data[o] = r / sum; img.data[o + 1] = g / sum; img.data[o + 2] = bl / sum; }
    img.data[o + 3] = 255 * (1 - Math.exp(-sum * .55));
  }
  x.putImageData(img, 0, 0);
  return c.toDataURL();
}

// a smooth line through points (Catmull-Rom as curves)
function smooth(p) {
  if (p.length < 2) return "";
  let d = `M${p[0][0]} ${p[0][1]}`;
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[i - 1] || p[i], b = p[i], c = p[i + 1], n = p[i + 2] || c;
    d += ` C${b[0] + (c[0] - a[0]) / 10} ${b[1] + (c[1] - a[1]) / 10} ${c[0] - (n[0] - b[0]) / 10} ${c[1] - (n[1] - b[1]) / 10} ${c[0]} ${c[1]}`;
  }
  return d;
}

// ---------- the plot ----------

function plot() {
  const box = svg("svg", { viewBox: `0 0 ${SIZE} ${SIZE}`, class: "mm-plot" + (mm.intro ? " intro" : ""), role: "img", tabindex: "0",
                           "aria-label": "Your songs by feel: brightness across, energy up. Arrow keys move the dot, + and − zoom." });
  const defs = svg("defs", {}, box);
  const clip = svg("clipPath", { id: "mm-clip" }, defs);
  svg("rect", { x: PAD, y: PAD, width: SIZE - 2 * PAD, height: SIZE - 2 * PAD, rx: 2 }, clip);
  const frame = svg("clipPath", { id: "mm-frame" }, defs);
  svg("rect", { x: PAD, y: PAD, width: SIZE - 2 * PAD, height: SIZE - 2 * PAD, rx: 2 }, frame);
  svg("rect", { x: PAD, y: PAD, width: SIZE - 2 * PAD, height: SIZE - 2 * PAD, rx: 2, class: "field" }, box);
  const word = (x, y, t, cls, anchor) => { svg("text", { x, y, class: cls, "text-anchor": anchor || "middle" }, box).textContent = t; };
  word(PAD + 2, PAD + 4.5, "Brooding", "corner", "start");
  word(SIZE - PAD - 2, PAD + 4.5, "Euphoric", "corner", "end");
  word(PAD + 2, SIZE - PAD - 2.5, "Melancholy", "corner", "start");
  word(SIZE - PAD - 2, SIZE - PAD - 2.5, "Sunny", "corner", "end");
  word(SIZE / 2, SIZE - 2.5, "dark  ·  brightness  ·  bright", "axis-label");
  const side = svg("text", { x: 3.5, y: SIZE / 2, class: "axis-label", "text-anchor": "middle", transform: `rotate(-90 3.5 ${SIZE / 2})` }, box);
  side.textContent = "calm  ·  energy  ·  intense";

  // everything that sits on the map lives in the world, which zooms; the frame and its words stay put
  const world = svg("g", { class: "world" }, svg("g", { "clip-path": "url(#mm-frame)" }, box));
  if (placed().length) svg("image", { href: field(), x: PAD, y: PAD, width: SIZE - 2 * PAD, height: SIZE - 2 * PAD,
                                      preserveAspectRatio: "none", "clip-path": "url(#mm-clip)", class: "terrain" }, world);
  for (const v of [2.5, 5, 7.5]) {
    svg("line", { x1: at(v), y1: PAD, x2: at(v), y2: SIZE - PAD, class: v === 5 ? "axis" : "grid" }, world);
    svg("line", { x1: PAD, y1: at(v), x2: SIZE - PAD, y2: at(v), class: v === 5 ? "axis" : "grid" }, world);
  }

  const g = current();
  const spotXY = () => [at(mm.spot.b), at(10 - mm.spot.e)];
  const [px, py] = spotXY();
  const where = new Map();                          // key -> each dot's own place, for the card, trail and plan
  for (const s of placed()) {
    const [dx, dy] = nudge(key(s));
    const r = 1.3 + Math.min(s.plays, 8) * .22;
    where.set(key(s), { s, x: at(s.card.scores.brightness) + dx, y: at(10 - s.card.scores.energy) + dy, r, rz: r });
  }

  // the trail: the last songs heard, oldest faint, joined in the order they played
  const stops = [];
  for (const p of [...mm.trail.slice(0, 8)].reverse()) {
    const w = where.get(key(p));
    if (w && (!stops.length || stops[stops.length - 1] !== w)) stops.push(w);
  }
  const trail = svg("g", { class: "trail" }, world);
  if (stops.length > 1) {
    const a = stops[0], z = stops[stops.length - 1];
    const grad = svg("linearGradient", { id: "mm-trail", gradientUnits: "userSpaceOnUse", x1: a.x, y1: a.y, x2: z.x, y2: z.y }, defs);
    svg("stop", { offset: "0", style: "stop-color: rgb(var(--on)); stop-opacity: 0" }, grad);
    svg("stop", { offset: "1", style: "stop-color: rgb(var(--on)); stop-opacity: .4" }, grad);
    svg("path", { d: smooth(stops.map(w => [w.x, w.y])), stroke: "url(#mm-trail)" }, trail);
  }

  // the mood radio last started: a dotted path through your songs in the order they play
  const plan = mm.radio.map(k => where.get(k)).filter(Boolean);
  if (plan.length > 1) svg("path", { d: smooth(plan.map(w => [w.x, w.y])), class: "plan" }, world);

  const ripples = svg("g", { class: "ripples" }, world);
  const dots = svg("g", { class: "dots" }, world);
  for (const w of where.values()) {
    const s = w.s, now = g && sameTrack(s, g.track);
    w.dot = svg("circle", { cx: w.x, cy: w.y, r: w.r, class: "song" + (now ? " now" : "") + (s.fresh ? " fresh" : "") + (mm.intro ? " bloom" : ""),
                            style: `--mood: ${moodOf(s)}; --d: ${Math.round(Math.hypot(w.x - px, w.y - py) * 8)}ms` }, dots);
    w.dot.onpointerdown = e => e.stopPropagation();
    w.dot.onclick = () => openNotes(asTrack(s), false);
    if (now) for (const i of [0, 1]) svg("circle", { cx: w.x, cy: w.y, r: w.r, "data-r": w.r, class: "ripple", style: `--mood: ${moodOf(s)}; animation-delay: ${i * 1.2}s` }, ripples);
    s.fresh = false;
  }

  // the places' names, over the middle of each, clear of one another
  const signs = svg("g", { class: "places" + (mm.intro || mm.arrived ? " fresh" : "") }, world), rows = [];
  for (const p of [...mm.places].sort((x, y) => y.e - x.e)) {
    const half = p.name.length * .95 + 1, x = Math.max(PAD + half, Math.min(SIZE - PAD - half, at(p.b)));
    let y = Math.max(PAD + 9, at(10 - p.e) - 3);
    while (rows.some(o => Math.abs(o.y - y) < 4.6 && Math.abs(o.x - x) < o.half + half)) y += 1;
    rows.push({ x, y, half });
    const sign = svg("g", { class: "place", role: "button", tabindex: "0", "aria-label": `Go to ${p.name}, ${p.songs.length} songs`, "data-x": x, "data-y": y }, signs);
    svg("rect", { x: -half, y: -3, width: half * 2, height: 4.4, rx: 2.2 }, sign);
    svg("text", { "text-anchor": "middle" }, sign).textContent = p.name;
    const visit = () => goTo({ e: p.e, b: p.b }, true);
    sign.onpointerdown = e => { e.stopPropagation(); visit(); };
    sign.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); visit(); } };
  }

  // a drift's end: a ring joined to the dot by a dashed way, dragged like the dot
  const drift = () => mm.way === "drift";
  const goalXY = () => [at(mm.to.b), at(10 - mm.to.e)];
  const way = svg("line", { class: "way" }, world);
  const goal = svg("g", { class: "goal" }, world);
  svg("circle", { r: 3.4, class: "ring" }, goal);
  svg("circle", { r: 1, class: "core" }, goal);
  const pin = svg("g", { class: "pin" }, world);
  const body = svg("g", { class: "pin-body" }, pin);
  svg("circle", { r: 9, class: "reach" }, body);
  svg("circle", { r: 2.4, class: "dot" }, body);

  // the zoom: view is where it is going, cur where it is; dots grow a little as you go in, the dot and ring not at all
  const view = mm.view, cur = { ...view };
  const zoom = () => SIZE / cur.w;
  let pinAt = [px, py];
  const drawWay = () => {
    const [x, y] = pinAt, [gx, gy] = goalXY(), z = zoom();
    way.style.display = goal.style.display = drift() ? "" : "none";
    goal.setAttribute("transform", `translate(${gx} ${gy}) scale(${1 / z})`);
    const d = Math.hypot(gx - x, gy - y) || 1;          // stop short of both rings
    way.setAttribute("x1", x + (gx - x) / d * 3.4 / z); way.setAttribute("y1", y + (gy - y) / d * 3.4 / z);
    way.setAttribute("x2", gx - (gx - x) / d * 4.2 / z); way.setAttribute("y2", gy - (gy - y) / d * 4.2 / z);
  };
  const near = () => { const n = new Set(nearest().map(key)); for (const [k, w] of where) w.dot.classList.toggle("near", n.has(k)); };
  const place = (x, y) => { pinAt = [x, y]; pin.setAttribute("transform", `translate(${x} ${y}) scale(${1 / zoom()})`); near(); drawWay(); };
  const paint = () => {
    const z = zoom(), grow = Math.pow(z, -.7);
    world.setAttribute("transform", `scale(${z}) translate(${-cur.x} ${-cur.y})`);
    for (const w of where.values()) { w.rz = w.r * grow; w.dot.setAttribute("r", w.rz); }
    for (const p of signs.children) p.setAttribute("transform", `translate(${p.dataset.x} ${p.dataset.y}) scale(${1 / z})`);
    for (const r of ripples.children) r.setAttribute("r", Number(r.dataset.r) * grow);
    pin.setAttribute("transform", `translate(${pinAt[0]} ${pinAt[1]}) scale(${1 / z})`);
    drawWay();
    box.classList.toggle("zoomed", z > 1.02);
    if (mm.zoomed) mm.zoomed(z);
  };
  let easing = 0;
  const settle = () => {
    cancelAnimationFrame(easing);
    const step = () => {
      let moving = false;
      for (const p of ["x", "y", "w"]) {
        const d = view[p] - cur[p];
        if (Math.abs(d) > .005 && !calm()) { cur[p] += d * .18; moving = true; } else cur[p] = view[p];
      }
      paint();
      if (moving) easing = requestAnimationFrame(step);
    };
    easing = requestAnimationFrame(step);
  };
  const clampTo = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const look = (w, x, y) => {
    view.w = clampTo(w, SIZE / 6, SIZE);
    view.x = clampTo(x, 0, SIZE - view.w); view.y = clampTo(y, 0, SIZE - view.w);
    hideCard(true);
    settle();
  };
  // zoom by a factor, keeping the world point under (sx, sy) of the frame where it is
  const zoomAt = (f, sx, sy) => {
    const wx = view.x + sx * view.w / SIZE, wy = view.y + sy * view.w / SIZE, w = clampTo(view.w / f, SIZE / 6, SIZE);
    look(w, wx - sx * w / SIZE, wy - sy * w / SIZE);
  };
  const centreOn = (f, wx, wy) => { const w = clampTo(view.w / f, SIZE / 6, SIZE); look(w, wx - w / 2, wy - w / 2); };
  mm.zoomBy = f => zoomAt(f, SIZE / 2, SIZE / 2);
  mm.zoomOut = () => look(SIZE, 0, 0);

  // where the pointer is: in the frame (0..SIZE) and in the world
  const inFrame = e => { const r = box.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * SIZE, (e.clientY - r.top) / r.height * SIZE]; };
  const inWorld = e => { const [sx, sy] = inFrame(e); return [cur.x + sx * cur.w / SIZE, cur.y + sy * cur.w / SIZE]; };
  const spotAt = e => { const [x, y] = inWorld(e); return { b: score(x), e: 10 - score(y) }; };

  let glide = 0;
  const goTo = (spot, slow) => {
    const [fx, fy] = pinAt;
    mm.spot = spot;
    const [tx, ty] = spotXY();
    renderSpot();
    cancelAnimationFrame(glide);
    if (!slow || calm()) { place(tx, ty); return; }
    const start = performance.now();
    const step = now => {
      const t = Math.min(1, (now - start) / 380), e = 1 - Math.pow(1 - t, 3);
      place(fx + (tx - fx) * e, fy + (ty - fy) * e);
      if (t < 1) glide = requestAnimationFrame(step);
    };
    glide = requestAnimationFrame(step);
  };
  const moveGoal = spot => { mm.to = spot; drawWay(); renderRadio(); };
  box.onpointerdown = e => {
    box.setPointerCapture(e.pointerId);
    hideCard(true);
    const [x, y] = inWorld(e), [gx, gy] = goalXY();
    const onGoal = drift() && Math.hypot(x - gx, y - gy) < 5 / zoom();
    box.classList.add(onGoal ? "steering" : "dragging");
    if (onGoal) { box.onpointermove = m => moveGoal(spotAt(m)); return; }
    goTo(spotAt(e), true);
    box.onpointermove = m => goTo(spotAt(m), false);
  };
  box.onpointerup = box.onpointercancel = () => { box.onpointermove = null; box.classList.remove("dragging", "steering"); };
  box.onkeydown = e => {
    if (e.key === "+" || e.key === "=") { e.preventDefault(); e.stopPropagation(); mm.zoomBy(1.6); return; }
    if (e.key === "-" || e.key === "_") { e.preventDefault(); e.stopPropagation(); mm.zoomBy(1 / 1.6); return; }
    const by = { ArrowLeft: [-.5, 0], ArrowRight: [.5, 0], ArrowUp: [0, .5], ArrowDown: [0, -.5] }[e.key];
    if (!by) return;
    e.preventDefault(); e.stopPropagation();
    const c = v => Math.max(0, Math.min(10, v));
    goTo({ b: c(mm.spot.b + by[0]), e: c(mm.spot.e + by[1]) }, true);
  };
  // pinch (or ctrl-scroll) zooms where you point; once zoomed in, two-finger scroll moves around; double-click looks closer
  box.addEventListener("wheel", e => {
    const [sx, sy] = inFrame(e);
    if (e.ctrlKey) { e.preventDefault(); zoomAt(Math.exp(-e.deltaY * .012), sx, sy); }
    else if (view.w < SIZE - .01) { e.preventDefault(); look(view.w, view.x + e.deltaX * view.w / 500, view.y + e.deltaY * view.w / 500); }
  }, { passive: false });
  let pinch = null;                                  // Safari's own pinch, which does not come as a wheel
  box.addEventListener("gesturestart", e => { e.preventDefault(); pinch = { w: view.w, at: inFrame(e) }; });
  box.addEventListener("gesturechange", e => {
    if (!pinch) return;
    e.preventDefault();
    zoomAt(view.w / (pinch.w / e.scale), ...pinch.at);
  });
  box.addEventListener("gestureend", () => { pinch = null; });
  box.addEventListener("dblclick", e => { e.preventDefault(); zoomAt(2, ...inFrame(e)); });

  // pointing at the map shows the songs under the pointer: one song's card, or a list of the songs that crowd
  // there; the card can be reached and clicked, and its songs light up on the map
  const all = [...where.values()];
  const under = e => {
    const [x, y] = inWorld(e), z = zoom();
    let best = null, bestD = 1.6 / z;                // a little grace, so small dots are easy to find
    for (const w of all) { const d = Math.hypot(w.x - x, w.y - y) - w.rz; if (d < bestD) { best = w; bestD = d; } }
    if (!best) return [];
    return all.filter(w => Math.hypot(w.x - best.x, w.y - best.y) < best.rz + w.rz + .4 / z)
              .sort((a, b) => Math.hypot(a.x - best.x, a.y - best.y) - Math.hypot(b.x - best.x, b.y - best.y));
  };
  let showing = "", hideTimer = 0, lit = [];
  const light = ws => {
    for (const w of lit) { w.dot.classList.remove("lit"); rowLit(key(w.s), false); }
    lit = ws;
    for (const w of lit) { w.dot.classList.add("lit"); rowLit(key(w.s), true); }
  };
  function hideCard(now) {
    clearTimeout(hideTimer);
    const go = () => { const c = $("mm-peek"); if (c) c.classList.add("going"); light([]); showing = ""; };
    if (now) go(); else hideTimer = setTimeout(go, 260);
  }
  const showCard = ws => {
    clearTimeout(hideTimer);
    const ids = ws.map(w => key(w.s)).join("\n\n");
    if (ids === showing) return;
    showing = ids;
    light(ws);
    songCard(ws.map(w => w.s), ws.map(w => w.dot), () => centreOn(2.4, ws[0].x, ws[0].y), zoom() < 5.9);
    const c = $("mm-peek");
    c.onpointerenter = () => clearTimeout(hideTimer);
    c.onpointerleave = () => hideCard(false);
  };
  box.addEventListener("pointermove", e => {
    if (box.onpointermove) return;                 // dragging the dot or the ring
    const ws = under(e);
    if (ws.length) showCard(ws); else if (showing) hideCard(false);
  });
  box.addEventListener("pointerleave", () => { if (showing) hideCard(false); });
  mm.lightDot = (k, on) => { const w = where.get(k); if (w) w.dot.classList.toggle("lit", on); };
  paint();
  near();
  return box;
}

// a song's row and its dot light together, whichever the pointer is over
function rowLit(k, on) {
  for (const row of document.querySelectorAll("#mm-near li")) if (row.dataset.key === k) row.classList.toggle("lit", on);
}

// the card over the map: one song with its cover and how the model heard it, or the songs that crowd one spot as
// a short list; either way a click opens the song's story
function songCard(songs, dots, closer, canZoom) {
  const card = $("mm-peek"), area = $("mm-area").getBoundingClientRect();
  const story = s => () => openNotes(asTrack(s), false);
  const facts = s => [s.card.genre, s.card.style, s.card.era, s.card.facts && s.card.facts.bpm ? `${s.card.facts.bpm} BPM` : ""].filter(Boolean).join(" · ");
  card.classList.toggle("many", songs.length > 1);
  if (songs.length === 1) {
    const s = songs[0], one = el("button", "peek-one");
    const words = el("div", "peek-words");
    words.append(el("b", "", s.title), el("span", "", s.artist), el("small", "", facts(s)));
    if (s.card.moods && s.card.moods.length) words.append(el("small", "peek-moods", s.card.moods.join(", ")));
    one.append(thumb(s, "thumb peek-art"), words);
    one.onclick = story(s);
    one.setAttribute("aria-label", `The story of ${s.title}`);
    card.replaceChildren(one);
    card.style.setProperty("--mood", moodOf(s));
  } else {
    const head = el("div", "peek-head");
    head.append(el("span", "", `${songs.length} songs here`));
    if (canZoom) { const z = el("button", "peek-zoom", "Zoom in"); z.onclick = closer; head.append(z); }
    const list = el("ul", "peek-list");
    songs.slice(0, 7).forEach((s, i) => {
      const li = el("li"), b = el("button", "peek-row");
      const words = el("div", "peek-words");
      words.append(el("b", "", s.title), el("small", "", [s.artist, s.card.genre].filter(Boolean).join(" · ")));
      b.append(thumb(s, "thumb peek-mini"), words);
      b.style.setProperty("--mood", moodOf(s));
      b.style.setProperty("--i", i);
      b.onclick = story(s);
      b.onpointerenter = () => { dots[i].classList.add("hot"); rowLit(key(s), true); };
      b.onpointerleave = () => { dots[i].classList.remove("hot"); };
      li.append(b);
      list.append(li);
    });
    if (songs.length > 7) list.append(el("li", "peek-more", `and ${songs.length - 7} more: zoom in to tell them apart`));
    card.replaceChildren(head, list);
    card.style.setProperty("--mood", moodOf(songs[0]));
  }
  card.hidden = false;
  card.classList.remove("going");
  card.style.animation = "none"; void card.offsetWidth; card.style.animation = "";
  const rs = dots.map(d => d.getBoundingClientRect());
  const left = Math.min(...rs.map(r => r.left)), right = Math.max(...rs.map(r => r.right));
  const top = Math.min(...rs.map(r => r.top)), bottom = Math.max(...rs.map(r => r.bottom));
  const x = (left + right) / 2 - area.left, yTop = top - area.top, yBottom = bottom - area.top;
  card.style.left = `${Math.max(0, Math.min(area.width - card.offsetWidth, x - card.offsetWidth / 2))}px`;
  const above = yTop - card.offsetHeight - 8;
  card.style.top = `${above < 0 ? yBottom + 8 : above}px`;
}

// + and − to look closer at a crowded part of the map, and a way back to the whole of it
function zoomButtons() {
  const bar = el("div", "mm-zoom");
  const b = (label, tip, f) => { const x = el("button", "", label); x.setAttribute("aria-label", tip); x.dataset.tip = tip; x.onclick = f; return x; };
  const out = b("−", "Zoom out  −", () => mm.zoomBy(1 / 1.6)), into = b("+", "Zoom in  +", () => mm.zoomBy(1.6));
  const whole = el("button", "mm-whole", "Whole map");
  whole.onclick = () => mm.zoomOut();
  bar.append(whole, out, into);
  mm.zoomed = z => { whole.classList.toggle("on", z > 1.02); out.disabled = z <= 1.01; into.disabled = z >= 5.95; };
  mm.zoomed(SIZE / mm.view.w);
  return bar;
}

// ---------- the side: the spot, your songs near it, new songs for it ----------

function songRow(s, open) {
  const row = el("li", "song track");
  const what = el("div", "what");
  what.append(el("b", "", s.title), el("span", "", s.artist));
  row.append(withThumb(what, s));
  if (!open) markKnown(row, s);
  if (open) {
    row.dataset.key = key(s);
    row.style.setProperty("--mood", moodOf(s));
    row.onpointerenter = () => mm.lightDot && mm.lightDot(key(s), true);
    row.onpointerleave = () => mm.lightDot && mm.lightDot(key(s), false);
    const b = el("button", "act", "Story");
    b.onclick = () => openNotes(asTrack(s), false);
    row.append(b);
  } else {
    row.append(serviceLinks(s));
  }
  return row;
}

function renderSpot() {
  const words = placeAt(mm.spot)?.name || spotWords(mm.spot);
  if ($("mm-words").textContent !== words) {
    $("mm-words").textContent = words;
    $("mm-words").classList.remove("swap"); void $("mm-words").offsetWidth; $("mm-words").classList.add("swap");
  }
  $("mm-scores").textContent = `${placeAt(mm.spot) ? `${spotWords(mm.spot)} · ` : ""}Energy ${mm.spot.e.toFixed(1)} · Brightness ${mm.spot.b.toFixed(1)}`;
  const near = nearest(), keys = near.map(key);
  if (keys.join("\n\n") !== mm.shown.join("\n\n")) {
    const before = new Set(mm.shown);
    $("mm-near").replaceChildren(...(near.length ? near.map((s, i) => {
      const row = songRow(s, true);
      if (!before.has(key(s))) { row.classList.add("enter"); row.style.animationDelay = `${i * 35}ms`; }
      return row;
    }) : [el("li", "empty", "Your songs show here once they are on the map.")]));
    mm.shown = keys;
  }
  renderRadio();
  $("mm-find").disabled = Boolean(mm.stream);
  $("mm-find").textContent = mm.stream ? "Finding…" : mm.picks.length ? "Find again here" : "Find new songs here";
  $("mm-by").hidden = !mm.by;
  $("mm-by").textContent = mm.by ? `Chosen by ${mm.by}` : "";
  const rows = mm.picks.map(s => songRow(s, false));
  if (mm.stream && !mm.picks.length) rows.push(el("li", "empty", "Choosing…"));
  if (mm.error) rows.push(el("li", "empty", mm.error));
  $("mm-picks").replaceChildren(...rows);
  $("mm-play").hidden = mm.stream || mm.picks.length < 2;
  $("mm-save").hidden = $("mm-play").hidden;
}

function renderMoodMap() {
  if ($("moodmap").hidden) return;
  const on = placed().length, left = unplaced().length, all = on + left;
  $("mm-count").textContent = all ? `${on} of ${all} songs placed` : "";
  const more = $("mm-more");
  more.hidden = !mm.mapping && left === 0;
  more.textContent = mm.mapping ? `Stop (${mm.mapped} of ${mm.toMap})` : `Place ${left} more`;
  more.classList.toggle("busy", mm.mapping);
  const area = $("mm-area");
  if (!all) area.replaceChildren(el("p", "empty", "Nothing heard yet. Songs that play on your speakers are placed here by how they feel."));
  else {
    const card = el("div", "mm-peek");
    card.id = "mm-peek";
    card.hidden = true;
    area.replaceChildren(plot(), card, zoomButtons());
    if (!on && !mm.mapping) area.append(el("p", "mm-hint", `The model sizes up each song to place it. Choose “Place ${left} more” to start.`));
  }
  mm.shown = mm.intro ? [] : mm.shown;
  renderSpot();
}

// ---------- mood radio: a queue of songs along a path through the map ----------

const LONG = { 30: "half an hour", 60: "an hour", 120: "two hours" };
const songsFor = minutes => Math.round(minutes / 3.5);            // a song is about three and a half minutes
const feel = p => spotWords(p).toLowerCase();

function renderRadio() {
  for (const b of document.querySelectorAll("#mm-way button")) b.setAttribute("aria-checked", String(b.dataset.way === mm.way));
  for (const b of document.querySelectorAll("#mm-long button")) b.setAttribute("aria-checked", String(Number(b.dataset.min) === mm.minutes));
  $("mm-new").checked = mm.mixNew;
  const n = songsFor(mm.minutes), long = LONG[mm.minutes];
  $("mm-radio-plan").textContent = mm.way === "drift"
    ? `From ${feel(mm.spot)} to ${feel(mm.to)} over ${long}, about ${n} songs. Drag the ring to where it ends.`
    : `About ${n} songs that feel ${feel(mm.spot)}, for ${long}.`;
  $("mm-radio").disabled = mm.tuning || placed().length < 2;
  $("mm-radio").textContent = mm.tuning ? "Choosing songs…" : "Start mood radio";
  $("mm-radio-said").hidden = !mm.said;
  $("mm-radio-said").textContent = mm.said;
}

// Your songs along the way from one feel to another (the same feel twice to stay put): at each step the closest
// unused song to that point of the way, not by the artist just before when another is nearly as close. Songs you
// turned down are left out. Staying put, the songs near the spot come in a shuffled order. Each comes with t, how far
// along the way it belongs (0 to 1).
function radioPlan(songs, from, to, n) {
  const pool = songs.filter(s => s.card && !isDisliked(s));
  const out = [], used = new Set(), stay = from.e === to.e && from.b === to.b;
  for (let i = 0; i < n && used.size < pool.length; i++) {
    const t = n > 1 ? i / (n - 1) : 0, p = { e: from.e + (to.e - from.e) * t, b: from.b + (to.b - from.b) * t };
    const last = out.length ? out[out.length - 1].artist : "";
    let best = null, cost = Infinity;
    for (const s of pool) {
      if (used.has(key(s))) continue;
      const c = dist(s, p) + (s.artist && s.artist === last ? 1.5 : 0);
      if (c < cost) { cost = c; best = s; }
    }
    used.add(key(best));
    out.push({ title: best.title, artist: best.artist, key: key(best), t });
  }
  if (stay) for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  if (stay) out.forEach((x, i) => { x.t = out.length > 1 ? i / (out.length - 1) : 0; });
  return out;
}

// New songs from the model at points along the way (just the spot when staying): asked together, each answer
// read as it ends. Gives [{title, artist, t}] and why none came, if none did.
async function newAlong(from, to, n) {
  const stops = from.e === to.e && from.b === to.b ? [0] : [0, .5, 1];
  const each = Math.max(1, Math.ceil(n / stops.length));
  const asks = stops.map(async t => {
    const p = { e: from.e + (to.e - from.e) * t, b: from.b + (to.b - from.b) * t };
    const near = placed().sort((x, y) => dist(x, p) - dist(y, p)).slice(0, 5).map(s => `${s.title} | ${s.artist}`).join("\n");
    const s = await vow.mood_start(Math.round(p.e), Math.round(p.b), near).catch(err => ({ stream: 0, error: String(err.message || err) }));
    if (!s.stream) return { songs: [], error: WHY[s.error] || s.error };
    let text = "";
    for (const until = Date.now() + 90000; Date.now() < until;) {
      const r = await streamPoll(s.stream).catch(err => ({ text: "", done: true, error: String(err.message || err) }));
      text += r.text;
      if (r.done) { if (r.error && !text) return { songs: [], error: r.error }; break; }
      await wait(300);
    }
    vow.stream_stop(s.stream).catch(() => {});
    const picks = await vow.mood_songs_from(text, near).catch(() => []);
    const span = stops.length > 1 ? .5 : 1, start = Math.max(0, Math.min(1 - span, t - span / 2));
    return { songs: picks.slice(0, each).map((x, i) => ({ title: x.title, artist: x.artist, t: start + span * (i + .5) / each })), error: "" };
  });
  const got = await Promise.all(asks);
  return { songs: got.flatMap(g => g.songs), error: got.every(g => !g.songs.length) ? (got.find(g => g.error) || {}).error || "" : "" };
}

async function startRadio() {
  const g = current();
  if (!g || mm.tuning) return;
  const to = mm.way === "drift" ? mm.to : mm.spot, n = songsFor(mm.minutes);
  Object.assign(mm, { tuning: true, said: "" });
  renderRadio();
  const fresh = mm.mixNew ? await newAlong(mm.spot, to, Math.round(n / 3)) : { songs: [], error: "" };
  const known = new Set(fresh.songs.map(key));
  const own = radioPlan(placed(), mm.spot, to, n - fresh.songs.length).filter(x => !known.has(x.key));
  const songs = [...own, ...fresh.songs].sort((a, b) => a.t - b.t);
  if (songs.length) await inOrder(g);
  const r = songs.length
    ? await vow.play_songs(g.host, g.id, songJson(songs)).catch(() => ({ error: "Could not reach the speaker" }))
    : { error: "Place a few songs on the map first." };
  mm.tuning = false;
  if (r.error) mm.said = r.error;
  else {
    mm.radio = songs.filter((x, i) => x.key && r.songs[i].id).map(x => x.key);
    const lost = r.missing ? ` (${r.missing} not on Spotify)` : "";
    const why = mm.mixNew && fresh.error ? ` No new songs this time: ${fresh.error}` : "";
    mm.said = `Playing ${r.queued} songs on ${names(g)}${lost}.${why}`;
    renderMoodMap();
  }
  renderRadio();
}

// ---------- filling in the map: one song at a time, newest first ----------

async function placeMore() {
  if (mm.mapping) { mm.mapping = false; renderMoodMap(); return; }
  const todo = unplaced();
  Object.assign(mm, { mapping: true, mapped: 0, toMap: todo.length, error: "" });
  renderMoodMap();
  const wanted = () => mm.mapping && !$("moodmap").hidden;
  for (const s of todo) {
    while (wanted() && mm.stream) await wait(400);           // new songs for the spot go first
    if (!wanted()) break;
    const r = await askCard(asTrack(s), wanted);
    if (r.error) { mm.error = WHY[r.error] || `Placing stopped: ${r.error}`; break; }
    try { s.card = r.card ? JSON.parse(r.card) : null; } catch (_) { s.card = null; }
    s.fresh = Boolean(s.card);
    mm.mapped += 1;
    renderMoodMap();
  }
  mm.mapping = false;
  renderMoodMap();
}

// ---------- new songs for the spot ----------

function stopMoodPicks() {
  if (mm.stream) vow.stream_stop(mm.stream).catch(() => {});
  mm.stream = 0;
}

async function findMoodPicks() {
  stopMoodPicks();
  const e = Math.round(mm.spot.e), b = Math.round(mm.spot.b);
  mm.near = nearest().slice(0, 5).map(s => `${s.title} | ${s.artist}`).join("\n");
  Object.assign(mm, { picks: [], by: "", error: "" });
  let s;
  try { s = await vow.mood_start(e, b, mm.near); } catch (err) { s = { stream: 0, error: String(err.message || err) }; }
  if (!s.stream) { mm.error = WHY[s.error] || s.error; renderSpot(); return; }
  Object.assign(mm, { stream: s.stream, by: s.by });
  renderSpot();
  const id = s.stream;
  let text = "", lines = 0;
  while (id === mm.stream) {
    if ($("moodmap").hidden) { stopMoodPicks(); return; }
    const p = await streamPoll(id).catch(err => ({ text: "", done: true, error: String(err.message || err) }));
    if (id !== mm.stream) return;
    text += p.text;
    const whole = p.done ? text : text.slice(0, text.lastIndexOf("\n") + 1);
    if (whole.split("\n").length !== lines || p.done) {
      lines = whole.split("\n").length;
      mm.picks = await vow.mood_songs_from(whole, mm.near);
      checkSongs(mm.picks, renderSpot);
    }
    if (p.done) { mm.stream = 0; if (p.error) mm.error = p.error; }
    renderSpot();
    if (!p.done) await wait(250);
  }
}

$("moodmap-open").onclick = openMoodMap;
onArrive("moodmap", { close: closeMoodMap });
$("mm-more").onclick = placeMore;
$("mm-find").onclick = findMoodPicks;
$("mm-radio").onclick = startRadio;
for (const b of document.querySelectorAll("#mm-way button")) b.onclick = () => {
  mm.way = b.dataset.way;
  if (mm.way === "drift" && Math.hypot(mm.to.e - mm.spot.e, mm.to.b - mm.spot.b) < 2)   // a ring away from the dot
    mm.to = { e: mm.spot.e > 5 ? mm.spot.e - 4 : mm.spot.e + 4, b: mm.spot.b > 5 ? mm.spot.b - 3 : mm.spot.b + 3 };
  if (mm.redrawWay) mm.redrawWay();
  renderRadio();
};
for (const b of document.querySelectorAll("#mm-long button")) b.onclick = () => { mm.minutes = Number(b.dataset.min); renderRadio(); };
$("mm-new").onchange = () => { mm.mixNew = $("mm-new").checked; renderRadio(); };

// ---------- placing songs in the background (Settings turns it on) ----------

// While on, songs heard without a sound card get one, newest first, one at a time with a pause between, so the
// map is full when it opens. It steps aside while the map's own Place button is running, and rests when there
// is nothing left or the model cannot be reached.
const mapBg = { on: false, running: false, placed: 0, said: "" };

function showMapBackground() {
  for (const b of document.querySelectorAll("#map-background button")) b.setAttribute("aria-checked", String((b.dataset.on === "1") === mapBg.on));
  $("map-background-said").hidden = !mapBg.said;
  $("map-background-said").textContent = mapBg.said;
}

async function placeInBackground() {
  if (mapBg.running) return;
  mapBg.running = true;
  const wanted = () => mapBg.on && !mm.mapping;
  try {
    while (mapBg.on) {
      if (mm.mapping) { await wait(5000); continue; }
      const list = await vow.mood_songs().catch(() => []);
      const todo = list.filter(s => !s.card && !isProgramme(s));
      if (!todo.length) { mapBg.said = mapBg.placed ? `Every song is on the map (${mapBg.placed} placed in the background).` : "Every song is on the map."; showMapBackground(); await wait(60000); continue; }
      const s = todo[0];
      mapBg.said = `Placing “${s.title}” (${todo.length} to go).`;
      showMapBackground();
      const r = await askCard(asTrack(s), wanted);
      if (r.error) { mapBg.said = WHY[r.error] || `Resting: ${r.error}`; showMapBackground(); await wait(10 * 60000); continue; }
      if (!r.card) { mapBg.said = `Couldn’t place “${s.title}”; trying again later.`; showMapBackground(); await wait(10 * 60000); continue; }
      {
        mapBg.placed += 1;
        mapBg.said = todo.length > 1 ? `${todo.length - 1} songs left to place.` : "Every song is on the map.";
        showMapBackground();
        const shown = mm.songs.find(x => x.title === s.title && x.artist === s.artist);
        if (shown && !$("moodmap").hidden) { try { shown.card = JSON.parse(r.card); shown.fresh = true; } catch (_) {} renderMoodMap(); }
      }
      await wait(5000);
    }
  } finally {
    mapBg.running = false;
  }
}

vow.map_in_background().then(on => { mapBg.on = on; showMapBackground(); if (on) placeInBackground(); }).catch(() => {});
for (const b of document.querySelectorAll("#map-background button")) {
  b.onclick = async () => {
    mapBg.on = await vow.set_map_in_background(b.dataset.on === "1").catch(() => mapBg.on);
    if (!mapBg.on) mapBg.said = "";
    showMapBackground();
    if (mapBg.on) placeInBackground();
  };
}
