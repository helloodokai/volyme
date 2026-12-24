/* Songs the model names are checked against MusicBrainz, one a second as it asks. A song it clearly does not
   know is shown faded and marked; one it could not check (busy, offline) is shown as it is. */

const known = new Map();       // "title\nartist" -> 1 found, 0 missing, -1 could not check, undefined waiting
const knownQueue = [];
let knownBusy = false;

const knownKey = s => `${s.title}\n${s.artist}`.toLowerCase();

function checkSongs(songs, onAnswer) {
  for (const s of songs) {
    const k = knownKey(s);
    if (known.has(k) || knownQueue.some(q => q.k === k)) continue;
    knownQueue.push({ k, s, onAnswer, tries: 0 });
  }
  drainKnown();
}

async function drainKnown() {
  if (knownBusy) return;
  knownBusy = true;
  while (knownQueue.length) {
    const q = knownQueue.shift();
    const v = await vow.song_known(q.s.title, q.s.artist).catch(() => -1);
    if (v === -1 && q.tries < 1) { q.tries += 1; knownQueue.push(q); }   // busy: once more, later
    else { known.set(q.k, v); q.onAnswer(); }
    await wait(v === -1 ? 3000 : 1100);
  }
  knownBusy = false;
}

// the row's look for a song: faded and marked if MusicBrainz does not know it
function markKnown(row, s) {
  if (known.get(knownKey(s)) === 0) markLost(row, "Not found on MusicBrainz");
}
function markLost(row, why) {
  row.classList.add("unknown");
  row.querySelector(".what").append(el("small", "flag", why));
}
