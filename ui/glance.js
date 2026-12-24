/* The mood map and the evening line in small, on Find: your own songs and the line as it stands, each opening its
   full screen. Drawn by the same rules as the full ones (moodmap.js, shape.js), and again only when something in
   them has changed. */

const GLANCE_FOOT = 20;            // kept under the evening line for its clock

const glanceBox = (w, h) => svg("svg", { viewBox: `0 0 ${w} ${h}`, width: w, height: h, "aria-hidden": "true" });

// The names of your places: this run's, or those kept from the last time the map was open
const placeNames = () => mm.places.length ? mm.places : placed().length < PLACES_FROM ? [] : JSON.parse(localStorage.getItem("volyme.places") || "[]");

function mapGlance(w, h) {
  const box = glanceBox(w, h), songs = placed(), now = current()?.track;
  const inset = IN / (SIZE - 2 * PAD), x = b => w * (inset + (1 - 2 * inset) * b / 10), y = e => h * (1 - inset - (1 - 2 * inset) * e / 10);
  if (songs.length) svg("image", { href: field(), x: 0, y: 0, width: w, height: h, preserveAspectRatio: "none", class: "terrain" }, box);
  svg("line", { x1: w / 2, x2: w / 2, y1: 0, y2: h, class: "axis" }, box);
  svg("line", { x1: 0, x2: w, y1: h / 2, y2: h / 2, class: "axis" }, box);
  const word = (tx, ty, text, cls, anchor) => { svg("text", { x: tx, y: ty, class: cls, "text-anchor": anchor }, box).textContent = text; };
  if (!songs.length) for (const [tx, ty, text, anchor] of [[14, 24, "Brooding", "start"], [w - 14, 24, "Euphoric", "end"], [14, h - 14, "Melancholy", "start"], [w - 14, h - 14, "Sunny", "end"]]) word(tx, ty, text, "corner", anchor);
  const spot = s => { const [dx, dy] = nudge(key(s)); return { cx: x(s.card.scores.brightness) + dx * 3, cy: y(s.card.scores.energy) + dy * 2 }; };
  for (const s of songs) svg("circle", { ...spot(s), r: 1.8 + Math.min(s.plays, 8) * .2, class: "song", style: `--mood: ${moodOf(s)}` }, box);
  const here = now && songs.find(s => sameTrack(s, now));
  if (here) svg("circle", { ...spot(here), r: 5, class: "now", style: `--mood: ${moodOf(here)}` }, box);
  const rows = [];                                                  // a name that would sit on another is left for the full map
  for (const p of placeNames()) {
    const half = p.name.length * 3.3 + 4, tx = Math.max(half + 6, Math.min(w - half - 6, x(p.b))), ty = Math.max(18, Math.min(h - 10, y(p.e) + 4));
    if (rows.some(o => Math.abs(o.ty - ty) < 16 && Math.abs(o.tx - tx) < o.half + half)) continue;
    rows.push({ tx, ty, half });
    word(tx, ty, p.name, "name", "middle");
  }
  return box;
}

function lineGlance(w, h) {
  const box = glanceBox(w, h), defs = svg("defs", {}, box), L = 16, R = w - L, B = h - GLANCE_FOOT - 4, T = 22;
  const x = m => L + (R - L) * m / eve.minutes, y = e => B - (B - T) * e / 10, ink = shapeInk(defs, "glance-ink", x), line = shapeLine(x, y);
  svg("path", { d: `${line}L${R} ${B}L${L} ${B}Z`, fill: ink, class: "under" }, box);
  for (const s of songsAlong(0)) if (s.song) svg("circle", { cx: x(s.min), cy: y(feelAt(s.min).e + (s.song.card.scores.energy - feelAt(s.min).e) * .45), r: 2.6, class: "song", style: `--mood: ${moodOf(s.song)}` }, box);
  svg("path", { d: line, class: "line", stroke: ink }, box);
  for (const t of eve.turns) svg("circle", { cx: x(t.at), cy: y(t.energy), r: 4, class: "knob" }, box);
  if (eve.on) svg("circle", { cx: x(gone()), cy: y(feelAt(gone()).e), r: 6, class: "now", style: "--mood: var(--accent)" }, box);
  for (const [m, anchor] of [[0, "start"], [eve.minutes, "end"]]) svg("text", { x: x(m), y: h - 8, class: "tick", "text-anchor": anchor }, box).textContent = !m && !eve.on ? "Now" : clockAt(m);
  return box;
}

function drawGlance(id, sig, draw) {
  const area = $(id), w = area.clientWidth, h = area.clientHeight, all = `${w}x${h} ${sig}`;
  if (!w || area.dataset.sig === all) return;
  area.classList.toggle("first", !area.dataset.sig);               // it fades in once; after that only what changed is seen to
  area.dataset.sig = all;
  area.replaceChildren(draw(w, h));
}

function renderGlances() {
  if ($("find").hidden) return;
  if (!eve.turns.length) firstShape();
  const n = placed().length, names = placeNames(), feel = `${n} ${mm.songs.length} ${n && JSON.stringify(placed().at(-1).card.scores)}`;
  $("map-glance-said").textContent = !n ? "Fills in as you listen" : `${n.toLocaleString("en-GB")} ${n === 1 ? "song" : "songs"}${names.length ? ` in ${names.length} places` : ", by feel"}`;
  $("line-glance-said").textContent = eve.on ? [eve.name, turnAt(gone()).label].filter(Boolean).join(" · ") : eve.name || "Say how it should go";
  drawGlance("map-glance", `${feel} ${names.map(p => p.name)} ${key(current()?.track || { title: "", artist: "" })}`, mapGlance);
  drawGlance("line-glance", `${feel} ${eve.minutes} ${JSON.stringify(eve.turns)} ${eve.on ? Math.floor(gone()) : clockAt(0)}`, lineGlance);
}

// Your songs and their cards, read each time Find opens
async function loadGlances() {
  renderGlances();
  mm.songs = withCards(await vow.mood_songs().catch(() => []));
  renderGlances();
}

new ResizeObserver(renderGlances).observe($("map-glance"));
