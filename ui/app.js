// The page draws and reacts; Vow finds the speakers and talks to them. vow.* is written by vowc --app.
const $ = id => document.getElementById(id);

let speaker = "";          // any one speaker; it knows about all the others
let home = null;           // the last vow.state(): groups, rooms, tracks
let focus = "";            // the group on screen, by coordinator id
let favorites = null;
let savedSongs = [];       // the saved songs list, oldest first, as Vow keeps it
let spotifyAccount = "nokey";     // "in" once signed in to Spotify, "again" if that sign-in can't use Liked Songs, "more" if it can't read top tracks (see extras.js)
let dislikedSongs = [];    // the songs turned down with the minus, oldest first
const isDisliked = t => Boolean(t.title) && dislikedSongs.some(x => x.title === t.title && x.artist === t.artist);
let failures = 0;
let polling = false;
let drag = null;           // a room being dragged: for its volume, or to another group
let clock = { at: 0, pos: 0 };     // where the track was at the last poll, so time moves between polls
let polledAt = 0;                  // when that poll came
const holds = new Map();           // what the person is changing right now: the speakers' value waits
const art = new Map();             // url -> data: URL, or a promise of one
const tones = new Map();           // data: URL -> its palette: base, deep and accent colours

// ---------- helpers ----------

// Vow opens links on a computer; where it cannot (iOS runs no commands) the page opens them itself
const openOutside = url => window.open(url, "_blank");
const openLink = url => vow.open_link(url).then(ok => ok || openOutside(url), () => openOutside(url));
const openSong = (service, title, artist) => vow.open_song(service, title, artist)
  .then(ok => ok || vow.song_link(service, title, artist).then(openOutside)).catch(() => {});

const hold = (key, ms = 2500) => holds.set(key, Date.now() + ms);
const held = key => (holds.get(key) || 0) > Date.now();
const playing = g => g.state === "PLAYING" || g.state === "TRANSITIONING";
const live = g => g.track.duration === 0;
// This Mac is a room like the others, but Sonos can't group it or hand it a queue
const isMac = x => Boolean(x) && x.host === "mac";
const isMusic = t => t.service === "Spotify" || t.service === "Apple Music";
const current = () => home && home.groups.find(g => g.id === focus);
const groupOf = roomId => home.groups.find(g => g.rooms.some(r => r.id === roomId));
const names = g => g.rooms.map(r => r.name).join(" · ");
// Groups in a steady order whatever order the speakers list them in, so nothing jumps when they regroup
const firstName = g => g.rooms.map(r => r.name).sort()[0];
const byName = (a, b) => firstName(a).localeCompare(firstName(b));

function hms(s) {
  s = Math.max(0, Math.floor(s));
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function fill(range) { range.style.setProperty("--fill", `${(Number(range.value) / (Number(range.max) || 1)) * 100}%`); }

// Album art comes through Vow (the page has no network): fetched once per URL. Gives the data: URL, or "" for now.
function picture(url) {
  if (!url) return "";
  const got = art.get(url);
  if (typeof got === "string") return got;
  if (!got) art.set(url, vow.art(url).catch(() => "").then(decodes).then(d => { art.set(url, d); render(); return d; }));
  return "";
}

// The colours of a picture: the ground it most covers (made dark enough for white type), a second
// ground for depth, and its most vivid colour as the accent. The page is painted from these.
const BLANK = { base: [28, 28, 30], deep: [12, 12, 14], accent: [235, 235, 240] };
const hue = ([r, g, b]) => {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min || 1;
  const h = max === r ? (g - b) / d : max === g ? 2 + (b - r) / d : 4 + (r - g) / d;
  return (h * 60 + 360) % 360;
};
const sat = ([r, g, b]) => { const max = Math.max(r, g, b); return max ? (max - Math.min(r, g, b)) / max : 0; };
const lum = ([r, g, b]) => 0.299 * r + 0.587 * g + 0.114 * b;
const toLum = (c, target) => { const k = target / Math.max(lum(c), 1); return c.map(v => Math.round(Math.min(255, v * k))); };
const css = c => `rgb(${c.join(" ")})`;

function palette(data) {
  if (!data) return BLANK;
  if (tones.has(data)) return tones.get(data);
  tones.set(data, BLANK);
  const img = new Image();
  img.onload = () => {
    const c = document.createElement("canvas");
    c.width = c.height = 24;
    const x = c.getContext("2d");
    x.drawImage(img, 0, 0, 24, 24);
    const px = x.getImageData(0, 0, 24, 24).data;
    const buckets = new Map();
    for (let i = 0; i < px.length; i += 4) {
      const key = (px[i] >> 5) * 64 + (px[i + 1] >> 5) * 8 + (px[i + 2] >> 5);
      const b = buckets.get(key) || { n: 0, c: [0, 0, 0] };
      b.n++; b.c[0] += px[i]; b.c[1] += px[i + 1]; b.c[2] += px[i + 2];
      buckets.set(key, b);
    }
    const cols = [...buckets.values()].map(b => ({ n: b.n, c: b.c.map(v => v / b.n) }));
    const ground = cols.reduce((a, b) => (b.n * (1 + sat(b.c)) > a.n * (1 + sat(a.c)) ? b : a));
    const far = cols.filter(b => Math.abs(hue(b.c) - hue(ground.c)) > 30 || Math.abs(lum(b.c) - lum(ground.c)) > 60);
    const second = far.length ? far.reduce((a, b) => (b.n > a.n ? b : a)) : ground;
    const lit = cols.filter(b => lum(b.c) > 50 && b.n > 2);
    const vivid = lit.length ? lit.reduce((a, b) => (sat(b.c) * Math.sqrt(b.n) > sat(a.c) * Math.sqrt(a.n) ? b : a)) : ground;
    tones.set(data, {
      base: toLum(ground.c, Math.min(58, lum(ground.c))),
      deep: toLum(second.c, Math.min(26, lum(second.c))),
      accent: sat(vivid.c) > 0.2 ? toLum(vivid.c, 175) : [235, 235, 240],
    });
    render();
  };
  img.src = data;
  return tones.get(data);
}

// One call at a time per control: the newest value waits while the last is on its way. The first thing each sends
// is the address it goes to, so a speaker that doesn't take it can be named.
function throttle(send) {
  let busy = false, next = null;
  return async function go(...args) {
    if (busy) { next = args; return; }
    busy = true;
    if (await send(...args).catch(() => false) === false) { letGoOf(args[0]); say(noAnswer(roomsAt(args[0]))); }
    busy = false;
    if (next) { const a = next; next = null; go(...a); }
  };
}
// A volume the speakers didn't take: the page stops holding it and shows their own again
function letGoOf(hosts) {
  holds.delete("gvol");
  for (const r of everyRoom()) if (hosts.split(",").includes(r.host)) holds.delete(`room:${r.id}`);
  refresh();
}
const roomsAt = hosts => everyRoom().filter(r => hosts.split(",").includes(r.host)).map(r => r.name).join(" + ") || "The speaker";
const sendRoom = throttle((host, v) => vow.set_volume(host, v));
const sendGroup = throttle((host, v) => vow.set_group_volume(host, v));

async function act(promise) {
  if (await promise.catch(() => false) === false) say("That didn't work. Try again in a moment.");
  refresh();
}

// ---------- drawing ----------

function render() {
  if (!home) return;
  if (!current()) focus = (home.groups.find(playing) || home.groups[0] || { id: "" }).id;
  renderNow();
  if (!drag) renderHouse();
  renderRooms();
  syncMutes();
  if (!$("library").hidden) renderLibrary();
  if (!$("saved").hidden) renderSaved();
  if (!$("moodmap").hidden) moodMapFollows();
  if (!$("moments").hidden) renderMoments();
  if (typeof mediaSync === "function") mediaSync();   // mediakeys.js
  if (typeof habitSync === "function") habitSync();   // habits.js
  if (typeof djSync === "function") djSync();         // dj.js
  if (typeof shapeFollows === "function") shapeFollows();  // shape.js
  if (typeof showFollows === "function") showFollows();   // show.js
  if (typeof radioSync === "function") radioSync();   // radio.js
  renderFind();
  renderPlayer();
}

// the rooms playing, and quietly after them the service it comes from (with its mark when there is one)
const MARKS = { "Spotify": "spotify", "Apple Music": "apple" };
function showWhere(g) {
  const s = g.track.service || "";
  const where = $("where");
  if (where.dataset.shown === `${names(g)}|${s}`) return;
  where.dataset.shown = `${names(g)}|${s}`;
  where.replaceChildren(names(g));
  if (!s) return;
  const via = el("span", "via");
  if (MARKS[s]) via.innerHTML = `<svg aria-hidden="true"><use href="#i-${MARKS[s]}"/></svg>`;
  via.append(s);
  where.append(via);
}

// Move to: the music of the rooms on screen goes to another room, and these go quiet. Offered while there
// is a song to move and a room to take it.
function showMove(g) {
  const others = home.groups.flatMap(o => o.id === g.id || ((isMac(g) || isMac(o)) && !canCross(g)) ? [] : o.rooms).sort((a, b) => a.name.localeCompare(b.name));
  const sig = g.track.title && others.length ? `${g.id}|${others.map(r => r.id).join(",")}` : "";
  const move = $("move");
  move.hidden = !sig;
  if (move.dataset.sig === sig) return;
  move.dataset.sig = sig;
  move.replaceChildren(new Option("Move to", "", true, true), ...others.map(r => new Option(r.name, r.id)));
}

$("move").onchange = () => {
  const g = current(), to = $("move").value;
  $("move").value = "";
  const room = to && home.groups.flatMap(o => o.rooms).find(r => r.id === to);
  if (g && room) isMac(g) || isMac(room) ? crossOver(g, groupOf(room.id)) : moveMusic(g, room);
};

// A cover drawn for a track with no picture (radio, a line-in, a song no one has art for): the station or
// artist set large on a gradient of its own colour, so the page always has a cover and a colour to wear.
// The same name always gets the same cover, so a station's cover holds still from song to song.
const made = new Map();
function madeCover(big, small) {
  const key = `${big}\n${small}`;
  if (made.has(key)) return made.get(key);
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.codePointAt(0)) % 360;
  const N = 600, c = document.createElement("canvas");
  c.width = c.height = N;
  const x = c.getContext("2d");
  const ground = x.createLinearGradient(0, 0, N, N);
  ground.addColorStop(0, `hsl(${h} 46% 34%)`);
  ground.addColorStop(1, `hsl(${(h + 38) % 360} 52% 11%)`);
  x.fillStyle = ground; x.fillRect(0, 0, N, N);
  const light = x.createRadialGradient(N * .22, N * .18, 0, N * .22, N * .18, N * .75);
  light.addColorStop(0, `hsl(${(h + 12) % 360} 70% 62% / .45)`);
  light.addColorStop(1, `hsl(${h} 70% 62% / 0)`);
  x.fillStyle = light; x.fillRect(0, 0, N, N);
  const font = getComputedStyle(document.body).fontFamily;
  const pad = 46;
  x.fillStyle = "rgba(255,255,255,.62)";
  x.font = `600 21px ${font}`;
  if ("letterSpacing" in x) x.letterSpacing = "3px";
  x.fillText((small || "").toUpperCase().slice(0, 34), pad, pad + 16);
  if ("letterSpacing" in x) x.letterSpacing = "-1px";
  // the name, as large as fits in three lines
  const words = (big || "Volyme").split(/\s+/);
  let size = 92, lines = [];
  for (; size >= 40; size -= 4) {
    x.font = `650 ${size}px ${font}`;
    lines = [];
    let line = "";
    for (const w of words) {
      const next = line ? `${line} ${w}` : w;
      if (x.measureText(next).width <= N - pad * 2 || !line) line = next; else { lines.push(line); line = w; }
    }
    lines.push(line);
    if (lines.length <= 3 && lines.every(l => x.measureText(l).width <= N - pad * 2)) break;
  }
  x.fillStyle = "#fff";
  lines.slice(0, 3).forEach((l, i, all) => x.fillText(l, pad, N - pad - (all.length - 1 - i) * size * 1.04));
  const d = c.toDataURL("image/jpeg", .9);
  made.set(key, d);
  return d;
}

// The cover to show for a track: its own picture, else one found by its title and artist, else one drawn for
// it. null while a picture is still on its way, so the one showing stays until the next is ready: the cover
// never goes blank between songs.
function nowCover(g) {
  const t = g.track;
  if (t.art) {
    const d = picture(t.art);
    if (d) return d;
    if (typeof art.get(t.art) !== "string") return null;              // still loading
  }
  if (t.title && !live(g)) {
    const key = `${t.title}\n${t.artist}`;
    const got = covers.get(key);
    if (got) return got;
    if (typeof got !== "string") { coverFor({ title: t.title, artist: t.artist }).then(() => render()); return null; }
  }
  if (!t.title) return madeCover(names(g), "");
  return live(g) ? madeCover(t.source || t.artist || t.title, "Live radio") : madeCover(t.artist || t.title, t.album || t.source || "");
}

// Puts a cover up. The one leaving fades out on top of the one arriving, so the cover is never empty; the very
// first one settles in. With nothing yet to show, a soft shimmer holds its place.
function showCover(data) {
  const before = $("art").dataset.src || "";
  $("art").dataset.src = data;
  for (const id of ["art", "reflection"]) {
    $(id).style.backgroundImage = data ? `url("${data}")` : "";
    $(id).classList.toggle("waiting", !data);
  }
  if (!data) return;
  if (before) {
    const leaving = el("div", "art art-leaving");
    leaving.style.backgroundImage = `url("${before}")`;
    leaving.classList.toggle("paused", $("art").classList.contains("paused"));
    $("art").after(leaving);
    leaving.addEventListener("animationend", () => leaving.remove());
    setTimeout(() => leaving.remove(), 1500);
  } else {
    for (const id of ["art", "reflection"]) { $(id).classList.remove("arrive"); void $(id).offsetWidth; $(id).classList.add("arrive"); }
  }
}

function renderNow() {
  const g = current();
  if (!g) return;
  const t = g.track, soon = starting.get(g.id);
  const next = nowCover(g);
  const data = next === null ? ($("art").dataset.src || "") : next;
  const p = palette(data);
  const root = document.documentElement.style;
  root.setProperty("--base", css(p.base)); root.setProperty("--deep", css(p.deep)); root.setProperty("--accent", css(p.accent));
  if ($("art").dataset.src !== data) showCover(data);
  $("art").classList.toggle("paused", !playing(g));
  showWhere(g);
  showMove(g);
  // a new song: its name settles in, line by line, rather than swapping in place
  const song = `${g.id}|${soon?.name || t.title}|${t.artist}`;
  if ($("title").dataset.song !== song) {
    const first = !$("title").dataset.song;
    $("title").dataset.song = song;
    if (!first) for (const id of ["title", "artist", "album"]) { $(id).classList.remove("swap"); void $(id).offsetWidth; $(id).classList.add("swap"); }
  }
  $("title").textContent = soon?.name || t.title || "Nothing playing";
  $("artist").textContent = soon?.name ? "Starting…" : t.artist;
  $("album").textContent = !soon?.name && t.album !== t.title ? t.album : "";
  $("stage").classList.toggle("starting", Boolean(soon));
  $("picks").hidden = Boolean(t.title || soon);
  const lined = readySets()[0];
  $("pick-ready").hidden = !lined;
  $("pick-why").textContent = lined ? lined.why : "";
  if (lined) $("pick-ready").textContent = `Play ${lined.name}`;
  $("pick").classList.toggle("second", Boolean(lined));
  const kept = t.title && savedSongs.some(x => x.title === t.title && x.artist === t.artist);
  $("keep").hidden = !t.title;
  $("notes-open").hidden = $("like-this").hidden = !t.title;
  $("keep").classList.toggle("kept", Boolean(kept));
  showKept(Boolean(kept));
  $("nope").hidden = !t.title;
  $("nope").classList.toggle("on", isDisliked(t));
  $("nope").setAttribute("aria-pressed", String(isDisliked(t)));
  $("nope").dataset.tip = isDisliked(t) ? "Not for me (again to undo)  −" : "Not for me  −";
  showLike(t);
  showMoments(g);
  document.title = t.title ? `${t.title} · ${t.artist || t.source || "Volyme"}` : "Volyme";

  const on = playing(g);
  const icon = on ? "#i-pause" : "#i-play", use = $("toggle").querySelector("use");
  if (use.getAttribute("href") !== icon) {
    use.setAttribute("href", icon);
    const svg = $("toggle").querySelector("svg");
    svg.classList.remove("turn"); void svg.getBoundingClientRect(); svg.classList.add("turn");
  }
  $("toggle").classList.toggle("paused", !on);
  $("toggle").setAttribute("aria-label", on ? "Pause" : "Play");
  for (const id of ["prev", "next", "shuffle", "repeat"]) $(id).disabled = live(g);
  for (const id of ["shuffle", "repeat"]) if (isMac(g) && !isMusic(g.track)) $(id).disabled = true;   // only the music apps have these
  $("queue-open").hidden = isMac(g);
  $("shuffle").setAttribute("aria-pressed", String(g.shuffle));
  $("repeat").setAttribute("aria-pressed", String(g.repeat !== "none"));
  $("repeat").textContent = g.repeat === "one" ? "Repeat one" : "Repeat";
  $("time").classList.toggle("live", live(g));
  $("time").classList.toggle("none", !t.title);
  tick();
  if (!held("gvol")) { $("gvol").value = g.volume; $("gvoln").textContent = g.volume; fill($("gvol")); }
}

function tick() {
  const g = current();
  if (!g) return;
  if (live(g)) { $("pos").textContent = !g.track.title ? "" : playing(g) ? "Live" : "Paused"; momentTick(g, 0); return; }
  const pos = Math.min(g.track.duration, clock.pos + (playing(g) ? (Date.now() - clock.at) / 1000 : 0));
  momentTick(g, pos);
  $("done").style.width = `${(pos / g.track.duration) * 100}%`;
  $("pos").textContent = hms(pos);
  $("left").textContent = "-" + hms(g.track.duration - pos);
}

function roomTile(r, g) {
  const tile = el("div", "room" + (r.muted ? " muted" : ""));
  tile.dataset.room = r.id;
  tile.style.setProperty("--vol", `${r.volume}%`);
  const name = el("div", "name");
  name.append(kindIcon(r), el("span", "fits", r.name));
  tile.append(name);
  const row = el("div", "row");
  row.append(el("span", "vol", String(r.volume)));
  const mute = muteButton(r, "mute", tile);
  const tune = el("button", "eq-btn" + (eqState.room?.id === r.id && !$("eq").hidden ? " on" : ""));
  tune.innerHTML = TUNE_ICON;
  tune.dataset.tip = "Bass, treble and loudness";
  tune.setAttribute("aria-label", `${r.name}'s bass, treble and loudness`);
  tune.onpointerdown = e => e.stopPropagation();
  tune.onclick = () => ($("eq").hidden || eqState.room?.id !== r.id ? openEq(r, tune) : closeEq());
  const acts = el("span", "acts");
  acts.append(...(isMac(r) ? [mute] : [tune, mute]));
  row.append(acts);
  tile.append(row);
  if (g.rooms.length > 1) {
    const out = el("button", "eject");
    out.title = "Play on its own";
    out.setAttribute("aria-label", `Take ${r.name} out of the group`);
    out.innerHTML = '<svg class="icon"><use href="#i-eject"/></svg>';
    out.onpointerdown = e => e.stopPropagation();
    out.onclick = () => regroup(r, "");
    tile.append(out);
  }
  tile.onpointerdown = e => startDrag(e, tile, r, g);
  return tile;
}

// The EQ: three faders whose knobs slide when pointed at, and stay moved while the room's sound is open
const TUNE_ICON = '<svg class="icon tune-icon" viewBox="0 0 24 24" aria-hidden="true"><path class="rails" d="M6 3v18M12 3v18M18 3v18"/>' +
  '<path class="knob k1" d="M4 14h4"/><path class="knob k2" d="M10 8h4"/><path class="knob k3" d="M16 16h4"/></svg>';

// A room's mute (its icon is MUTE_ICON, icons.js): it changes in place, so the move is seen, and the speakers'
// answer waits a moment so a slow speaker cannot undo it.
function muteLabel(b, r) {
  b.dataset.tip = r.muted ? "Unmute" : "Mute";
  b.setAttribute("aria-label", `${r.muted ? "Unmute" : "Mute"} ${r.name}`);
  b.setAttribute("aria-pressed", String(r.muted));
}

function muteButton(r, cls, holder) {
  const b = el("button", cls);
  b.innerHTML = MUTE_ICON;
  muteLabel(b, r);
  b.onpointerdown = e => e.stopPropagation();
  b.onclick = () => {
    const now = (groupOf(r.id) && groupOf(r.id).rooms.find(x => x.id === r.id)) || r;
    now.muted = !now.muted;
    hold(`mute:${r.id}`);
    holder.classList.toggle("muted", now.muted);
    muteLabel(b, now);
    const was = !now.muted;
    tell(r.name, () => vow.set_mute(r.host, now.muted), () => { holds.delete(`mute:${r.id}`); now.muted = was; }, () => muteRooms([now], !was));
  };
  return b;
}

// Mutes or unmutes several rooms together (a group, or every room): each changes in place, held until the
// speakers catch up, and the speakers are told all at once.
function muteRooms(rooms, muted) {
  const was = rooms.map(r => [r, r.muted]);
  for (const r of rooms) {
    r.muted = muted;
    hold(`mute:${r.id}`);
    for (const n of document.querySelectorAll(`[data-room="${r.id}"]`)) {
      n.classList.toggle("muted", muted);
      const b = n.querySelector(".mute, .rmute");
      if (b) muteLabel(b, r);
    }
  }
  syncMutes();
  tell(rooms.length === everyRoom().length ? "Not every room" : rooms.map(r => r.name).join(" + "), () => vow.set_mutes(rooms.map(r => r.host).join(","), muted),
    () => { for (const [r, before] of was) { holds.delete(`mute:${r.id}`); r.muted = before; } }, () => muteRooms(rooms, muted));
}

const everyRoom = () => home ? home.groups.flatMap(g => g.rooms) : [];
const allMuted = rooms => rooms.length > 0 && rooms.every(r => r.muted);

// The mute for a whole group (one of two rooms or more): on when every room in it is muted.
function groupMuteLabel(b, g) {
  const on = allMuted(g.rooms);
  b.classList.toggle("muted", on);
  b.dataset.tip = on ? "Unmute this group" : "Mute this group";
  b.setAttribute("aria-label", `${on ? "Unmute" : "Mute"} ${g.rooms.map(r => r.name).join(", ")}`);
  b.setAttribute("aria-pressed", String(on));
}
function groupMute(g) {
  if (g.rooms.length < 2) return null;
  const b = el("button", "gmute");
  b.innerHTML = MUTE_ICON;
  b.dataset.mutes = g.id;
  groupMuteLabel(b, g);
  b.onpointerdown = e => e.stopPropagation();
  b.onclick = e => { e.stopPropagation(); muteRooms(g.rooms, !allMuted(g.rooms)); };
  return b;
}

// Every mute that covers more than one room, drawn from the rooms as they are now
function syncMutes() {
  for (const b of document.querySelectorAll("[data-mutes]")) {
    const g = home.groups.find(x => x.id === b.dataset.mutes);
    if (g) groupMuteLabel(b, g);
  }
  const all = $("mute-all"), on = allMuted(everyRoom());
  all.classList.toggle("muted", on);
  all.dataset.tip = on ? "Unmute every room  M" : "Mute every room  M";
  all.setAttribute("aria-label", on ? "Unmute every room" : "Mute every room");
  all.setAttribute("aria-pressed", String(on));
}
function muteAll() { const rooms = everyRoom(); if (rooms.length) muteRooms(rooms, !allMuted(rooms)); }

// Puts a group on screen, its clock running from where its own song was at the last poll.
function showGroup(g) {
  if (g.id !== focus) clock = { at: polledAt, pos: g.track.position };
  focus = g.id;
  render();
}

// The cover beside a group's name: the one that came with its song, or one found for it.
const smallCover = g => (g.track.art ? picture(g.track.art) : g.track.title && !live(g) ? nowCover(g) : "") || "";

// A group's label: its cover and what it is playing, so a group reads as one thing; a click puts it on screen.
function groupHead(g) {
  const head = el("button", "ghead");
  const data = smallCover(g);
  const art = el("i", "gart");
  if (data) art.style.backgroundImage = `url("${data}")`;
  const what = g.track.title ? g.track.title : "Nothing playing";
  head.append(art, el("span", "gwhat", playing(g) || !g.track.title ? what : `${what} · paused`));
  head.title = `${g.rooms.map(r => r.name).join(", ")}: ${what}`;
  head.onclick = () => showGroup(g);
  return head;
}

// What each room's speaker is (its model, and the kind that picks its icon), asked once per room this session
const speakers = new Map();
function kindIcon(r) {
  const known = speakers.get(r.id);
  if (!known) {
    speakers.set(r.id, { model: "", kind: "" });
    vow.speaker(r.host).then(s => { if (s.kind) { speakers.set(r.id, s); roomsDrawn = ""; render(); } else speakers.delete(r.id); }).catch(() => speakers.delete(r.id));
  }
  const s = speakers.get(r.id);
  const i = svgIcon(`#i-kind-${s.kind || "speaker"}`);
  i.classList.add("kind");
  if (!s.kind) i.classList.add("unknown");
  if (s.model) i.append(Object.assign(document.createElementNS("http://www.w3.org/2000/svg", "title"), { textContent: s.model }));
  return i;
}

// An icon from the page's set, as an element
function svgIcon(href) {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("class", "icon");
  s.setAttribute("aria-hidden", "true");
  const u = document.createElementNS("http://www.w3.org/2000/svg", "use");
  u.setAttribute("href", href);
  s.append(u);
  return s;
}

// Evens out a group's speakers: every room to their average, so the group sounds as loud as before but alike in
// every room. Only offered when the rooms differ by more than a couple of steps.
function evenOut(g) {
  const levels = g.rooms.map(r => r.volume);
  if (keepEven || g.rooms.length < 2 || Math.max(...levels) - Math.min(...levels) <= 2) return null;
  const to = Math.round(levels.reduce((a, b) => a + b, 0) / levels.length);
  const b = el("button", "even");
  b.setAttribute("aria-label", `Set every speaker in this group to ${to}`);
  b.dataset.tip = `Even out: every speaker to ${to}`;
  b.append(svgIcon("#i-even"), el("span", "", "Even out"));
  b.onclick = e => {
    e.stopPropagation();
    for (const r of g.rooms) setRoom(r, to);
    roomsDrawn = "";
    render();
  };
  return b;
}

function renderHouse() {
  $("hint-join").hidden = everyRoom().length < 2;
  const was = new Map();   // where each group and room was drawn
  for (const n of $("groups").querySelectorAll("[data-group], [data-room]"))
    was.set(n.dataset.room ? `r:${n.dataset.room}` : `g:${n.dataset.group}`, n.getBoundingClientRect());
  $("groups").replaceChildren(...[...home.groups].sort(byName).map(g => {
    const box = el("div", "group" + (g.id === focus ? " focus" : "") + (playing(g) ? " playing" : ""));
    box.dataset.group = g.id;
    const top = el("div", "gtop");
    top.append(groupHead(g));
    const even = evenOut(g);
    if (even) top.append(even);
    const mute = groupMute(g);
    if (mute) top.append(mute);
    box.append(top);
    const tiles = el("div", "tiles");
    g.rooms.forEach(r => tiles.append(roomTile(r, g)));
    box.append(tiles);
    return box;
  }));
  if (was.size && !matchMedia("(prefers-reduced-motion: reduce)").matches) glide(was);
  tickers($("groups"));
}

// A room's name too long for its tile drifts across to show the rest, rests, and drifts back, like a ticker.
// The tiles are drawn afresh every few seconds, so the drift keeps time with the clock, not with the drawing.
function tickers(root) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  for (const box of root.querySelectorAll(".fits")) {
    const text = box.firstChild.nodeType === 1 ? box.firstChild : null;
    if (text) box.replaceChildren(text.textContent);                       // measure the name alone
    box.classList.remove("ticker");
    const over = box.scrollWidth - box.clientWidth;
    if (over < 2 || !box.clientWidth) continue;
    const seconds = 5 + over / 12;                                          // slow enough to read
    const run = el("span", "", box.textContent);
    box.replaceChildren(run);
    box.classList.add("ticker");
    box.style.setProperty("--over", `-${over + 12}px`);
    box.style.setProperty("--for", `${seconds}s`);
    box.style.setProperty("--at", `-${(Date.now() / 1000) % seconds}s`);
  }
}
addEventListener("resize", () => { tickers($("groups")); tickers($("room-list")); });

// ---------- the rooms on a phone: their own view, one slim row per room, as many rooms as a house has ----------

const roomsShape = () => [...home.groups].sort(byName).map(g => g.id + ":" + g.rooms.map(r => r.id).join(",")).join("|");
let roomsDrawn = "";

function roomRow(r, g) {
  const row = el("div", "rrow" + (r.muted ? " muted" : ""));
  row.dataset.room = r.id;
  const name = el("span", "rname");
  name.append(kindIcon(r), el("span", "fits", r.name));
  row.append(name);
  const vol = el("input");
  vol.type = "range"; vol.min = 0; vol.max = 100; vol.value = r.volume;
  vol.setAttribute("aria-label", `${r.name} volume`);
  fill(vol);
  const n = el("span", "rvol", String(r.volume));
  vol.oninput = () => {
    r.volume = Number(vol.value); n.textContent = vol.value; fill(vol);
    hold(`room:${r.id}`);
    if (evenGroup(g)) setEven(g, r.volume); else sendRoom(r.host, r.volume);
  };
  const mute = muteButton(r, "rmute", row);
  // moving a room: the system picker lists the other groups, and "On its own" when it has company
  const move = el("select", "rmove");
  move.setAttribute("aria-label", `Move ${r.name}`);
  move.append(new Option("Move", "", true, true));
  for (const o of [...home.groups].sort(byName)) if (o.id !== g.id && !isMac(o) && !isMac(g)) move.append(new Option(`With ${o.rooms.map(x => x.name).join(", ")}`, o.id));
  if (g.rooms.length > 1) move.append(new Option("On its own", "-"));
  move.disabled = move.options.length < 2;
  move.onchange = () => { const t = move.value; if (t) regroup(r, t === "-" ? "" : t); };
  row.append(vol, n, mute, move);
  return row;
}

function renderRooms() {
  const n = home.groups.reduce((k, g) => k + g.rooms.length, 0);
  $("rooms-count").textContent = `${n} ${n === 1 ? "room" : "rooms"}` + (home.groups.length > 1 ? ` in ${home.groups.length} groups` : "");
  if ($("rooms").hidden) { roomsDrawn = ""; return; }
  if (roomsDrawn === roomsShape()) {          // the same house: new values in place, never under a finger
    for (const g of home.groups) for (const r of g.rooms) {
      const row = $("room-list").querySelector(`[data-room="${r.id}"]`);
      if (!row) continue;
      const vol = row.querySelector("input");
      if (document.activeElement !== vol) { vol.value = r.volume; fill(vol); row.querySelector(".rvol").textContent = r.volume; }
      row.classList.toggle("muted", r.muted);
      muteLabel(row.querySelector(".rmute"), r);
    }
    for (const box of $("room-list").children) box.classList.toggle("focus", box.dataset.group === focus);
    syncMutes();
    return;
  }
  roomsDrawn = roomsShape();
  $("room-list").replaceChildren(...[...home.groups].sort(byName).map(g => {
    const box = el("section", "rgroup" + (g.id === focus ? " focus" : ""));
    box.dataset.group = g.id;
    const head = el("button", "rhead");
    const art = el("i", "gart");
    const data = smallCover(g);
    if (data) art.style.backgroundImage = `url("${data}")`;
    head.append(art);
    head.append(el("span", "rplaying", g.track.title ? `${g.track.title}${g.track.artist ? " · " + g.track.artist : ""}` : "Nothing playing"));
    head.append(el("span", "rshow", g.id === focus ? "Showing" : "Show"));
    head.onclick = () => { showGroup(g); goBack(); };
    const tools = el("div", "rtools");
    for (const b of [evenOut(g), groupMute(g)]) if (b) tools.append(b);
    box.append(head, ...(tools.children.length ? [tools] : []), ...g.rooms.map(r => roomRow(r, g)));
    return box;
  }));
  tickers($("room-list"));
}

// Moves each group and room from where it was drawn last time to where it is now. The room just regrouped
// hops across; a new group's panel fades in behind it. Everything is measured before anything moves.
function glide(was) {
  const timing = { duration: 480, easing: "cubic-bezier(.3, 1.25, .5, 1)" };
  const plan = [...$("groups").children].map(box => ({ box, now: box.getBoundingClientRect(), old: was.get(`g:${box.dataset.group}`),
    tiles: [...box.querySelectorAll("[data-room]")].map(tile => ({ tile, to: tile.getBoundingClientRect(), from: was.get(`r:${tile.dataset.room}`) })) }));
  for (const { box, now, old, tiles } of plan) {
    const shift = old ? old.left - now.left : 0;   // the room moves with its group, so only the rest is its own
    if (!old) box.animate([{ backgroundColor: "transparent" }, { backgroundColor: getComputedStyle(box).backgroundColor }], { duration: 600, easing: "ease-out" });
    else if (Math.abs(shift) >= 1) box.animate([{ transform: `translateX(${shift}px)` }, { transform: "none" }], timing);
    for (const { tile, to, from } of tiles) {
      if (!from) continue;
      const dx = from.left - to.left - shift, dy = from.top - to.top;
      const hop = tile.dataset.room === hopper;
      if (!hop && Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
      tile.animate(hop
        ? [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: `translate(${dx * .45}px, ${dy * .45 - 14}px) scale(1.05)`, offset: .45 }, { transform: "none" }]
        : [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], hop ? { ...timing, duration: 560 } : timing);
    }
  }
}

function renderLibrary() {
  const find = $("spl-find").value.trim().toLowerCase();
  $("library-target").textContent = `Plays in ${whoIs(current())}`;
  if (favorites === null) {
    $("tiles").dataset.sig = "";
    $("tiles").replaceChildren(...Array.from({ length: 8 }, () => { const t = el("div", "tile"); t.append(el("div", "cover waiting"), el("div", "name bone")); return t; }));
    return;
  }
  if (!favorites.length) { $("tiles").dataset.sig = ""; $("tiles").replaceChildren(el("p", "empty", speaker === "mac" ? "Your Sonos favourites show here once a Sonos speaker is found." : "No Sonos favourites yet. Add some in the Sonos app and they show here.")); return; }
  // redrawn only when something in it changed, so hovering and pictures settling in are not cut short
  const shown = favorites.filter(f => !find || f.title.toLowerCase().includes(find));
  if (!shown.length) { $("tiles").dataset.sig = ""; $("tiles").replaceChildren(el("p", "empty", "No favourite by that name.")); return; }
  const pics = shown.map(f => {
    const data = f.art ? picture(f.art) : "";
    if (data) return data;
    return f.art && typeof art.get(f.art) !== "string" ? "" : madeCover(f.title, "Favourite");
  });
  const sig = shown.map((f, i) => `${f.index}|${f.title}|${pics[i].length}`).join("\n");
  if ($("tiles").dataset.sig === sig) return;
  $("tiles").dataset.sig = sig;
  $("tiles").replaceChildren(...shown.map((f, i) => {
    const b = el("button", "tile");
    const c = el("div", "cover");
    if (pics[i]) c.style.backgroundImage = `url("${pics[i]}")`; else c.classList.add("waiting");
    b.append(c, el("div", "name", f.title));
    b.onclick = () => playFavourite(f);
    return b;
  }));
}

// Plays a Sonos favourite in the room on screen
function playFavourite(f) {
  const g = current();
  if (isMac(g)) { say("Sonos favourites need a Sonos room. Pick one below."); return; }
  noteStarted("favourite", f.title, f.title, "", start(g, f.title, () => orNoAnswer(g, vow.play_favorite(g.host, g.id, f.index))));
}

// ---------- saved songs: a dated list, newest first on screen ----------

function stamp() {
  const d = new Date(), two = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

function day(saved) {
  const d = new Date(saved.slice(0, 10) + "T12:00:00");
  if (isNaN(d)) return saved.slice(0, 10);
  const today = stamp().slice(0, 10);
  if (saved.slice(0, 10) === today) return "Today";
  return d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

function renderSaved() {
  $("saved-count").textContent = savedSongs.length === 1 ? "1 song" : `${savedSongs.length} songs`;
  for (const id of ["export-csv", "export-txt", "saved-play", "saved-shuffle"]) $(id).disabled = !savedSongs.length;
  if (!savedSongs.length) {
    $("days").replaceChildren(el("p", "empty", "Nothing saved yet. Press + while something you like is playing."));
    return;
  }
  const out = [];
  let last = "";
  savedSongs.map((x, i) => ({ x, i })).reverse().forEach(({ x, i }, k) => {
    const d = day(x.saved);
    if (d !== last) { out.push(el("h3", "day", d)); last = d; }
    const row = el("div", "song with-cover");
    row.append(el("time", "", x.saved.slice(11)), coverOf(x));
    const what = el("div", "what");
    what.append(el("b", "", x.title), el("span", "", [x.artist, x.album].filter(Boolean).join(" · ")));
    for (const n of [row.lastChild, what]) { n.classList.add("plays"); n.title = "Play from here"; n.onclick = () => playSavedFrom(k); }
    const where = el("span", "from", x.source);
    const read = el("button", "act", "Story");
    read.onclick = () => openNotes({ title: x.title, artist: x.artist, album: x.album, source: x.source, art: "" }, false);
    const tune = el("button", "act", "Radio");
    tune.hidden = !radioReady();
    tune.onclick = () => { radioStart(current(), x.artist ? `${x.title} by ${x.artist}` : x.title, { open: [{ title: x.title, artist: x.artist }] }); };
    const drop = el("button", "drop", "Remove");
    drop.onclick = () => act(vow.remove_song(i).then(l => { savedSongs = l; render(); }));
    row.append(what, where, likeButton(x), serviceLinks(x), read, tune, drop);
    out.push(row);
  });
  $("days").replaceChildren(...out);
}

// Plays the saved songs as a list (newest first, from the k-th shown, round to the start), or shuffled.
function playSavedFrom(k, shuffled) {
  const g = current();
  if (!g) return;
  const shown = [...savedSongs].reverse();
  let order = shown.slice(k).concat(shown.slice(0, k));
  if (shuffled) order = order.map(s => [Math.random(), s]).sort((a, b) => a[0] - b[0]).map(p => p[1]);
  const songs = order.slice(0, 100);   // Sonos takes them one at a time; 100 is plenty
  playList(g, songs[0].title, songs);
}

// A choice just made gives its icon a little jump (only when made, never when a saved song comes round again)
function chosen(b) {
  b.classList.remove("chosen");
  void b.offsetWidth;
  b.classList.add("chosen");
  b.addEventListener("animationend", () => b.classList.remove("chosen"), { once: true });
}

// The plus turns to a tick once the song is saved.
function showKept(kept) {
  $("keep").querySelector("use").setAttribute("href", kept ? "#i-check" : "#i-plus");
  $("keep").setAttribute("aria-label", kept ? "Saved" : "Save song");
  $("keep").dataset.tip = kept ? "Saved" : "Save  +";
}

function keepSong() {
  const g = current();
  if (!g || !g.track.title) return;
  const t = g.track;
  $("keep").classList.add("kept"); showKept(true); chosen($("keep"));
  const art = picture(t.art);
  covers.delete(`${t.title}\n${t.artist}`);
  dislikedSongs = dislikedSongs.filter(x => !(x.title === t.title && x.artist === t.artist));
  act(vow.save_song(stamp(), t.title, t.artist, t.album === t.source ? "" : t.album, t.source, art.startsWith("data:image/") ? art : "")
    .then(l => { savedSongs = l; render(); }));
}

// The minus: this song is not for you. It leaves the saved songs, is dimmed in Heard, and playlists and the
// mood map leave it out of their suggestions. Pressed again, it is undone.
function dislikeSong() {
  const g = current();
  if (!g || !g.track.title) return;
  const t = g.track, on = !isDisliked(t);
  $("nope").classList.toggle("on", on);
  if (on) chosen($("nope"));
  if (on) savedSongs = savedSongs.filter(x => !(x.title === t.title && x.artist === t.artist));
  act(vow.set_disliked(stamp(), t.title, t.artist, t.album === t.source ? "" : t.album, t.source, on)
    .then(async l => { dislikedSongs = l; if (on) savedSongs = await vow.songs().catch(() => savedSongs); render(); }));
  if (on) dislikedSongs = [...dislikedSongs, { title: t.title, artist: t.artist }];
  else dislikedSongs = dislikedSongs.filter(x => !(x.title === t.title && x.artist === t.artist));
  render();
}

// The heart: the song in Liked Songs on Spotify, shown once signed in, beside what is playing and on the saved
// and heard rows. Each song is asked about once, two at a time (what is playing first); pressed, it goes in or out.
const spotifyLikes = new Map();   // "title\nartist" -> {id, liked} or {error}; a promise while asking
const likeKey = t => `${t.title}\n${t.artist}`;
const likeQueue = [];
let likesAsking = 0;

function askLike(t, first) {
  const k = likeKey(t);
  if (spotifyLikes.has(k)) return;
  if (spotifyAccount === "again") { spotifyLikes.set(k, { id: "", liked: false, error: "again" }); return; }
  spotifyLikes.set(k, new Promise(done => (first ? likeQueue.unshift : likeQueue.push).call(likeQueue, { t, done })));
  askLikes();
}
function askLikes() {
  while (likesAsking < 2 && likeQueue.length) {
    const { t, done } = likeQueue.shift();
    likesAsking++;
    vow.spotify_liked(t.title, t.artist).catch(() => ({ error: "failed" })).then(r => {
      likesAsking--;
      spotifyLikes.set(likeKey(t), r);
      if (r.error === "failed" || r.error === "busy") setTimeout(() => { if (spotifyLikes.get(likeKey(t)) === r) spotifyLikes.delete(likeKey(t)); }, 60000);
      done(r);
      paintLikes(likeKey(t));
      askLikes();
    });
  }
}

// One heart as the song's state stands; key is the shortcut, shown on the big one only.
function paintLike(b, s, key) {
  const asked = s && !(s instanceof Promise);
  const on = Boolean(asked && s.liked);
  b.classList.toggle("on", on);
  b.setAttribute("aria-pressed", String(on));
  b.disabled = Boolean(asked && !s.error && s.id === "");
  b.dataset.tip = !asked ? `Liked Songs${key}`
    : s.error === "again" ? "Sign in to Spotify again so Volyme can use Liked Songs (opens Settings)"
    : s.error === "signin" ? "Couldn't sign in to Spotify (opens Settings)"
    : s.error === "busy" ? "Spotify asked Volyme to slow down; try again in a few minutes"
    : s.error ? "Couldn't reach Spotify"
    : s.id === "" ? "Not on Spotify"
    : on ? `In Liked Songs (again to take out)${key}` : `Add to Liked Songs${key}`;
}
function paintLikes(k) {
  for (const b of document.querySelectorAll(".like-act")) if (b.dataset.like === k) paintLike(b, spotifyLikes.get(k), "");
  const g = current();
  if (g && likeKey(g.track) === k) showLike(g.track);
}

function showLike(t) {
  const b = $("like");
  b.hidden = !t.title || !["in", "again", "more"].includes(spotifyAccount);
  if (b.hidden) return;
  askLike(t, true);
  paintLike(b, spotifyLikes.get(likeKey(t)), "  L");
}

// A row's heart; it asks about its song once it scrolls into view.
function likeButton(t) {
  const b = el("button", "service like-act");
  b.innerHTML = `<svg class="icon" aria-hidden="true"><use href="#i-heart"/></svg>`;
  b.setAttribute("aria-label", `“${t.title}” in Liked Songs on Spotify`);
  b.dataset.like = likeKey(t);
  b.hidden = !["in", "again", "more"].includes(spotifyAccount) || !t.title;
  paintLike(b, spotifyLikes.get(b.dataset.like), "");
  b.onclick = e => { e.stopPropagation(); toggleLike(t, b); };
  // a list's hearts ask Spotify only when clicked: asking for every row at once runs into Spotify's limits
  return b;
}

async function toggleLike(t, b) {
  const k = likeKey(t);
  const unknown = !spotifyLikes.has(k);
  if (unknown) { askLike(t, true); await spotifyLikes.get(k); }
  const s = spotifyLikes.get(k);
  if (s && (s.error === "again" || s.error === "signin")) { openSettings(); return; }
  if (!s || s instanceof Promise || !s.id) return;
  if (unknown && s.liked) return;                  // it showed empty only because Volyme hadn't asked: already liked
  const on = !s.liked;
  spotifyLikes.set(k, { id: s.id, liked: on });
  if (on) chosen(b);
  paintLikes(k);
  const r = await vow.set_spotify_like(s.id, on).catch(() => "failed");
  if (r) { spotifyLikes.set(k, r === "again" || r === "signin" ? { error: r } : { id: s.id, liked: s.liked }); paintLikes(k); }
}

function likeSong() {
  const g = current();
  if (g && g.track.title && !$("like").hidden) toggleLike(g.track, $("like"));
}

// A saved song's album art, kept with it; read once per song
const covers = new Map();
function coverOf(x) { return thumb(x, "cover"); }   // art.js

async function exportSongs(format) {
  const path = await vow.export_songs(format).catch(e => "");
  $("exported").hidden = false;
  $("exported").textContent = path ? `Exported to ${path}` : "Could not write the file";
}

// ---------- rooms: tap to show, drag up or down for volume, drag sideways to regroup ----------

function startDrag(e, tile, room, group) {
  e.preventDefault();
  tile.setPointerCapture(e.pointerId);
  drag = { tile, room, group, x: e.clientX, y: e.clientY, vol: room.volume, mode: "" };
  tile.onpointermove = moveDrag;
  tile.onpointerup = tile.onpointercancel = endDrag;
}

function moveDrag(e) {
  const d = drag;
  if (!d) return;
  const dx = e.clientX - d.x, dy = e.clientY - d.y;
  if (!d.mode && Math.hypot(dx, dy) > 5) {
    d.mode = Math.abs(dy) > Math.abs(dx) || (isMac(d.room) && !canCross(d.group)) ? "level" : "move";
    if (d.mode === "level") d.tile.classList.add("dragging-level");
    else {
      d.tile.classList.add("lifted");
      document.querySelector(".house").classList.add("dragging");
      document.querySelector(".house").classList.toggle("leaving", d.group.rooms.length > 1);
    }
  }
  if (d.mode === "level") {
    const v = Math.max(0, Math.min(100, Math.round(d.vol - dy / 1.6)));
    d.room.volume = v;
    d.tile.style.setProperty("--vol", `${v}%`);
    d.tile.querySelector(".vol").textContent = v;
    if (evenGroup(d.group)) setEven(d.group, v); else sendRoom(d.room.host, v);
  }
  if (d.mode === "move") {
    d.tile.style.transform = `translate(${dx}px, ${dy}px) rotate(${Math.max(-4, Math.min(4, dx / 40))}deg)`;
    const under = document.elementFromPoint(e.clientX, e.clientY);
    const box = under && under.closest(".group");
    const alone = under && under.closest(".alone");
    document.querySelectorAll(".group.target, .alone.target").forEach(n => n.classList.remove("target"));
    d.target = null;
    if (box && box.dataset.group !== d.group.id && (box.dataset.group !== "mac" || canCross(d.group))) { box.classList.add("target"); d.target = box.dataset.group; }
    if (alone && d.group.rooms.length > 1) { alone.classList.add("target"); d.target = "alone"; }
  }
}

function endDrag() {
  const d = drag;
  drag = null;
  if (!d) return;
  document.querySelector(".house").classList.remove("dragging", "leaving");
  if (!d.mode) { showGroup(d.group); return; }
  if (d.mode === "level") { hold(`room:${d.room.id}`); renderHouse(); return; }
  if (d.target === "mac" || (d.target && isMac(d.group))) crossOver(d.group, home.groups.find(g => g.id === d.target));
  else if (d.target) regroup(d.room, d.target === "alone" ? "" : d.target);
  else renderHouse();
}

// ---------- regrouping: shown at once, sent after, put back if the speakers say no ----------

const shape = groups => groups.map(g => g.rooms.map(r => r.id).sort().join(" ")).sort().join("|");
const silence = { title: "", artist: "", album: "", art: "", source: "", service: "", position: 0, duration: 0 };

// a room standing on its own, quiet
const lone = r => ({ id: r.id, host: r.host, state: "STOPPED", volume: r.volume, shuffle: false, repeat: "none", track: silence, rooms: [r] });

// The house with one room moved: into the group led by target, or on its own when target is ""
function moved(groups, roomId, target) {
  const out = [];
  let room = null;
  for (const g of groups) {
    const r = g.rooms.find(x => x.id === roomId);
    if (!r) { out.push(g); continue; }
    room = r;
    const rest = g.rooms.filter(x => x !== r);
    if (rest.length) out.push(r.id === g.id ? { ...g, id: rest[0].id, host: rest[0].host, rooms: rest } : { ...g, rooms: rest });
    if (!target) out.push(lone(r));
  }
  if (!room) return groups;
  return out.map(g => g.id === target ? { ...g, rooms: [...g.rooms, room] } : g);
}

let hopper = "";   // the room being regrouped, drawn hopping to its new place

async function regroup(room, target) {
  const before = home;
  const kept = groupOf(room.id).rooms.filter(r => r.id !== room.id).map(r => r.id);
  home = { ...home, groups: moved(home.groups, room.id, target) };
  if (target) focus = target;
  else if (!current()) focus = groupOf(kept[0]).id;
  hold("groups", 8000);
  hopper = room.id; render(); hopper = "";
  const ok = await (target ? vow.join(room.host, target) : vow.leave(room.host)).catch(() => false);
  if (ok === false) {
    holds.delete("groups"); home = before; hopper = room.id; render(); hopper = "";
    say(noAnswer(room.name), { act: "Try again", does: () => regroup(room, target) });
  }
  refresh();
}

// The house after the music of group from moves to room: room on its own with from's song, from's rooms
// each on their own and quiet, and room's old group carries on without it
function movedTo(groups, from, room) {
  const out = [];
  for (const o of groups) {
    if (o.id === from.id) { out.push(...o.rooms.map(lone)); continue; }
    const rest = o.rooms.filter(x => x.id !== room.id);
    if (rest.length === o.rooms.length) out.push(o);
    else if (rest.length) out.push(o.id === room.id ? { ...o, id: rest[0].id, host: rest[0].host, rooms: rest } : { ...o, rooms: rest });
  }
  return [...out, { ...from, id: room.id, host: room.host, volume: room.volume, rooms: [room] }];
}

// Between this Mac and the rooms, music moves rather than joins: only Spotify can, from the same spot, and only one
// side plays at a time.
const canCross = g => g.track.service === "Spotify" && Boolean(g.track.title);
async function crossOver(from, to) {
  const before = home;
  home = { ...home, groups: home.groups.map(g => g.id === to.id ? { ...g, track: from.track, state: from.state }
    : g.id === from.id ? { ...g, state: "PAUSED_PLAYBACK" } : g) };
  hold("groups", 15000);
  showGroup(groupOf(to.rooms[0].id));
  const why = await (isMac(from) ? vow.mac_to_room(to.host, to.id) : vow.room_to_mac(from.host, playing(from))).catch(() => "The music wouldn't move just now");
  holds.delete("groups");
  if (why) { home = before; focus = from.id; render(); complain(why, () => crossOver(from, to)); }
  else if (radio.on && radio.group === from.id) { radio.group = to.id; radioKeep(); }
  refresh();
}

async function moveMusic(from, room) {
  const before = home;
  home = { ...home, groups: movedTo(home.groups, from, room) };
  focus = room.id;
  hold("groups", 12000);
  hopper = room.id; render(); hopper = "";
  const ok = await handOver(from, room).catch(() => false);
  if (!ok) { holds.delete("groups"); home = before; focus = from.id; render(); say(`The music wouldn't move to ${room.name}.`); }
  refresh();
}

// room joins from's group, from hands it the music (asked a few times: a room takes a moment to join), then
// the rest of from's rooms step out. If the hand-over never takes, room goes back to how it was.
async function handOver(from, room) {
  if (!await vow.join(room.host, from.id)) return false;
  let given = false;
  for (let i = 0; i < 4 && !given; i++) { await wait(400); given = await vow.hand_over(from.host, room.id); }
  if (!given) { await vow.leave(room.host); return false; }
  for (const x of from.rooms) if (x.id !== from.id) await vow.leave(x.host);
  return true;
}

// ---------- talking to the house ----------

// Asks for the house now (after a change, or to find out whether a speaker answers); the app also sends it
// every few seconds unasked, which take() handles the same way.
async function refresh() {
  if (polling || !speaker || drag) return;
  polling = true;
  try { take(await vow.state(speaker)); } catch (e) { missed(); } finally { polling = false; }
}

// three reads in a row with no house in them: find the speakers again
function missed() {
  failures += 1;
  if (failures >= 3) { failures = 0; speaker = ""; connect(); }
}

function take(h) {
  if (h.error || !h.groups.length) throw new Error(h.error || "no groups");
  failures = 0;
  if (held("groups")) {
    if (shape(h.groups) !== shape(home.groups)) return;
    holds.delete("groups");
  }
  const shown = current() ? current().rooms.map(r => r.id) : [];
  // a speaker that did not answer this time (asleep, or slow) keeps what we last knew rather than going blank;
  // a room the person just set keeps their value until the speakers have caught up
  for (const g of h.groups) {
    const was = home && home.groups.find(x => x.id === g.id);
    if (!g.answered && was) Object.assign(g, { state: was.state, track: was.track, volume: was.volume, shuffle: was.shuffle, repeat: was.repeat });
    if (was && held(`state:${g.id}`)) g.state = was.state;
    if (was && held(`modes:${g.id}`)) Object.assign(g, { shuffle: was.shuffle, repeat: was.repeat });
    for (const r of g.rooms) {
      const old = home && groupOf(r.id) && groupOf(r.id).rooms.find(x => x.id === r.id);
      if (old && (!r.answered || held(`room:${r.id}`))) r.volume = old.volume;
      if (old && (!r.answered || held(`mute:${r.id}`))) r.muted = old.muted;
    }
  }
  home = h;
  polledAt = Date.now();
  started(h);
  keepGroupsEven(h);
  quietDown(h);
  if (!current() && shown.length) focus = (groupOf(shown[0]) || { id: focus }).id;
  const g = current();
  if (g && !scrub?.moving) clock = { at: Date.now(), pos: g.track.position };   // while scrubbing, the hand holds the time
  render();
  heardFrom(h);
}

// the house the app sends unasked; one for another speaker (from a search) is not ours
vow.on(text => {
  if (!speaker || drag || polling) return;
  let h;
  try { h = JSON.parse(text); } catch (_) { return; }
  if (h.speaker !== speaker) return;
  try { take(h); } catch (_) { missed(); }
});

function remember(host) { try { localStorage.setItem("speaker", host); } catch (_) {} }
function remembered() { try { return localStorage.getItem("speaker") || ""; } catch (_) { return ""; } }

async function tryHost(host) {
  if (!host) return null;
  try {
    const h = await vow.state(host);
    return h.error || !h.groups.length ? null : h;
  } catch (_) { return null; }
}

// With only this Mac to show, look for Sonos again, quietly: soon after starting (the first search finds nothing
// while macOS is still asking to allow the local network), and on coming back to the window (you may have come
// home), not more than every ten minutes.
let lookedAt = 0;
let looking = false;
async function lookAgain() {
  if (speaker !== "mac" || looking) return;
  lookedAt = Date.now();
  looking = true;
  showOnlyMac();
  const host = await vow.discover().catch(() => "");
  const found = host && speaker === "mac" && await tryHost(host);
  looking = false;
  if (!found) { showOnlyMac(); return; }
  speaker = host;
  remember(host);
  showOnlyMac();
  refresh();
  vow.favorites(host).then(f => { favorites = f; render(); }).catch(() => {});
}
addEventListener("focus", () => { if (Date.now() - lookedAt > 600000) lookAgain(); });

// Only this Mac is here: say so by the rooms, with what to do about it
async function showOnlyMac() {
  $("only-mac").hidden = speaker !== "mac";
  if (speaker !== "mac") return;
  $("only-mac-look").hidden = $("only-mac-access").hidden = looking;
  $("only-mac-text").textContent = looking ? "Looking for Sonos speakers…" : await whyNone();
}
$("only-mac-look").onclick = lookAgain;
$("only-mac-access").onclick = $("splash-access").onclick = () => vow.open_network_settings();

// What the first screen says: one line, and up to two buttons ({ go: [name, what it does], access })
function splash(title, text, { go = null, access = false } = {}) {
  $("splash-title").textContent = title;
  $("splash-text").textContent = text;
  $("splash").classList.toggle("looking", !go);
  $("splash-go").hidden = !go;
  if (go) { $("splash-go").textContent = go[0]; $("splash-go").onclick = go[1]; }
  $("splash-access").hidden = !access;
}
const NOT_FOUND = "No Sonos speakers found. Check they're on the same Wi-Fi as this computer.";
// Why there are none, in words, once a search has come back empty
async function whyNone() {
  return await vow.network_trouble().catch(() => "") === "offline" ? "This computer isn't on a network." : NOT_FOUND;
}

// The first time, macOS asks whether Volyme may use the local network: say why before it does.
async function welcome() {
  if (!await vow.has_mac().catch(() => false) || await vow.welcomed().catch(() => true)) return;
  await new Promise(done => splash("Music in every room", "Volyme looks for Sonos speakers on your Wi-Fi. When macOS asks about your local network, choose Allow.", { go: ["Find my speakers", done] }));
  await vow.set_welcomed().catch(() => {});
}

async function connect() {
  $("stage").hidden = true;
  $("splash").hidden = false;
  await welcome();
  splash("Volyme", "Finding speakers");
  const slow = [setTimeout(() => splash("Volyme", "Asking everything on your network. A few seconds more."), 4000),
                setTimeout(() => splash("Volyme", "Still looking. If macOS asked about your local network, choose Allow."), 14000)];
  let host = remembered();
  let h = await tryHost(host);
  if (!h) {
    host = await vow.discover().catch(() => "");
    h = await tryHost(host);
  }
  if (!h) {                                           // no Sonos here: a Mac still has itself
    host = "mac";
    h = await vow.has_mac().catch(() => false) ? await tryHost(host) : null;
    lookedAt = Date.now();
    for (const s of [10, 30, 60]) setTimeout(lookAgain, s * 1000);
  }
  slow.forEach(clearTimeout);
  if (!h) { splash("No speakers yet", await whyNone(), { go: ["Look again", connect] }); return; }
  speaker = host;
  if (host !== "mac") remember(host);
  home = h;
  polledAt = Date.now();
  $("splash").hidden = true;
  $("stage").hidden = false;
  showOnlyMac();
  const g = current() || h.groups.find(playing) || h.groups[0];
  focus = g.id;
  clock = { at: Date.now(), pos: g.track.position };
  render();
  heardFrom(h);
  vow.favorites(host).then(f => { favorites = f; render(); }).catch(() => { favorites = []; });
}

// ---------- controls ----------

function toggle() {
  const g = current();
  if (!g) return;
  const begin = !playing(g), was = g.state;
  if (begin && !g.track.title && !isMac(g)) { go("library"); say(`Nothing to play in ${whoIs(g)} yet. Pick something here.`); return; }
  clock = { at: Date.now(), pos: clock.pos + (playing(g) ? (Date.now() - clock.at) / 1000 : 0) };
  g.state = begin ? "PLAYING" : "PAUSED_PLAYBACK";       // show it now; the speakers confirm it
  hold(`state:${g.id}`, 8000);
  render();
  tell(whoIs(g), () => begin ? vow.play(g.host) : vow.pause(g.host), () => {
    holds.delete(`state:${g.id}`);
    const now = home.groups.find(x => x.id === g.id);
    if (now) now.state = was;
  }, toggle).then(ok => { if (ok) hold(`state:${g.id}`, 1500); });
}

function groupVolume(v) {
  const g = current();
  if (!g) return;
  v = Math.max(0, Math.min(100, v));
  hold("gvol");
  $("gvoln").textContent = v;
  for (const id of ["gvol", "bar-vol"]) { $(id).value = v; fill($(id)); }
  if (evenGroup(g)) setEven(g, v); else sendGroup(g.host, v);
}

// Keep even (a setting): a group's speakers stay at one volume. Changing the group or any one room sets them all
// alike, and a group that drifts apart (changed in the Sonos app, say) is brought back to its average.
let keepEven = false;
const evenGroup = g => keepEven && g.rooms.length > 1;
const sendEven = throttle((hosts, v) => vow.set_even(hosts, v));
function setEven(g, v) {
  v = Math.max(0, Math.min(100, Math.round(v)));
  for (const r of g.rooms) { r.volume = v; hold(`room:${r.id}`); paintLevel(r); }
  sendEven(g.rooms.map(r => r.host).join(","), v);
}
// shows a room's level wherever it is drawn, without redrawing (a drag or a slider may be under the pointer)
function paintLevel(r) {
  for (const n of document.querySelectorAll(`[data-room="${r.id}"]`)) {
    n.style.setProperty("--vol", `${r.volume}%`);
    const shown = n.querySelector(".vol, .rvol");
    if (shown) shown.textContent = r.volume;
    const slider = n.querySelector('input[type="range"]');
    if (slider && slider !== document.activeElement) { slider.value = r.volume; fill(slider); }
  }
}
function keepGroupsEven(h) {
  if (!keepEven) return;
  for (const g of h.groups) {
    if (g.rooms.length < 2 || g.rooms.some(r => held(`room:${r.id}`))) continue;
    const levels = g.rooms.map(r => r.volume);
    if (Math.max(...levels) !== Math.min(...levels)) setEven(g, levels.reduce((a, b) => a + b, 0) / levels.length);
  }
}
function showKeepEven() {
  for (const b of document.querySelectorAll("#keep-even button")) b.setAttribute("aria-checked", String((b.dataset.on === "1") === keepEven));
}
vow.keep_even().then(on => { keepEven = on; showKeepEven(); if (home) { keepGroupsEven(home); render(); } }).catch(() => {});
for (const b of document.querySelectorAll("#keep-even button")) {
  b.onclick = async () => {
    keepEven = await vow.set_keep_even(b.dataset.on === "1").catch(() => keepEven);
    showKeepEven();
    if (home) { keepGroupsEven(home); render(); }
  };
}

// Play them quietly (a setting): a song turned down with the minus drops every room playing it to QUIET, and the
// next song brings each room back to where it was, unless the person moved it in the meantime.
const QUIET = 5;
let turnDown = false;
const quieted = new Map();   // group id -> { song, levels: room id -> volume before }
const songOf = t => `${t.title}\n${t.artist}`;
function quietDown(h) {
  const rooms = new Map(h.groups.flatMap(g => g.rooms.map(r => [r.id, r])));
  for (const [id, q] of quieted) {
    const g = h.groups.find(x => x.id === id);
    if (turnDown && g && songOf(g.track) === q.song && isDisliked(g.track)) continue;
    quieted.delete(id);
    for (const [roomId, before] of q.levels) {
      const r = rooms.get(roomId);
      if (r && r.volume === Math.min(before, QUIET) && before !== r.volume) setRoom(r, before);
    }
  }
  if (!turnDown) return;
  for (const g of h.groups) {
    if (quieted.has(g.id) || !playing(g) || !isDisliked(g.track)) continue;
    quieted.set(g.id, { song: songOf(g.track), levels: new Map(g.rooms.map(r => [r.id, r.volume])) });
    for (const r of g.rooms) if (r.volume > QUIET) setRoom(r, QUIET);
  }
}
// Sets one room's volume; false when the speaker didn't take it
async function setRoom(r, v) {
  r.volume = v;
  hold(`room:${r.id}`);
  const ok = await vow.set_volume(r.host, v).catch(() => false) !== false;
  if (!ok) { letGoOf(r.host); say(noAnswer(r.name)); }
  return ok;
}
function showTurnDown() {
  for (const b of document.querySelectorAll("#turn-down button")) b.setAttribute("aria-checked", String((b.dataset.on === "1") === turnDown));
}
vow.turn_down().then(on => { turnDown = on; showTurnDown(); if (home) quietDown(home); }).catch(() => {});
for (const b of document.querySelectorAll("#turn-down button")) {
  b.onclick = async () => {
    turnDown = await vow.set_turn_down(b.dataset.on === "1").catch(() => turnDown);
    showTurnDown();
    if (home) { quietDown(home); render(); }
  };
}

$("toggle").onclick = toggle;
// Back goes to the start of the song; pressed again within 5 seconds, to the song before.
let backAt = 0;
function back() {
  const g = current();
  if (!g) return;
  if (live(g) || Date.now() - backAt < 5000) { backAt = 0; skip("previous"); return; }
  backAt = Date.now();
  clock = { at: Date.now(), pos: 0 };
  tick();
  act(vow.seek(g.host, 0));
}
// To the song before or after: the line goes back to the start and the names wait, dimmed, for the next song's
function skip(way) {
  const g = current();
  if (!g || live(g)) return;
  clock = { at: Date.now(), pos: 0 };
  start(g, "", () => orNoAnswer(g, vow[way](g.host)));
}
const skips = { prev: back, next: () => skip("next") };

// Holding back or next (or its arrow key) runs through the song, faster the longer it is held; letting go plays
// from there. A tap skips as before. Only the place let go of goes to the speaker.
let scrub = null;
function scrubStart(dir) {
  const g = current();
  scrubEnd(true);
  if (!g || live(g) || !g.track.duration) return;
  const s = scrub = { dir, g, held: Date.now(), moving: false, pos: 0 };
  s.wait = setTimeout(() => {
    s.moving = true;
    s.pos = Math.min(g.track.duration, clock.pos + (playing(g) ? (Date.now() - clock.at) / 1000 : 0));
    s.beat = setInterval(() => {
      const t = (Date.now() - s.held) / 1000;
      s.pos = Math.max(0, Math.min(g.track.duration - 1, s.pos + dir * (t < 2 ? 2 : t < 5 ? 5 : 10)));
      clock = { at: Date.now(), pos: s.pos };
      tick();
    }, 150);
    $(dir < 0 ? "prev" : "next").classList.add("scrubbing");
  }, 400);
}
// The button or arrow key being held, so letting go of it can tell a tap from a hold.
let pressed = null;
function letGo(id) {
  if (pressed !== id) return;
  pressed = null;
  if (!scrubEnd(false)) skips[id]();
}
// Ends a hold; true if it ran through the song (so it was no tap). cancel drops the place instead of playing it.
function scrubEnd(cancel) {
  const s = scrub;
  scrub = null;
  if (!s) return false;
  clearTimeout(s.wait);
  clearInterval(s.beat);
  $(s.dir < 0 ? "prev" : "next").classList.remove("scrubbing");
  if (!s.moving) return false;
  if (!cancel) { clock = { at: Date.now(), pos: Math.round(s.pos) }; act(vow.seek(s.g.host, Math.round(s.pos))); }
  return true;
}
for (const [id, dir] of [["prev", -1], ["next", 1]]) {
  const b = $(id);
  b.onpointerdown = e => { if (e.button === 0) { b.setPointerCapture(e.pointerId); pressed = id; scrubStart(dir); } };
  b.onpointerup = () => letGo(id);
  b.onpointercancel = () => { pressed = null; scrubEnd(false); };
  b.onclick = e => { if (e.detail === 0) skips[id](); };   // Enter or Space on the button; a mouse is handled above
}
$("saved-play").onclick = () => playSavedFrom(0, false);
$("saved-shuffle").onclick = () => playSavedFrom(0, true);
function setModes(modes) {
  const g = current(), was = { shuffle: g.shuffle, repeat: g.repeat };
  Object.assign(g, modes);
  hold(`modes:${g.id}`, 8000);
  render();
  tell(whoIs(g), () => vow.set_play_mode(g.host, g.shuffle, g.repeat), () => {
    holds.delete(`modes:${g.id}`);
    const now = home.groups.find(x => x.id === g.id);
    if (now) Object.assign(now, was);
  }, () => setModes(modes)).then(ok => { if (ok) hold(`modes:${g.id}`, 1500); });
}
$("shuffle").onclick = () => setModes({ shuffle: !current().shuffle });
$("repeat").onclick = () => {
  const g = current();
  const after = isMac(g) && g.track.service === "Spotify" ? { none: "all" } : { none: "all", all: "one" };   // Spotify's Mac app can't repeat one
  setModes({ repeat: after[g.repeat] || "none" });
};
$("gvol").oninput = () => groupVolume(Number($("gvol").value));
$("time").onclick = e => {
  const g = current();
  if (!g || live(g)) return;
  const box = $("line").getBoundingClientRect();
  const s = Math.round(((e.clientX - box.left) / box.width) * g.track.duration);
  clock = { at: Date.now(), pos: s };
  tick();
  act(vow.seek(g.host, s));
};
$("pick").onclick = () => go(readySets().length ? "find" : "library");
$("pick-ready").onclick = () => { const s = readySets()[0]; if (s) playReady(s); };
$("mute-all").innerHTML = MUTE_ICON;
$("mute-all").onclick = muteAll;
$("rooms-open").onclick = () => over("rooms");
$("keep").onclick = keepSong;
$("nope").onclick = dislikeSong;
$("like").onclick = likeSong;
vow.disliked().then(l => { dislikedSongs = l; render(); }).catch(() => {});
$("export-csv").onclick = () => exportSongs("csv");
$("export-txt").onclick = () => exportSongs("txt");
vow.songs().then(l => { savedSongs = l; render(); }).catch(() => {});

document.addEventListener("keyup", e => {
  if (e.key === "ArrowLeft") letGo("prev");
  if (e.key === "ArrowRight") letGo("next");
});
document.addEventListener("keydown", e => {
  if (!home || e.metaKey || e.ctrlKey) return;
  if (e.key === "Escape" && !closeShow()) goBack();
  const a = document.activeElement;
  if (a && (a.type === "range" || ["INPUT", "SELECT", "TEXTAREA"].includes(a.tagName))) return;
  if (e.key === " ") { e.preventDefault(); toggle(); }
  if (e.key === "ArrowUp") { e.preventDefault(); groupVolume(Number($("gvol").value) + 2); }
  if (e.key === "ArrowDown") { e.preventDefault(); groupVolume(Number($("gvol").value) - 2); }
  if (e.key === "m" || e.key === "M") muteAll();
  if (e.key === "v" || e.key === "V") closeShow() || openShow();
  // a key the page leaves unhandled makes the Mac web view beep, so the arrows say they were used
  if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
    e.preventDefault();
    const id = e.key === "ArrowLeft" ? "prev" : "next";
    if (!e.repeat && !$(id).disabled) { pressed = id; scrubStart(id === "prev" ? -1 : 1); }
  }
  const song = current()?.track.title, away = onScreen() && song;    // off Now playing, a line says what the key did
  if ((e.key === "+" || e.key === "=") && song) { keepSong(); if (away) say(`Saved ${song}`); }
  if ((e.key === "l" || e.key === "L") && song) likeSong();
  if ((e.key === "-" || e.key === "_") && song) { dislikeSong(); if (away) say(isDisliked(current().track) ? `${song} is not for you` : `${song} is back`); }
  if ((e.key === "n" || e.key === "N") && song) $("notes-open").click();
  if ((e.key === "p" || e.key === "P") && song) openPlaylist();
  if ((e.key === "r" || e.key === "R") && radioReady()) toggleRadio();
  if ((e.key === "u" || e.key === "U") && !isMac(current())) openUpNext();
  if (e.key === "a" || e.key === "A" || e.key === "/") { e.preventDefault(); go("find"); $("ask-text").focus(); }
});

setInterval(tick, 500);
addEventListener("DOMContentLoaded", connect);   // after listen.js and playlist.js have loaded
