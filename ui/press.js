/* What a press does. It shows at once and is sent after; if the speaker doesn't take it, the page goes back to how
   it was and one line at the bottom says who didn't answer, with a button to try again. Something that takes the
   speaker a while to start (a playlist, a skip) is marked as starting until its song is on. */

let saidTimer = 0;
// One line at the bottom of any screen; does is what its button (named act) does
function say(text, { act = "", does = null } = {}) {
  $("said-text").textContent = text;
  $("said-act").hidden = !does;
  $("said-act").textContent = act;
  $("said-act").onclick = () => { unsay(); does(); };
  $("said").hidden = false;
  clearTimeout(saidTimer);
  saidTimer = setTimeout(unsay, does ? 9000 : 4500);
}
function unsay() { clearTimeout(saidTimer); $("said").hidden = true; }

// Says why something didn't happen, with the way to put it right: Settings when that is where the fix is, else another go
function complain(why, again) {
  const part = /Settings/.test(why) && (/model/i.test(why) ? "set-model" : "set-spotify");
  say(why, part ? { act: "Open Settings", does: () => goSettings(part) } : again ? { act: "Try again", does: again } : {});
}

const whoIs = g => g.rooms.map(r => r.name).join(" + ");
const noAnswer = who => `${who} didn't answer.`;

// Sends one change (send gives false, or fails, when the speaker didn't take it). undo puts the page back; again is the press itself.
async function tell(who, send, undo, again) {
  const ok = await Promise.resolve(send()).catch(() => false) !== false;
  if (!ok) { undo(); render(); say(noAnswer(who), { act: "Try again", does: again }); }
  refresh();
  return ok;
}

// ---------- on its way ----------

const starting = new Map();        // group id -> { name, was, until }: name is what was picked ("" for a skip), was the song before it

// Starts something in group g. send gives "" once the speaker has it, or why not.
async function start(g, name, send) {
  const mark = { name, was: songOf(g.track), until: Infinity };
  starting.set(g.id, mark);
  render();
  const why = await Promise.resolve(send()).catch(() => noAnswer(whoIs(g)));
  if (starting.get(g.id) !== mark) return why;                     // something else was picked meanwhile
  if (why) {
    starting.delete(g.id);
    render();
    complain(why, () => { const now = home.groups.find(x => x.id === g.id); if (now) start(now, name, send); });
  } else mark.until = Date.now() + 6000;
  refresh();
  return why;
}
// The order is ours: the room's own shuffle would play (and show) something else next
const inOrder = async g => { if (g.shuffle && !isMac(g)) await vow.set_play_mode(g.host, false, g.repeat).catch(() => false); };
const songJson = songs => JSON.stringify(songs.map(s => ({ title: s.title, artist: s.artist })));
const TWICE = "Already in the list";
// The songs asked for, as the answer (Played or MadeList) says they went: each named as the song that really plays,
// and lost, with why, if it was left out.
const asSent = (songs, r) => songs.map((s, i) => {
  const { id, title, artist } = r.songs[i], twice = r.songs.some(x => x.id && x.title === title && x.artist === artist);
  return { ...s, title, artist, lost: id ? "" : twice ? TWICE : "Not on Spotify, so left out" };
});
const thatPlay = songs => songs.filter(s => !s.lost);

// Plays songs ([{title, artist}]) in group g, in place of its queue. Gives why it didn't ("" if it did) and the songs as sent.
async function playList(g, name, songs) {
  await inOrder(g);
  let sent = [];
  const why = await start(g, name, async () => {
    const r = await vow.play_songs(g.host, g.id, songJson(songs));
    if (r.error) return r.error;
    sent = asSent(songs, r);
    const none = sent.filter(s => s.lost && s.lost !== TWICE).length;
    if (none) say(`Spotify doesn't have ${none} of these ${songs.length}, so ${none === 1 ? "it's" : "they're"} left out.`);
    return "";
  });
  return { why, sent };
}
const orNoAnswer = (g, sent) => sent.then(ok => ok ? "" : noAnswer(whoIs(g)));

// Once it plays, the menu bar offers it again (recents.vow)
const noteStarted = (kind, id, name, art, started) => started.then(why => { if (!why) vow.note_started(kind, id, name, art || "").catch(() => {}); });

// The song has changed, or it is the same one again: no longer starting (app.js calls this with each new house)
function started(h) {
  for (const [id, s] of starting) {
    const g = h.groups.find(x => x.id === id);
    if (!g || (g.track.title && songOf(g.track) !== s.was) || Date.now() > s.until) starting.delete(id);
  }
}
