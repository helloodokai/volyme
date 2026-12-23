// Your listening (stats from the heard log) and playing songs on a speaker.

function openOverlay(id) { for (const o of overlays) $(o).hidden = o !== id; }

// Leaving a screen, by the bar or Esc, does just what its own "Now playing" button does: a story, playlist or
// mood pick still being written stops with it, and anything finished is kept for next time.
function leaveScreens(except) {
  for (const id of overlays) if (id !== except && !$(id).hidden) $(`${id}-close`).click();
}

// The bar stays on every screen. The open screen's icon is lit; pressing it again goes back to Now playing,
// pressing another goes straight there. Screens opened from inside another (a song's story, its playlist,
// the queue, all notes) light nothing, and the bar still takes you anywhere from them.
const screenButtons = ["heard", "saved", "moodmap", "stats", "library", "settings"];
function lightBar() {
  for (const id of screenButtons) {
    const on = !$(id).hidden;
    $(`${id}-open`).classList.toggle("on", on);
    if (on) $(`${id}-open`).setAttribute("aria-current", "page"); else $(`${id}-open`).removeAttribute("aria-current");
  }
}
new MutationObserver(lightBar).observe(document.body, { subtree: true, attributeFilter: ["hidden"] });
document.querySelector(".top").addEventListener("click", e => {
  const b = e.target.closest("button");
  const id = b && screenButtons.find(s => b.id === `${s}-open`);
  if (!id) return;                                    // mute and ask work over any screen, as they are
  if (!$(id).hidden) { e.stopImmediatePropagation(); leaveScreens(); return; }
  leaveScreens(id);
}, true);

// ---------- your listening ----------

function bars(values, labels, title) {
  const most = Math.max(1, ...values);
  const box = el("div", "bars");
  values.forEach((v, i) => {
    const col = el("div", "bar");
    col.dataset.tip = `${labels[i]}: ${v} ${v === 1 ? "play" : "plays"}`;
    const fill = el("i"); fill.style.height = `${(v / most) * 100}%`;
    col.append(fill);
    box.append(col);
  });
  const wrap = el("section", "stat-block");
  wrap.append(el("h3", "", title), box);
  return wrap;
}

function ranking(title, counts) {
  const wrap = el("section", "stat-block");
  wrap.append(el("h3", "", title));
  const most = Math.max(1, ...counts.map(c => c.n));
  for (const c of counts) {
    const row = el("div", "rank");
    const name = el("span", "", c.name);
    const meter = el("i"); meter.style.width = `${(c.n / most) * 100}%`;
    row.append(name, el("b", "", String(c.n)), meter);
    wrap.append(row);
  }
  if (!counts.length) wrap.append(el("p", "say", "Nothing yet."));
  return wrap;
}

async function renderStats() {
  const s = await vow.listening_stats().catch(() => null);
  const body = $("stats-body");
  body.replaceChildren();
  if (!s || !s.plays) { $("stats-count").textContent = ""; body.append(el("p", "say", "Volyme keeps count as songs play. Come back after some listening.")); return; }
  $("stats-count").textContent = `${s.plays} plays · ${s.songs} songs · ${s.artists} artists`;
  const day = d => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "short", day: "numeric" });
  const hour = h => `${String(h).padStart(2, "0")}:00`;
  body.append(
    weekBlock(await vow.listening_week().catch(() => null)),
    tasteBlock(await vow.taste().catch(() => "")),
    bars(s.days.map(d => d.n), s.days.map(d => day(d.name)), "The last two weeks"),
    bars(s.hours, s.hours.map((_, h) => hour(h)), "Through the day"),
    ranking("Artists", s.top_artists),
    ranking("Songs", s.top_songs),
    ranking("Rooms", s.rooms),
    ranking("From", s.sources));
}

// The last seven days: the model's note on them, then what stood out. Genres, moods and energy come from the
// songs' sound cards, so they fill in as the mood map places songs.
let weekStream = 0;
function weekBlock(w) {
  const wrap = el("section", "stat-block week");
  wrap.append(el("h3", "", "This week"));
  if (!w || !w.plays) { wrap.append(el("p", "say", "Nothing heard in the last seven days.")); return wrap; }
  const note = el("p", "week-note");
  const again = el("button", "week-again", "Write it again");
  again.hidden = true;
  again.onclick = () => weekNote(note, again, true);
  wrap.append(note, again);
  weekNote(note, again, false);
  const facts = [`${w.plays} songs by ${w.artists} artists`];
  if (w.energy >= 0) facts.push(`energy ${w.energy} out of 10`);
  if (w.late) facts.push(`${w.late} after 10pm`);
  wrap.append(el("p", "week-facts", facts.join(" · ")));
  if (w.new_artists.length) {
    const fresh = el("div", "week-tags");
    fresh.append(el("span", "week-label", "New to you"), ...w.new_artists.map(a => el("span", "tag", a)));
    wrap.append(fresh);
  }
  const words = (label, cs) => {
    if (!cs.length) return;
    const row = el("div", "week-tags");
    row.append(el("span", "week-label", label), ...cs.map(c => { const t = el("span", "tag", c.name); t.dataset.tip = `${c.n} ${c.n === 1 ? "song" : "songs"}`; return t; }));
    wrap.append(row);
  };
  words("Genres", w.genres);
  words("Moods", w.moods);
  if (w.carded < w.plays) wrap.append(el("p", "say small", `Genres and moods come from ${w.carded} of these songs: the rest are not on the mood map yet.`));
  return wrap;
}

async function weekNote(note, again, fresh) {
  if (weekStream) vow.stream_stop(weekStream).catch(() => {});
  weekStream = 0;
  again.hidden = true;
  note.classList.add("writing");
  note.textContent = "Writing a note on your week…";
  const s = await vow.week_note_start(fresh).catch(e => ({ stream: 0, cached: "", error: String(e.message || e) }));
  if (s.cached) { note.classList.remove("writing"); note.textContent = s.cached; again.hidden = false; return; }
  if (!s.stream) {
    note.classList.remove("writing");
    if (s.error === "few") note.textContent = "A few more songs and there will be a note on your week here.";
    else if (s.error === "connect" || s.error === "model") note.textContent = "Choose a model in Settings and a note on your week will be written here.";
    else note.textContent = "The note on your week could not be written just now.";
    return;
  }
  const id = weekStream = s.stream;
  let text = "";
  for (;;) {
    if (id !== weekStream || $("stats").hidden) { vow.stream_stop(id).catch(() => {}); return; }
    const p = await streamPoll(id).catch(e => ({ text: "", done: true, error: String(e.message || e) }));
    text += p.text;
    if (text) { note.classList.remove("writing"); note.textContent = text; }
    if (p.done) {
      weekStream = 0;
      if (p.error || !text.trim()) { note.textContent = "The note on your week could not be written just now."; again.hidden = false; return; }
      await vow.keep_week_note(text);
      again.hidden = false;
      return;
    }
    await wait(250);
  }
}

// Your taste: a short profile the model writes from what you saved, turned down, skipped and played. It is
// yours: edit it and it is kept as you leave it. Playlists and mood picks lean on it.
let tasteStream = 0;
function tasteBlock(text) {
  const wrap = el("section", "stat-block taste");
  wrap.append(el("h3", "", "Your taste"));
  const box = el("textarea", "taste-text");
  box.setAttribute("aria-label", "Your taste, in your own words");
  box.placeholder = "What you like, in a few lines. Volyme can write it from your listening.";
  box.value = text;
  box.dataset.vowNodrag = "";
  const said = el("span", "taste-said", "");
  const write = el("button", "week-again", text ? "Write it again from my listening" : "Write it from my listening");
  const fit = () => { box.style.height = "auto"; box.style.height = `${box.scrollHeight + 2}px`; };
  box.oninput = fit;
  box.onchange = async () => { await vow.set_taste(box.value); said.textContent = "Kept"; setTimeout(() => { said.textContent = ""; }, 2000); };
  write.onclick = () => writeTaste(box, write, said, fit);
  const foot = el("div", "taste-foot");
  foot.append(write, said);
  wrap.append(box, foot, el("p", "say small", "Built from the songs you saved, turned down and skipped, and when you listen. Playlists and mood picks lean on it. Edit it as you like."));
  requestAnimationFrame(fit);
  if (!text) writeTaste(box, write, said, fit);
  return wrap;
}

async function writeTaste(box, write, said, fit) {
  if (tasteStream) vow.stream_stop(tasteStream).catch(() => {});
  write.disabled = true;
  said.textContent = "Writing…";
  const s = await vow.taste_start().catch(e => ({ stream: 0, error: String(e.message || e) }));
  if (!s.stream) {
    write.disabled = false;
    said.textContent = s.error === "few" ? "A little more listening first."
      : s.error === "connect" || s.error === "model" ? "Choose a model in Settings first." : "Could not write it just now.";
    return;
  }
  const id = tasteStream = s.stream;
  let text = "";
  for (;;) {
    if (id !== tasteStream || $("stats").hidden) { vow.stream_stop(id).catch(() => {}); write.disabled = false; return; }
    const p = await streamPoll(id).catch(e => ({ text: "", done: true, error: String(e.message || e) }));
    text += p.text;
    if (text) { box.value = text; fit(); }
    if (p.done) {
      tasteStream = 0;
      write.disabled = false;
      if (p.error || !text.trim()) { said.textContent = "Could not write it just now."; return; }
      await vow.set_taste(text);
      write.textContent = "Write it again from my listening";
      said.textContent = "Kept";
      return;
    }
    await wait(250);
  }
}

$("stats-open").onclick = () => { openOverlay("stats"); renderStats(); };
$("stats-close").onclick = () => { $("stats").hidden = true; };

// ---------- playing songs on a speaker (through Spotify, with your own key) ----------

let signIn = null;
async function showSpotifyKey() {
  const a = spotifyAccount = await vow.spotify_account().catch(() => "nokey");
  const signed = a === "in" || a === "again" || a === "more";
  const keyed = a === "out" || signed;
  $("spotify-key-row").hidden = keyed; $("spotify-keyed").hidden = !keyed; $("spotify-account").hidden = !keyed;
  $("spotify-again").hidden = a !== "needid";
  $("spotify-redirect").hidden = a !== "out";
  $("spotify-sign-in").hidden = a !== "out" && a !== "again" && a !== "more";
  $("spotify-sign-in").textContent = signIn ? "Stop waiting" : a === "again" || a === "more" ? "Sign in again" : "Sign in to Spotify";
  $("spotify-sign-out").hidden = !signed;
  if (a === "again" && !signIn) $("spotify-said").textContent = "Sign in again so Volyme can use your Liked Songs.";
  else if (a === "more" && !signIn) $("spotify-said").textContent = "Sign in again so the radio can use your most played songs and Volyme can play on this Mac.";
  else if (a === "in") $("spotify-said").textContent = "Your playlists are under Favourites, and the heart beside a song adds it to Liked Songs.";
  else if (signIn) $("spotify-said").textContent = "Waiting for Spotify in your browser…";
  spotifyLikes.clear();
  render();
}

function stopSignIn(said) {
  if (signIn) vow.spotify_sign_in_stop(signIn.listener).catch(() => {});
  signIn = null;
  $("spotify-said").textContent = said;
  showSpotifyKey();
}

// Signing in happens in the browser; Volyme listens on this computer for Spotify to send it back.
$("spotify-sign-in").onclick = async () => {
  if (signIn) { stopSignIn(""); return; }
  const s = await vow.spotify_sign_in().catch(() => ({ error: "failed" }));
  if (s.error) {
    $("spotify-said").textContent = s.error === "port" ? "Another program is using port 8899. Close it and try again." : "Couldn't start signing in.";
    return;
  }
  signIn = s;
  showSpotifyKey();
  const until = Date.now() + 5 * 60000;
  while (signIn === s) {
    await wait(1000);
    if (signIn !== s) return;
    if (Date.now() > until) { stopSignIn("Spotify didn't come back. Check the Redirect URI in your app's settings, then try again."); return; }
    const r = await vow.spotify_sign_in_wait(s.listener, s.state).catch(() => "failed");
    if (!r || signIn !== s) continue;
    signIn = null;
    spotifyLists = null;
    $("spotify-said").textContent = r === "in" ? "" : r === "refused" ? "Sign-in cancelled." : "Spotify didn't accept the sign-in. Try again.";
    showSpotifyKey();
  }
};
$("spotify-sign-out").onclick = async () => { await vow.spotify_sign_out().catch(() => false); spotifyLists = null; $("spotify-said").textContent = ""; showSpotifyKey(); };
$("spotify-dash").onclick = e => { e.preventDefault(); openLink("https://developer.spotify.com/dashboard"); };
$("spotify-connect").onclick = async () => {
  const id = $("spotify-id").value.trim(), key = $("spotify-secret").value.trim();
  if (!id || !key) return;
  await vow.connect_spotify(id, key).catch(() => false);
  $("spotify-id").value = ""; $("spotify-secret").value = "";
  showSpotifyKey();
};
$("spotify-disconnect").onclick = async () => { await vow.disconnect_spotify().catch(() => false); spotifyLists = null; showSpotifyKey(); };
$("settings-open").addEventListener("click", showSpotifyKey);
vow.spotify_account().then(a => { spotifyAccount = a; render(); }).catch(() => {});

// ---------- your Spotify playlists, under Favourites; one tap plays one in the room on screen ----------

let spotifyLists = null;           // null until asked for, then {lists, error}
async function openSpotifyLists() {
  await showSpotifyKey();
  const signed = ["in", "again", "more"].includes(spotifyAccount);
  $("lib-spotify").hidden = !signed;
  if (!signed) return;
  if (!spotifyLists) {
    renderSpotifyLists();
    spotifyLists = await vow.spotify_playlists().catch(() => ({ lists: [], error: "Couldn't reach Spotify" }));
  }
  renderSpotifyLists();
  if (spotifyLists.error) spotifyLists = null;     // asked afresh next time
}

function renderSpotifyLists() {
  const box = $("spl-tiles");
  if (!spotifyLists) {
    box.replaceChildren(...Array.from({ length: 6 }, () => { const t = el("div", "tile"); t.append(el("div", "cover waiting"), el("div", "name bone")); return t; }));
    return;
  }
  if (spotifyLists.error) { box.replaceChildren(el("p", "empty", spotifyLists.error === "signin" ? "Sign in to Spotify again in Settings." : `${spotifyLists.error}.`)); return; }
  const find = $("spl-find").value.trim().toLowerCase();
  const shown = spotifyLists.lists.filter(l => !find || l.name.toLowerCase().includes(find));
  if (!shown.length) { box.replaceChildren(el("p", "empty", find ? "No playlist by that name." : "No playlists on this Spotify account yet.")); return; }
  box.replaceChildren(...shown.map(l => {
    const b = el("button", "tile");
    const c = el("div", "cover");
    const pic = l.art ? picture(l.art) : "";
    if (pic) c.style.backgroundImage = `url("${pic}")`;
    else if (l.art) { c.classList.add("waiting"); Promise.resolve(art.get(l.art)).then(d => { c.classList.remove("waiting"); c.style.backgroundImage = d ? `url("${d}")` : `url("${madeCover(l.name, "Playlist")}")`; }); }
    else c.style.backgroundImage = `url("${madeCover(l.name, "Playlist")}")`;
    b.append(c, el("div", "name", l.name), el("div", "sub", `${l.count} song${l.count === 1 ? "" : "s"}`));
    b.onclick = () => { const g = current(); if (!g) return; $("library").hidden = true; act(vow.play_spotify_list(g.host, g.id, l.id, l.name).then(why => { if (why) radioSay(why, 8000); })); };
    return b;
  }));
}
$("spl-find").oninput = renderSpotifyLists;
$("spl-find").onkeydown = e => e.stopPropagation();
$("library-open").addEventListener("click", openSpotifyLists);

// Plays songs ([{title, artist}]) in the room on screen, in place of its queue; the button says how it went.
async function playSongs(button, songs) {
  const g = current();
  if (!g || !songs.length) return;
  const label = button.textContent;
  button.disabled = true; button.textContent = `Finding ${songs.length} on Spotify…`;
  const r = await vow.play_songs(g.host, g.id, JSON.stringify(songs.map(s => ({ title: s.title, artist: s.artist })))).catch(() => ({ error: "Could not reach the speaker" }));
  button.textContent = r.error ? r.error
    : `Playing on ${names(g)}${r.missing ? ` (${r.missing} not on Spotify)` : ""}`;
  setTimeout(() => { button.textContent = label; button.disabled = false; }, 5000);
}
$("playlist-play").onclick = () => playSongs($("playlist-play"), list.songs);
$("mm-play").onclick = () => playSongs($("mm-play"), mm.picks);

// Saves songs as a new private playlist on your Spotify; the button says how it went.
async function saveSongs(button, name, songs) {
  if (!songs.length) return;
  const label = button.textContent;
  button.disabled = true; button.textContent = "Saving to Spotify…";
  const r = await vow.save_to_spotify(name, JSON.stringify(songs.map(s => ({ title: s.title, artist: s.artist })))).catch(() => ({ error: "failed" }));
  button.textContent = !r.error ? `Saved ${r.added} to Spotify${r.missing ? ` (${r.missing} not found)` : ""}`
    : r.error === "signin" ? "Sign in to Spotify in Settings first"
    : r.error === "again" ? "Sign in to Spotify again in Settings"
    : r.error === "none" ? "None of these are on Spotify"
    : "Spotify didn't take it";
  if (!r.error) spotifyLists = null;           // the new one shows under Favourites next time
  setTimeout(() => { button.textContent = label; button.disabled = false; }, 6000);
}
const today = () => new Date().toLocaleDateString(undefined, { day: "numeric", month: "short" });
$("playlist-save").onclick = () => saveSongs($("playlist-save"), list.track ? `More like ${list.track.title}` : `Volyme playlist, ${today()}`, list.songs);
$("mm-save").onclick = () => saveSongs($("mm-save"), `Mood map picks, ${today()}`, mm.picks);
