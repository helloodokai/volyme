/* Keep playing: one song after another for as long as you like, from a style you type, an artist, a saved song, the
   song playing, or words said to Ask. Two songs are always lined up in the room's queue. When one is needed the model
   names artists who belong, Spotify gives their real songs, and the model picks the one that follows best, or none, and
   is asked again (radio.vow). Each ask says what has played, what you skipped soon after it started, what you saved or
   liked and what you turned down, so it steers as you listen. On Sonos the songs fade into each other while it is on,
   and the room goes back to how it was after. Shown only once Spotify is set up. It is kept between runs; it ends when
   you stop it or the room plays something else.
   Uses app.js's helpers ($, el, current, playing, names, render) and listen.js's streams. */

const RADIO_KEY = "volyme.radio";
const NUDGES = { calmer: "livelier", livelier: "calmer", older: "newer", newer: "older", deeper: "" };
const AHEAD = 2, OWN_EVERY = 5, TRIES = 3;       // songs lined up; how often an artist you asked for comes back; goes at a song that fits
let radio = radioFresh();
let radioBusy = 0, radioRuns = 0, radioChecked = 0, radioSaid = "", radioSaidTimer = 0;   // radioBusy: the run choosing now, 0 for none

function radioFresh() {
  return { on: false, group: "", seed: "", typed: false, had: [], lost: [], refused: [], skipped: [], nudges: [], mix: localStorage.getItem("volyme.radio-mix") || "mixed",
           top: [], by: "", own: [], fade: null, cur: null, curAt: 0, strays: 0, line: [] };
  // lost: artists Spotify doesn't have; refused: songs that didn't belong; by, own: the artist you asked for and their songs still
  // to come; fade: { host, was } while Volyme has the room's crossfade; line: what was lined up, in order, each with why
}
function radioKeep() { localStorage.setItem(RADIO_KEY, JSON.stringify(radio)); }
try { const kept = JSON.parse(localStorage.getItem(RADIO_KEY) || "null"); if (kept && kept.on) radio = { ...radioFresh(), ...kept }; } catch (e) {}

const radioReady = () => typeof spotifyAccount !== "undefined" && spotifyAccount !== "nokey";
// Speakers and Spotify name a song in slightly different ways: who else is on it and which pressing it is don't count (match.vow)
const songWords = t => (t || "").toLowerCase().replace(/['’]/g, "").replace(/\s*(?:[([]|\s[-–/]\s|\s)(?:feat|ft|featuring)\b.*$/, "")
  .replace(/\s*(?:[([]|\s[-–/]\s)(?:[\d\s]*remaster(?:ed)?[\d\s]*|radio edit|single version|album version|original mix|mono|stereo)[)\]]?\s*$/, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const sameSong = (a, b) => {
  const x = (a.artist || "").toLowerCase(), y = (b.artist || "").toLowerCase();
  return (songWords(a.title) || a.title) === (songWords(b.title) || b.title) && (x.includes(y) || y.includes(x));
};
const radioHad = t => radio.had.some(x => sameSong(x, t));

const mixed = list => list.map(x => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map(x => x[1]);

// What the model is told: the station, with what you saved, liked and turned down among its songs worked out now.
function radioStation() {
  const mine = list => radio.had.filter(x => list.some(y => sameSong(x, y)));
  const liked = radio.had.filter(x => spotifyLikes.get(`${x.title}\n${x.artist}`)?.liked);
  const kept = [...mine(savedSongs), ...liked];
  const nope = mine(dislikedSongs);
  return { seed: radio.seed, typed: radio.typed, had: radio.had, lost: radio.lost, refused: radio.refused, skipped: [...radio.skipped, ...nope], kept, nudges: radio.nudges, mix: radio.mix, top: radio.top };
}

let radioPatience = 45000;                         // how long the model may take before it is let go and asked again later

// What the model says, once it has said it all
async function radioHear(starting) {
  const s = await starting.catch(e => ({ stream: 0, error: String(e.message || e) }));
  if (!s.stream) throw new Error(noModel(s.error) || "The model didn't answer");
  const until = Date.now() + radioPatience;
  let text = "";
  for (;;) {
    if (Date.now() > until) { vow.stream_stop(s.stream).catch(() => {}); throw new Error("The model is taking too long"); }
    const p = await streamPoll(s.stream).catch(() => ({ text: "", done: true, error: "failed" }));
    text += p.text;
    if (p.done) { if (p.error) throw new Error("The model didn't answer"); return text; }
    await wait(100);
  }
}

// An artist you asked for by name: their own songs, in no set order, a few of them spread through the set
async function radioOwn(name) {
  const r = await vow.artist_songs(name);
  if (r.error) throw new Error(r.error);
  radio.by = name;
  radio.own = mixed(r.picks).map(({ title, artist }) => ({ title, artist }));
}
function ownTurn() {
  while (radio.own.length && radioHad(radio.own[0])) radio.own.shift();
  const last = radio.had.slice(-(OWN_EVERY - 1));
  if (!radio.own.length || (last.length && (last.length < OWN_EVERY - 1 || last.some(s => s.own)))) return null;
  return { ...radio.own.shift(), own: true, why: `More ${radio.by}, as you asked` };
}

// The next song, { title, artist, why }: one that Spotify has, that hasn't had its turn, and that the model says belongs.
async function radioPick() {
  const run = radio;
  for (let go = 1; go <= TRIES; go++) {
    const own = ownTurn();
    if (own) return own;
    const station = JSON.stringify(radioStation()), at = stamp();
    const found = await vow.radio_found(await radioHear(vow.radio_start(station, at)), station, at);
    if (run !== radio) return null;
    if (radio.typed && found.by) { radio.typed = false; await radioOwn(found.by); if (run !== radio) return null; continue; }
    radio.typed = false;
    if (found.error) throw new Error(found.error);
    radio.lost.push(...found.lost);
    if (!found.songs.length) continue;
    const before = radio.had[radio.had.length - 1] || { title: "", artist: "" };
    const said = await radioHear(vow.radio_choose(station, before.title, before.artist, JSON.stringify(found.songs), go === TRIES));
    const pick = await vow.radio_choice(said, found.songs.length, go === TRIES);
    if (run !== radio) return null;
    if (pick.at >= 0) return { title: found.songs[pick.at].title, artist: found.songs[pick.at].artist, why: go === TRIES ? "" : pick.why };
    radio.refused.push(...found.songs.map(({ title, artist }) => ({ title, artist })));
  }
  throw new Error("Couldn't find a song that fits just now");
}

// It goes into the set by the name the room was sent; one that couldn't be is not tried again
function radioSent(song, r) {
  const { id, title, artist } = r.songs[0], s = { ...song, title, artist };
  if (!id) { radio.refused.push({ title, artist }); return false; }
  radio.line.push(s);
  if (!radioHad(s)) radio.had.push(s);
  return true;
}

function radioSay(text, linger) {
  radioSaid = text;
  clearTimeout(radioSaidTimer);
  if (text && onScreen()) say(text);              // the strip is on Now playing; elsewhere the line at the bottom says it
  if (linger) radioSaidTimer = setTimeout(() => { radioSaid = ""; renderAir(); }, linger);
  renderAir();
}

// ---------- one song into the next, on Sonos ----------

let radioBlend = localStorage.getItem("volyme.radio-blend") !== "no";
async function radioFade(g) {
  if (!radioBlend || isMac(g) || radio.fade) return;
  const fade = { host: g.host, was: await vow.crossfade(g.host).catch(() => true) };      // can't tell: leave it as it is after
  if (!fade.was) await vow.set_crossfade(g.host, true).catch(() => false);
  radio.fade = fade;
}
// Back to how the room had it
function radioUnfade() {
  if (radio.fade && !radio.fade.was) vow.set_crossfade(radio.fade.host, false).catch(() => {});
  radio.fade = null;
}
function radioMoved(to) {                          // the music went to another room (app.js)
  radioUnfade();
  radio.group = to.id;
  radioFade(to).then(radioKeep);
  radioKeep();
}
$("air-blend").onclick = () => {
  radioBlend = !radioBlend;
  localStorage.setItem("volyme.radio-blend", radioBlend ? "yes" : "no");
  const g = home && home.groups.find(x => x.id === radio.group);
  if (!radioBlend) radioUnfade();
  else if (g && radio.on) radioFade(g).then(radioKeep);
  radioKeep();
  renderAir();
};

// Starts in group g. seed is what it is held to, in words; typed: they are your own words, which may name an artist.
// open: songs to begin with (a saved song, or some by the artist by), the first at once and the rest spread through it;
// keep: the song playing now carries on and the set follows it. true once it plays, else why not.
async function radioStart(g, seed, { open = [], by = "", keep = false, typed = false } = {}) {
  if (!g) return "Pick a room first";
  radioUnfade();
  const run = radio = { ...radioFresh(), on: true, group: g.id, seed, typed, by, own: open.map(({ title, artist }) => ({ title, artist })) };
  const me = radioBusy = ++radioRuns;
  if (keep && g.track.title) radio.had.push({ title: g.track.title, artist: g.track.artist });
  radioKeep();
  radioSay("Choosing the first song…");
  try {
    radio.top = (await vow.spotify_top_tracks().catch(() => ({ songs: [] }))).songs || [];
    if (run !== radio) return true;
    const first = keep ? await radioPick() : radio.own.length ? { ...radio.own.shift(), own: Boolean(by), why: "" } : await radioPick();
    if (run !== radio || !radio.on) return true;
    await inOrder(g);
    const at = keep ? await queueSpot(g) : -1;
    const r = at >= 0 ? await vow.queue_songs(g.host, g.id, songJson([first]), at + 1) : await vow.play_songs(g.host, g.id, songJson([first]));
    if (r.error) throw new Error(r.error);
    if (run !== radio) return true;
    if (at >= 0) radio.line = [{ title: g.track.title, artist: g.track.artist, why: "" }];
    radio.cur = at >= 0 ? { title: g.track.title, artist: g.track.artist } : { title: r.songs[0].title, artist: r.songs[0].artist };
    radio.curAt = Date.now();
    if (!radioSent(first, r)) throw new Error("The room wouldn't take it");
    await radioFade(g);
    radioKeep();
    radioSay("");
    return true;
  } catch (e) {
    if (run !== radio) return true;
    radioUnfade();
    radio.on = false;
    radioKeep();
    radioSay(e.message, 8000);
    return e.message;
  } finally {
    if (radioBusy === me) { radioBusy = 0; radioChecked = 0; }
    refresh();
  }
}

// Where in its queue the group is, -1 when it isn't playing from one; and how many songs come after.
// This Mac has no queue to read, so there Volyme goes by what it lined up itself.
async function queueSpot(g) {
  if (isMac(g)) return g.track.service === "Spotify" ? 0 : -1;
  const u = await vow.up_next(g.host).catch(() => null);
  return u ? u.current : -1;
}
async function songsLeft(g) {
  if (isMac(g)) {
    const at = radio.line.findIndex(x => sameSong(x, g.track));
    return at < 0 ? Infinity : radio.line.length - 1 - at;
  }
  const u = await vow.up_next(g.host);
  return u && u.current >= 0 ? u.items.length - 1 - u.current : Infinity;
}

function radioStop() {
  radioUnfade();
  radio.on = false;
  radioKeep();
  radioSay("");
}

// Lines songs up until there are two to come. replace: those lined up already go, as what you want has changed.
async function radioFill(g, replace) {
  if (radioBusy && !replace) return;
  const run = radio, me = radioBusy = ++radioRuns;
  if (replace) {
    radioSay("Changing what's next…");
    const at = radio.line.findIndex(x => radio.cur && sameSong(x, radio.cur)), gone = radio.line.slice(at + 1);
    radio.line = radio.line.slice(0, at + 1);
    radio.had = radio.had.filter(x => !gone.some(y => sameSong(x, y)));       // they never played
  }
  const mine = () => run === radio && radio.on && radioBusy === me;
  try {
    for (let left = replace ? 0 : await songsLeft(g); mine() && left < AHEAD; left++) {
      const song = await radioPick();
      if (!song || !mine()) return;
      let keep = -1;
      if (replace && !left) { const at = await queueSpot(g); if (at >= 0) keep = at + 1; }
      const r = await vow.queue_songs(g.host, g.id, songJson([song]), keep);
      if (run !== radio) return;
      if (!radioSent(song, r)) throw new Error(r.error || "The room wouldn't take it");
      radioKeep();
      if (replace && !left) radioSay("");
      renderAir();
    }
    radioChecked = Date.now();
  } catch (e) {
    if (!mine()) return;
    radioSay(e.message, 8000);
    radioChecked = Date.now() + 40000;             // another go in a minute: there is still a song or two to come
  } finally {
    if (radioBusy === me) radioBusy = 0;
  }
}

function radioNudge(n) {
  const g = home && home.groups.find(x => x.id === radio.group);
  if (!g || !radio.on) return;
  if (radio.nudges.includes(n)) radio.nudges = radio.nudges.filter(x => x !== n);
  else radio.nudges = [...radio.nudges.filter(x => x !== NUDGES[n]), n].slice(-3);
  radioKeep();
  renderAir();
  radioFill(g, true);
}

function radioMix(m) {
  if (radio.mix === m) return;
  radio.mix = m;
  localStorage.setItem("volyme.radio-mix", m);
  radioKeep();
  renderAir();
  const g = home && home.groups.find(x => x.id === radio.group);
  if (g && radio.on) radioFill(g, true);
}

// Called on every render: follows the song in the station's room, notes quick skips, ends the station when the
// room has moved on to something else, and keeps two songs lined up.
function radioSync() {
  if (!radio.on) { renderAir(); return; }
  const g = home.groups.find(x => x.id === radio.group);
  if (!g) { radioStop(); return; }
  const t = g.track;
  if (t.title && !(radio.cur && sameSong(radio.cur, t))) {
    if (radio.cur && radioHad(radio.cur) && Date.now() - radio.curAt < 45000 && !radio.skipped.some(x => sameSong(x, radio.cur))) radio.skipped.push(radio.cur);
    radio.cur = { title: t.title, artist: t.artist };
    radio.curAt = Date.now();
    radio.strays = radioHad(t) || radioBusy ? 0 : radio.strays + 1;
    radioKeep();
    if (radio.strays >= 2) { radioStop(); radioSay("The room is playing something else, so this has stopped", 6000); return; }
  }
  if (!radioBusy && playing(g) && Date.now() - radioChecked > 20000) {
    radioChecked = Date.now();
    radioFill(g, false);
  }
  renderAir();
}

// The song after this one, and why it was chosen
function radioNext() {
  const at = radio.cur ? radio.line.findIndex(x => sameSong(x, radio.cur)) : -1;
  return at < 0 ? null : radio.line[at + 1] || null;
}
function nextWords() {
  const n = radioNext();
  return !n ? "Choosing the next song…" : `Next: ${n.title} by ${n.artist}${n.why ? `. ${n.why}` : ""}`;
}

function renderAir() {
  const g = home && home.groups.find(x => x.id === radio.group);
  const here = radio.on && g && current() && current().id === g.id;
  if (!$("find").hidden) renderFind();
  const show = here || (radioSaid && !radio.on);
  $("air").hidden = !show;
  if (!show) return;
  $("air-text").textContent = radio.on ? `Keep playing: ${radio.seed}` : radioSaid;
  $("air-next").hidden = !radio.on;
  $("air-next").textContent = radioSaid || nextWords();
  $("air-blend").hidden = isMac(g);
  $("air-blend").setAttribute("aria-pressed", String(radioBlend));
  $("air-stop").hidden = !radio.on;
  $("air-steer").hidden = !radio.on;
  for (const b of document.querySelectorAll("#air-steer [data-nudge]")) b.setAttribute("aria-pressed", String(radio.nudges.includes(b.dataset.nudge)));
  for (const b of document.querySelectorAll("#air-steer [data-mix]")) b.setAttribute("aria-pressed", String(radio.mix === b.dataset.mix));
}

function toggleRadio() {
  const g = current();
  if (!g) return;
  if (radio.on && radio.group === g.id) { radioStop(); return; }
  if (g.track.title && !isProgramme(g.track)) radioStart(g, g.track.artist ? `${g.track.title} by ${g.track.artist}` : g.track.title, { keep: true });
}
$("radio-open").onclick = toggleRadio;
$("air-stop").onclick = radioStop;
for (const b of document.querySelectorAll("#air-steer [data-nudge]")) b.onclick = () => radioNudge(b.dataset.nudge);
for (const b of document.querySelectorAll("#air-steer [data-mix]")) b.onclick = () => radioMix(b.dataset.mix);
