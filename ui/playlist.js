/* A playlist of 20 from the song playing, written by the model chosen in Settings, as it arrives. */

const list = {
  track: null,     // the song it starts from
  stream: 0,       // the model's answer still arriving (0: none)
  text: "",        // the answer so far, one "Title | Artist" per line
  lines: 0,        // complete lines read into songs so far
  songs: [],       // [{title, artist, lost}], the song playing first; lost: why it was left out, or ""
  done: false,
  error: "",
  by: "",
};

const LIST_WHY = {
  off: "The model on this Mac is off. Turn it on in Settings, and it will make playlists from what is playing.",
  connect: "Choose a model in Settings, and it will make playlists from what is playing.",
  model: "Choose a model in Settings, and it will make playlists from what is playing.",
};

// The last playlist is kept, over a restart too, until another is made
const LIST_KEY = "volyme.playlist";
function keepList() { if (list.songs.length > 1) localStorage.setItem(LIST_KEY, JSON.stringify({ track: list.track, songs: list.songs, by: list.by })); }
try { const kept = JSON.parse(localStorage.getItem(LIST_KEY) || "null"); if (kept?.track && kept.songs.length > 1) Object.assign(list, kept, { done: true }); } catch (_) { /* none kept */ }

// Does something with the list that looks its songs up on Spotify (does gives them as sent); then the list says what they really are
async function nameList(does) {
  const from = list.songs, { sent } = await does(from);
  if (!sent.length || list.songs !== from) return;             // it didn't happen, or there is a new list by now
  list.songs = sent;
  keepList();
  renderPlaylist();
}

// Opening shows the last playlist made, or makes the first; after that a new one is only made when asked for (each
// costs a model call)
function openPlaylist() {
  over("playlist");
  renderPlaylist();
  const t = playingTrack();
  if (t && !list.track) startPlaylist(t);           // asked for, and none made yet: start
}

function playingTrack() {
  const g = current();
  return g && g.track.title ? trackOf(g) : null;
}

function stopPlaylist() {
  if (list.stream) vow.stream_stop(list.stream).catch(() => {});
  list.stream = 0;
}

async function startPlaylist(t) {
  stopPlaylist();
  Object.assign(list, { track: t, text: "", lines: 0, songs: [{ title: t.title, artist: t.artist }], done: false, error: "", by: "" });
  $("playlist-said").hidden = true;
  renderPlaylist();
  try {
    const s = await vow.playlist_start(t.title, t.artist, t.album === t.source ? "" : t.album);
    if (!sameTrack(t, list.track)) { if (s.stream) vow.stream_stop(s.stream).catch(() => {}); return; }
    if (s.error) { list.error = LIST_WHY[s.error] || s.error; list.done = true; }
    else { list.stream = s.stream; list.by = s.by; }
  } catch (e) { list.error = String(e.message || e); list.done = true; }
  renderPlaylist();
}

let listReading = false;
async function pollPlaylist() {
  if (listReading || !list.stream) return;
  listReading = true;
  const id = list.stream;
  try {
    const p = await streamPoll(id);
    if (id !== list.stream) return;
    list.text += p.text;
    if (p.done) { list.stream = 0; list.done = true; if (p.error) list.error = p.error; }
    const whole = p.done ? list.text : list.text.slice(0, list.text.lastIndexOf("\n") + 1);
    const lines = whole.split("\n").length;
    if (lines !== list.lines || p.done) {              // read the songs once a line is complete
      list.lines = lines;
      list.songs = await vow.playlist_songs(list.track.title, list.track.artist, whole);
      checkSongs(list.songs.slice(1), renderPlaylist);
    }
    if (p.done && !p.error) keepList();
    if (p.text || p.done) renderPlaylist();
  } catch (e) {
    list.stream = 0; list.done = true; list.error = String(e.message || e);
    renderPlaylist();
  } finally {
    listReading = false;
  }
}

// Where songs open, from Settings: "spotify", "apple" or "both"
let musicService = "both";
function showService() {
  for (const b of document.querySelectorAll("#music-service button")) b.setAttribute("aria-checked", String(b.dataset.service === musicService));
}
vow.music_service().then(s => { musicService = s; showService(); render(); }).catch(() => {});
for (const b of document.querySelectorAll("#music-service button")) {
  b.onclick = async () => {
    musicService = await vow.set_music_service(b.dataset.service).catch(() => musicService);
    showService();
    render(); renderPlaylist();
    if (!$("heard").hidden) loadHeard();
    if (!$("moodmap").hidden) renderSpot();
  };
}
const SERVICES = [["spotify", "Spotify"], ["apple", "Apple Music"]];

// a song's way out to the chosen service: an icon for each, opening the song in the app (or on the web)
function serviceLinks(s) {
  const box = el("span", "services");
  for (const [service, name] of SERVICES) {
    if (musicService !== "both" && musicService !== service) continue;
    const b = el("button", `service ${service}`);
    b.dataset.tip = `Open in ${name}`;
    b.setAttribute("aria-label", `Open “${s.title}” in ${name}`);
    b.innerHTML = `<svg aria-hidden="true"><use href="#i-${service}"/></svg>`;
    b.onclick = e => { e.stopPropagation(); openSong(service, s.title, s.artist); };
    box.append(b);
  }
  return box;
}

function renderPlaylist() {
  if ($("playlist").hidden) return;
  const now = playingTrack();
  const n = list.songs.length;
  $("playlist-again").textContent = list.track ? "New list from this song" : "Make playlist";
  $("playlist-again").disabled = !now || Boolean(list.stream);
  if (!list.track) {
    $("playlist-count").textContent = "";
    $("playlist-writer").hidden = true;
    for (const id of ["playlist-csv", "playlist-txt", "playlist-play", "playlist-save"]) $(id).disabled = true;
    $("playlist-list").replaceChildren(el("li", "empty", now
      ? `Make a playlist of 20 songs that starts with “${now.title}”, chosen by the model in Settings.`
      : "Play something, then make a playlist of 20 songs that starts with it."));
    return;
  }
  $("playlist-count").textContent = list.stream ? `${n} of 20…` : n === 1 ? "1 song" : `${n} songs`;
  $("playlist-writer").hidden = !list.by;
  $("playlist-writer").textContent = list.by ? `Chosen by ${list.by}` : "";
  for (const id of ["playlist-csv", "playlist-txt"]) $(id).disabled = !list.done || n < 2;
  for (const id of ["playlist-play", "playlist-save"]) if (!$(id).textContent.includes("…")) $(id).disabled = !list.done || n < 2;
  const rows = list.songs.map((s, i) => {
    const row = el("li", "song track");
    row.append(el("span", "n", String(i + 1)));
    const what = el("div", "what");
    what.append(el("b", "", s.title), el("span", "", s.artist));
    row.append(withThumb(what, s));
    if (s.lost) markLost(row, s.lost); else if (i > 0) markKnown(row, s);
    row.append(serviceLinks(s));
    return row;
  });
  if (list.stream) rows.push(el("li", "empty", "Choosing…"));
  if (list.error) rows.push(el("li", "empty", list.error));
  $("playlist-list").replaceChildren(...rows);
}

async function exportPlaylist(format) {
  const path = await vow.export_playlist(format, list.track.title, songJson(list.songs)).catch(() => "");
  $("playlist-said").hidden = false;
  $("playlist-said").textContent = path ? `Exported to ${path}` : "Could not write the file";
}

$("playlist-open").onclick = openPlaylist;
$("playlist-again").onclick = () => { const t = playingTrack(); if (t) startPlaylist(t); };
$("playlist-csv").onclick = () => exportPlaylist("csv");
$("playlist-txt").onclick = () => exportPlaylist("txt");
setInterval(pollPlaylist, 200);
