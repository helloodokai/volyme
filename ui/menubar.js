// The menu bar popover: what each group is playing, play, pause and skip, and its volume. Folded under it: each
// room's own volume and mute, which rooms play together, and a few things to play. The full window does the rest.
const $ = id => document.getElementById(id);
let speaker = "";
const art = new Map();             // url -> data: URL, or a promise of one
const open = new Set(JSON.parse(localStorage.getItem("menubar-open") || "[]"));   // groups whose rooms are unfolded
const holds = new Map();           // what the person just changed -> { until, value }: the speakers' answer waits
const drawn = new Map();           // group id -> what its card shows, so an unchanged card is left alone
let house = [];

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

const hold = (key, value, ms = 2500) => holds.set(key, { until: Date.now() + ms, value });
const held = key => { const h = holds.get(key); return h && h.until > Date.now() ? h : null; };
const playing = g => g.state === "PLAYING" || g.state === "TRANSITIONING";
function fill(range) { range.style.setProperty("--fill", `${range.value}%`); }

function picture(url) {
  if (!url) return "";
  const got = art.get(url);
  if (typeof got === "string") return got;
  if (!got) art.set(url, vow.art(url).catch(() => "").then(d => { art.set(url, d); draw(); return d; }));
  return "";
}

// A song's cover: its own, or one found by its name (this Mac's players don't send theirs)
const found = new Map();
function coverOf(t) {
  if (t.art || !t.title || !t.duration) return picture(t.art);
  const key = `${t.title}\n${t.artist}`;
  if (!found.has(key)) {
    found.set(key, "");
    vow.cover(t.title, t.artist).then(d => { if (d) { found.set(key, d); draw(); } }).catch(() => {});
  }
  return found.get(key);
}

function icon(name) { const s = el("span"); s.innerHTML = `<svg><use href="#i-${name}"/></svg>`; return s.firstChild; }

function button(cls, tip, child, onclick) {
  const b = el("button", cls);
  b.dataset.tip = tip;
  b.setAttribute("aria-label", tip);
  b.append(child);
  b.onclick = onclick;
  return b;
}

function slider(value, label, send) {
  const r = el("input");
  Object.assign(r, { type: "range", min: 0, max: 100, value });
  r.setAttribute("aria-label", label);
  fill(r);
  r.oninput = () => { fill(r); send(Number(r.value)); };
  return r;
}

const allMuted = rooms => rooms.length > 0 && rooms.every(r => r.muted);

// A mute for one room or several (a group, every room): on when all of them are muted. Its tip says which.
function muteLabel(b, rooms, what) {
  const on = allMuted(rooms);
  b.classList.toggle("muted", on);
  b.dataset.tip = `${on ? "Unmute" : "Mute"}${what ? " " + what : ""}`;
  b.setAttribute("aria-label", `${on ? "Unmute" : "Mute"} ${what || rooms.map(r => r.name).join(", ")}`);
  b.setAttribute("aria-pressed", String(on));
}

// Mutes or unmutes rooms together, holding until the speakers have caught up
function setMuted(rooms, on) {
  for (const r of rooms) { r.muted = on; hold(`mute:${r.id}`, on); }
  vow.set_mutes(rooms.map(r => r.host).join(","), on);
}

// A room's mute: it changes in place so its icon can move
function mute(r, holder) {
  const b = el("button", "icon-btn mute");
  b.innerHTML = MUTE_ICON;
  muteLabel(b, [r], "");
  b.onclick = () => {
    setMuted([r], !r.muted);
    holder.classList.toggle("muted", r.muted);
    muteLabel(b, [r], "");
    syncAll();
  };
  return b;
}

// Every room's mute, in the footer
function syncAll() { muteLabel($("mute-all"), house.flatMap(g => g.rooms), "every room"); }

// One line over the footer, for what didn't happen
let saidTimer = 0;
function say(text) {
  $("said").textContent = text;
  $("said").hidden = false;
  clearTimeout(saidTimer);
  saidTimer = setTimeout(() => { $("said").hidden = true; }, 5000);
}
const whoIs = g => g.rooms.map(r => r.name).join(" + ");
// Sends a change (false, or a failure, means the speaker didn't take it), then asks the speakers how they are
async function tell(who, sent, undo = () => {}) {
  const ok = await Promise.resolve(sent).catch(() => false) !== false;
  if (!ok) { undo(); say(`${who} didn't answer.`); draw(); }
  refresh();
}

// ---------- things to play: the sets your model lined up (the window keeps them), then what you started lately ----------

let recents = [];
const starting = new Map();        // group id -> { name, was, until }: what was picked, until its song is on
const songOf = t => `${t.title}\n${t.artist}`;
async function loadRecents() { recents = await vow.started().catch(() => []) || []; draw(); }

function lineUp(g) {
  let sets = [];
  try {
    const kept = JSON.parse(localStorage.getItem("volyme.ready") || "null");
    const d = new Date(), h = d.getHours(), part = h < 5 || h >= 22 ? "night" : h < 12 ? "morning" : h < 17 ? "afternoon" : "evening";
    const two = n => String(n).padStart(2, "0");
    if (kept && kept.key.endsWith(`|${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}|${part}`)) sets = kept.sets;
  } catch (_) { /* none kept */ }
  const fromSets = sets.map(s => ({ name: s.name, tip: s.why, play: async () => {
    if (g.shuffle && g.id !== "mac") await vow.set_play_mode(g.host, false, g.repeat).catch(() => false);   // the order is the set's own
    return (await vow.play_songs(g.host, g.id, JSON.stringify(s.songs))).error;
  } }));
  const again = recents.filter(r => r.kind === "spotify" || g.id !== "mac").map(r => ({ name: r.name, tip: "", play: () => playAgain(g, r) }));
  return [...fromSets, ...again].slice(0, 6);
}

// "" once it plays, else why not
async function playAgain(g, r) {
  if (r.kind === "spotify") return vow.play_spotify_list(g.host, g.id, r.id, r.name);
  const f = (await vow.favorites(speaker)).find(x => x.title === r.id);
  if (!f) return `${r.name} isn't in your Sonos favourites any more.`;
  return await vow.play_favorite(g.host, g.id, f.index) ? "" : `${whoIs(g)} didn't answer.`;
}

async function start(g, item) {
  const mark = { name: item.name, was: songOf(g.track), until: Infinity };
  starting.set(g.id, mark);
  draw();
  const why = await Promise.resolve(item.play()).catch(() => `${whoIs(g)} didn't answer.`);
  if (starting.get(g.id) !== mark) return;
  if (why) { starting.delete(g.id); say(why); draw(); } else mark.until = Date.now() + 6000;
  refresh();
}

function lineUpRow(g) {
  const row = el("div", "lineup");
  for (const item of lineUp(g)) {
    const b = el("button", "chip", item.name);
    if (item.tip) b.dataset.tip = item.tip;
    b.setAttribute("aria-label", `Play ${item.name} in ${whoIs(g)}`);
    b.onclick = () => start(g, item);
    row.append(b);
  }
  return row;
}

// ---------- playing together ----------

const onItsOwn = g => g.id === "mac";                                  // this Mac can't join Sonos rooms
const others = g => onItsOwn(g) ? [] : house.filter(x => x !== g && !onItsOwn(x)).flatMap(x => x.rooms);
function joinRow(g) {
  const row = el("div", "joins");
  for (const r of others(g)) {
    const b = el("button", "chip join", `+ ${r.name}`);
    b.setAttribute("aria-label", `Play ${whoIs(g)} in ${r.name} too`);
    b.onclick = () => { b.classList.add("busy"); tell(r.name, vow.join(r.host, g.id), () => b.classList.remove("busy")); };
    row.append(b);
  }
  return row;
}

function roomRow(r, grouped) {
  const row = el("div", "room" + (r.muted ? " muted" : ""));
  row.dataset.id = r.id;
  const num = el("span", "num", String(r.volume));
  row.append(el("span", "name", r.name),
    slider(r.volume, `${r.name} volume`, v => { num.textContent = v; hold(`room:${r.id}`, v); vow.set_volume(r.host, v); }),
    num, mute(r, row));
  if (grouped) row.append(button("icon-btn part", `${r.name} on its own`, icon("x"), () => { row.classList.add("busy"); tell(r.name, vow.leave(r.host), () => row.classList.remove("busy")); }));
  return row;
}

function card(g) {
  const on = playing(g), solo = g.rooms.length === 1;
  const rows = solo ? [] : g.rooms.map(r => roomRow(r, true));
  const soon = starting.get(g.id), quiet = !g.track.title && !g.track.source && !soon;
  const folds = !solo || others(g).length > 0 || (!quiet && lineUp(g).length > 0);
  const box = el("div", "group" + (on ? " playing" : "") + (open.has(g.id) && folds ? " open" : "") + (soon ? " starting" : "") + (solo && g.rooms[0].muted ? " muted" : ""));
  box.dataset.id = g.id;
  const cover = el("div", "cover");
  const data = coverOf(g.track);
  if (data) cover.style.backgroundImage = `url("${data}")`; else cover.classList.add("none");
  const text = el("div", "text");
  const rooms = el("p", "rooms");
  const bars = el("span", "bars");
  bars.append(el("i"), el("i"), el("i"));
  rooms.append(el("span", "", g.rooms.map(r => r.name).join(" + ")), bars);
  const what = soon ? (soon.name ? `Starting ${soon.name}…` : g.track.title) : [g.track.title || g.track.source, g.track.artist].filter(Boolean).join(" · ");
  text.append(rooms, el("p", "track", what || "Nothing playing"));

  const transport = el("div", "transport");
  const play = button("play", on ? "Pause" : "Play", icon(on ? "pause" : "play"), () => {
    const now = !playing(g);
    g.state = now ? "PLAYING" : "PAUSED_PLAYBACK";
    hold(`state:${g.id}`, g.state);
    draw();
    tell(whoIs(g), now ? vow.play(g.host) : vow.pause(g.host), () => { g.state = now ? "PAUSED_PLAYBACK" : "PLAYING"; holds.delete(`state:${g.id}`); });
    const b = $("groups").querySelector(`[data-id="${g.id}"] .play`);
    if (b) b.classList.add("flip");
  });
  const skip = way => {
    starting.set(g.id, { name: "", was: songOf(g.track), until: Date.now() + 5000 });
    draw();
    tell(whoIs(g), vow[way](g.host), () => starting.delete(g.id));
  };
  if (!quiet) transport.append(button("", "Previous", icon("prev"), () => skip("previous")), play, button("", "Next", icon("next"), () => skip("next")));

  const level = el("div", "level");
  const num = el("span", "num", String(g.volume));
  level.append(slider(g.volume, `${g.rooms.map(r => r.name).join(" and ")} volume`, v => {
    num.textContent = v; hold(`group:${g.id}`, v); vow.set_group_volume(g.host, v);
  }), num);
  if (folds) {
    const more = button("icon-btn more", solo ? "More" : "Each room", icon("chevron"), () => {
      if (open.has(g.id)) open.delete(g.id); else open.add(g.id);
      localStorage.setItem("menubar-open", JSON.stringify([...open]));
      box.classList.toggle("open", open.has(g.id));
      more.setAttribute("aria-expanded", String(open.has(g.id)));
    });
    more.setAttribute("aria-expanded", String(open.has(g.id)));
    level.append(more);
  }
  if (solo) level.append(mute(g.rooms[0], box));
  else {
    const all = el("button", "icon-btn mute gmute");
    all.innerHTML = MUTE_ICON;
    muteLabel(all, g.rooms, "this group");
    all.onclick = () => {
      setMuted(g.rooms, !allMuted(g.rooms));
      for (const row of rows) {
        const r = g.rooms.find(x => x.id === row.dataset.id);
        row.classList.toggle("muted", r.muted);
        muteLabel(row.querySelector(".mute"), [r], "");
      }
      muteLabel(all, g.rooms, "this group");
      drawn.set(g.id, shows(g));                                    // changed in place: no need to draw it again
      syncAll();
    };
    level.append(all);
  }
  box.append(cover, text, transport, level);
  if (quiet && lineUp(g).length) box.append(lineUpRow(g));            // nothing on: what to play is right there
  if (folds) {
    const fold = el("div", "fold"), inner = el("div");
    inner.append(...rows);
    if (others(g).length) inner.append(joinRow(g));
    if (!quiet && lineUp(g).length) inner.append(lineUpRow(g));
    fold.append(inner);
    box.append(fold);
  }
  return box;
}

// What a card shows; a card whose answer has not changed is not drawn again (so nothing under the pointer jumps)
const shows = g => JSON.stringify([g.state, g.track.title, g.track.artist, g.track.source, coverOf(g.track).length, g.volume,
  g.rooms.map(r => [r.id, r.name, r.volume, r.muted]), starting.get(g.id)?.name, others(g).map(r => r.name), lineUp(g).map(x => x.name)]);

function draw() {
  if (!house.length) return;
  if (document.querySelector("input[type=range]:active")) return;      // never under a finger
  const cards = house.map(g => {
    const key = shows(g), old = $("groups").querySelector(`[data-id="${g.id}"]`);
    if (old && drawn.get(g.id) === key) return old;
    drawn.set(g.id, key);
    return card(g);
  });
  const now = [...$("groups").children];
  if (cards.length !== now.length || cards.some((c, i) => c !== now[i])) $("groups").replaceChildren(...cards);
  syncAll();
}

// One at a time: Vow answers the page's calls in turn, so asking again before the last answer came back
// (a slow or sleeping speaker makes each take seconds) would pile calls up behind everything else.
let asking = false;
const known = new Map();   // group id -> its last answer
async function refresh() {
  if (!speaker || asking) return;
  asking = true;
  const h = await vow.state(speaker).catch(() => null);
  asking = false;
  if (!h || h.error) return;
  for (const g of h.groups) {
    const was = known.get(g.id);                 // a speaker that did not answer keeps what it last said
    if (!g.answered && was) Object.assign(g, { state: was.state, track: was.track, volume: was.volume });
    if (g.answered) known.set(g.id, g);
    const s = held(`state:${g.id}`), v = held(`group:${g.id}`);
    if (s) g.state = s.value;
    if (v) g.volume = v.value;
    for (const r of g.rooms) {
      const m = held(`mute:${r.id}`), rv = held(`room:${r.id}`);
      if (m) r.muted = m.value;
      if (rv) r.volume = rv.value;
    }
  }
  house = h.groups;
  for (const [id, s] of starting) {
    const g = house.find(x => x.id === id);
    if (!g || (g.track.title && songOf(g.track) !== s.was) || Date.now() > s.until) starting.delete(id);
  }
  draw();
}

const onSonos = () => Boolean(speaker) && speaker !== "mac";
function remembered() { try { return localStorage.getItem("speaker") || ""; } catch (_) { return ""; } }

// Until there is a Sonos speaker, keep looking: take the one the window has found, else search, at most once a
// minute. The first search can come up empty only because macOS was still asking to allow the local network.
let lookedAt = 0;
async function findSonos() {
  let host = remembered();
  if (!host && !await vow.welcomed().catch(() => true)) return;       // the window says why first, then macOS asks
  if (!host && Date.now() - lookedAt > 60000) {
    lookedAt = Date.now();
    host = await vow.discover().catch(() => "");
  }
  if (host) speaker = host;
}

async function tick() {
  if (document.hidden) return;
  loadRecents();
  if (speaker) refresh();
  if (onSonos()) return;
  await findSonos();
  if (onSonos()) refresh();
}

async function connect() {
  await findSonos();
  if (!speaker && await vow.has_mac().catch(() => false)) speaker = "mac";
  if (speaker) refresh();
  else {
    const offline = await vow.network_trouble().catch(() => "") === "offline";
    $("groups").replaceChildren(el("p", "note", offline ? "This computer isn't on a network." : await vow.welcomed().catch(() => true) ? "No speakers found. Still looking." : "Open Volyme to find your speakers."));
  }
  loadRecents();
  setInterval(tick, 3000);
  document.addEventListener("visibilitychange", tick);   // fresh as it opens
}

$("mute-all").innerHTML = MUTE_ICON;
$("mute-all").onclick = () => {
  const rooms = house.flatMap(g => g.rooms);
  if (!rooms.length) return;
  setMuted(rooms, !allMuted(rooms));
  syncAll();
  draw();
};
$("open").onclick = () => vowWindow.show();
connect();
