/* Radio: a station that keeps going, from the song playing, a saved song, or words said to Ask. The model names
   the songs (radio.vow), Spotify finds them, and they join the room's Sonos queue ten at a time; when three are
   left, ten more come. Each ask says what the station has had, what you skipped soon after it started, what you
   saved or liked and what you turned down while it played, so it steers as you listen. Shown only once Spotify
   is set up, since that is how the songs are found. The station is kept between runs; it ends when you stop it
   or the room plays something else.
   Uses app.js's helpers ($, el, current, playing, names, render) and listen.js's streams. */

const RADIO_KEY = "volyme.radio";
const NUDGES = { calmer: "livelier", livelier: "calmer", older: "newer", newer: "older", deeper: "" };
let radio = radioFresh();
let radioBusy = false, radioChecked = 0, radioSaid = "", radioSaidTimer = 0;

function radioFresh() {
  return { on: false, group: "", seed: "", had: [], lost: [], skipped: [], nudges: [], mix: localStorage.getItem("volyme.radio-mix") || "mixed",
           top: [], cur: null, curAt: 0, strays: 0, line: [] };   // lost: named by the model, but not on Spotify; line: what was lined up, in order, for a room that can't say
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

// What the model is told: the station, with what you saved, liked and turned down among its songs worked out now.
function radioStation() {
  const mine = list => radio.had.filter(x => list.some(y => sameSong(x, y)));
  const liked = radio.had.filter(x => spotifyLikes.get(`${x.title}\n${x.artist}`)?.liked);
  const kept = [...mine(savedSongs), ...liked];
  const nope = mine(dislikedSongs);
  return { seed: radio.seed, had: [...radio.lost, ...radio.had], skipped: [...radio.skipped, ...nope], kept, nudges: radio.nudges, mix: radio.mix, top: radio.top };
}

// The next ten songs, as the model names them and Volyme keeps them (new to the station, none you turned down).
async function radioBatch() {
  const station = JSON.stringify(radioStation());
  const s = await vow.radio_start(station).catch(e => ({ stream: 0, error: String(e.message || e) }));
  if (!s.stream) throw new Error(noModel(s.error) || "The model didn't answer");
  let text = "";
  for (;;) {
    const p = await streamPoll(s.stream).catch(e => ({ text: "", done: true, error: "failed" }));
    text += p.text;
    if (p.done) { if (p.error) throw new Error("The model didn't answer"); break; }
    await wait(250);
  }
  const songs = await vow.radio_songs(text, station).catch(() => []);
  if (!songs.length) throw new Error("The model had no songs to add");
  return songs;
}

// What the station has had is what the room was sent, by its real names
function radioSent(songs, r) {
  const sent = asSent(songs, r), names = list => list.map(({ title, artist }) => ({ title, artist })), plays = names(thatPlay(sent));
  radio.line.push(...plays);
  radio.had.push(...plays.filter(s => !radioHad(s)));
  radio.lost.push(...names(sent.filter(s => s.lost)));
}

function radioSay(text, linger) {
  radioSaid = text;
  clearTimeout(radioSaidTimer);
  if (text && onScreen()) say(text);              // the strip is on Now playing; elsewhere the line at the bottom says it
  if (linger) radioSaidTimer = setTimeout(() => { radioSaid = ""; renderAir(); }, linger);
  renderAir();
}

// Songs set among others: the first of them leads, and the rest come back every few songs
const weave = (some, others) => { const step = Math.ceil(others.length / Math.max(1, some.length)); return [...some.flatMap((s, i) => [s, ...others.slice(i * step, (i + 1) * step)]), ...(some.length ? [] : others)]; };

// Starts a station in group g. seed is what it starts from, in words. open: songs that must be in it, one of them
// first (a saved song, or some by the artist it is for);
// keep: the song playing now carries on and the station follows it.
async function radioStart(g, seed, { open = [], keep = false } = {}) {
  if (!g || radioBusy) return "Radio is busy";
  radio = { ...radioFresh(), on: true, group: g.id, seed };
  if (keep && g.track.title) radio.had.push({ title: g.track.title, artist: g.track.artist });
  radio.had.push(...open);
  radioKeep();
  radioBusy = true;
  radioSay("Tuning in…");
  try {
    const top = await vow.spotify_top_tracks().catch(() => ({ songs: [] }));
    radio.top = top.songs || [];
    const batch = await radioBatch();
    const songs = weave(open.map(({ title, artist }) => ({ title, artist })), batch);
    let r;
    await inOrder(g);
    const at = keep ? await queueSpot(g) : -1;
    if (at >= 0) r = await vow.queue_songs(g.host, g.id, songJson(batch), at + 1);
    else r = await vow.play_songs(g.host, g.id, songJson(songs));
    if (r.error) throw new Error(r.error);
    radio.line = at >= 0 ? [{ title: g.track.title, artist: g.track.artist }] : [];
    radioSent(at >= 0 ? batch : songs, r);
    radioKeep();
    radioSay(`${r.queued} songs on the way${r.missing ? `, ${r.missing} not on Spotify` : ""}`, 6000);
    return true;
  } catch (e) {
    radio.on = false;
    radioKeep();
    radioSay(e.message, 8000);
    return e.message;
  } finally {
    radioBusy = false;
    radioChecked = Date.now();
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
  radio.on = false;
  radioKeep();
  radioSay("");
}

// Ten more: at the end of the queue (keep -1), or in place of everything after the song playing (a nudge).
async function radioMore(g, replace) {
  if (radioBusy) return;
  radioBusy = true;
  radioSay(replace ? "Changing what's next…" : "");
  try {
    const batch = await radioBatch();
    let keep = -1;
    if (replace) { const at = await queueSpot(g); if (at >= 0) keep = at + 1; }
    const r = await vow.queue_songs(g.host, g.id, songJson(batch), keep);
    if (r.error) throw new Error(r.error);
    if (replace && radio.cur) radio.line = [radio.cur];
    radioSent(batch, r);
    radioKeep();
    if (replace) radioSay("Next songs changed", 5000);
  } catch (e) {
    radioSay(e.message, 8000);
    radioChecked = Date.now() + 5 * 60000;          // asking again at once would only make things worse
    return;
  } finally {
    radioBusy = false;
  }
  radioChecked = Date.now();
}

function radioNudge(n) {
  const g = home && home.groups.find(x => x.id === radio.group);
  if (!g || !radio.on) return;
  if (radio.nudges.includes(n)) radio.nudges = radio.nudges.filter(x => x !== n);
  else radio.nudges = [...radio.nudges.filter(x => x !== NUDGES[n]), n].slice(-3);
  radioKeep();
  renderAir();
  radioMore(g, true);
}

function radioMix(m) {
  if (radio.mix === m) return;
  radio.mix = m;
  localStorage.setItem("volyme.radio-mix", m);
  radioKeep();
  renderAir();
  const g = home && home.groups.find(x => x.id === radio.group);
  if (g && radio.on) radioMore(g, true);
}

// Called on every render: follows the song in the station's room, notes quick skips, ends the station when the
// room has moved on to something else, and tops the queue up when three songs are left.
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
    if (radio.strays >= 2) { radioStop(); radioSay("Radio stopped: the room is playing something else", 6000); return; }
  }
  if (!radioBusy && playing(g) && Date.now() - radioChecked > 20000) {
    radioChecked = Date.now();
    songsLeft(g).then(left => { if (radio.on && left <= 3) radioMore(g, false); }).catch(() => {});
  }
  renderAir();
}

function renderAir() {
  const g = home && home.groups.find(x => x.id === radio.group);
  const here = radio.on && g && current() && current().id === g.id;
  const show = here || (radioSaid && !radio.on);
  $("air").hidden = !show;
  if (!show) return;
  $("air-text").textContent = radio.on ? `Radio from ${radio.seed}${radioSaid ? ` · ${radioSaid}` : ""}` : radioSaid;
  $("air-stop").hidden = !radio.on;
  $("air-steer").hidden = !radio.on;
  for (const b of document.querySelectorAll("#air-steer [data-nudge]")) b.setAttribute("aria-pressed", String(radio.nudges.includes(b.dataset.nudge)));
  for (const b of document.querySelectorAll("#air-steer [data-mix]")) b.setAttribute("aria-pressed", String(radio.mix === b.dataset.mix));
}

function toggleRadio() {
  const g = current();
  if (!g) return;
  if (radio.on && radio.group === g.id) { radioStop(); renderFind(); return; }
  if (g.track.title && !isProgramme(g.track)) radioStart(g, g.track.artist ? `${g.track.title} by ${g.track.artist}` : g.track.title, { keep: true });
}
$("radio-open").onclick = toggleRadio;
$("air-stop").onclick = radioStop;
for (const b of document.querySelectorAll("#air-steer [data-nudge]")) b.onclick = () => radioNudge(b.dataset.nudge);
for (const b of document.querySelectorAll("#air-steer [data-mix]")) b.onclick = () => radioMix(b.dataset.mix);
