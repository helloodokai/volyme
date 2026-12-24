/* Your notes on moments: write something while a song plays and it is kept with the song, the time of day and how
   far in you were. Marks on the song's line show where they are, and when the song reaches one again the note
   comes back for a moment. Uses app.js's current, live, clock, hms, stamp, day, coverOf, act and places.js. */

let moments = [];                 // every note, oldest first, as Vow keeps them
const jot = { pos: 0, song: "", at: "", track: null, rooms: "" };   // the moment the open note was begun
let heardAt = { song: "", pos: -1 };   // where the song was at the last tick, so a note comes back as it is passed
const NO_POS = -1;

const songKey = t => `${t.title}\n${t.artist}`;
const notesOn = t => moments.filter(m => m.title === t.title && m.artist === t.artist);

// "21:40" today, else "14 Dec, 21:40"
function when(at) {
  if (at.slice(0, 10) === stamp().slice(0, 10)) return at.slice(11);
  const d = new Date(at.slice(0, 10) + "T12:00:00");
  return isNaN(d) ? at : `${d.toLocaleDateString(undefined, { day: "numeric", month: "short" })}, ${at.slice(11)}`;
}
const where = m => (m.pos === NO_POS ? when(m.at) : `${hms(m.pos)} · ${when(m.at)}`);

// ---------- on the now playing screen ----------

// The pencil, the marks on the line and the open note follow the song (app.js's renderNow calls this)
function showMoments(g) {
  const t = g.track;
  $("jot").hidden = !t.title;
  const mine = t.title ? notesOn(t) : [];
  $("jot").classList.toggle("on", mine.length > 0);
  $("jot").dataset.tip = mine.length ? `Notes (${mine.length})  J` : "Write a note  J";
  const marks = live(g) || !t.duration ? [] : mine.filter(m => m.pos >= 0 && m.pos <= t.duration);
  const drawn = marks.map(m => `${m.id}:${m.pos}`).join(",");
  if ($("marks").dataset.drawn !== drawn) {
    $("marks").dataset.drawn = drawn;
    $("marks").replaceChildren(...marks.map(m => {
      const b = el("b");
      b.style.left = `${(m.pos / t.duration) * 100}%`;
      b.dataset.tip = `${hms(m.pos)}: ${m.text.length > 80 ? m.text.slice(0, 78) + "…" : m.text}`;
      return b;
    }));
  }
  if (!$("jot-box").hidden && jot.song !== songKey(t)) closeJot();
}

function openJot() {
  const g = current();
  if (!g || !g.track.title) return;
  const t = g.track;
  Object.assign(jot, { song: songKey(t), at: stamp(), track: { ...t }, rooms: names(g),
    pos: live(g) ? NO_POS : Math.round(Math.min(t.duration, clock.pos + (playing(g) ? (Date.now() - clock.at) / 1000 : 0))) });
  $("jot-when").textContent = jot.pos === NO_POS ? `Now, on ${t.source || "the radio"}` : `At ${hms(jot.pos)}, now`;
  $("jot-text").value = "";
  $("jot-box").hidden = false;
  renderJotList();
  $("jot-text").focus();
}

function closeJot() { $("jot-box").hidden = true; }

async function saveJot() {
  const text = $("jot-text").value.trim();
  if (!text || !jot.track) return;
  const t = jot.track, id = String(Date.now());
  moments = [...moments, { id, at: jot.at, pos: jot.pos, title: t.title, artist: t.artist, album: t.album, source: t.source, rooms: jot.rooms, text }];
  $("jot-text").value = "";
  chosen($("jot"));
  renderJotList();
  render();
  moments = await vow.add_moment(id, jot.at, jot.pos, t.title, t.artist, t.album === t.source ? "" : t.album, t.source, jot.rooms, text).catch(() => moments);
  render();
  renderJotList();
}

function forget(m) {
  moments = moments.filter(x => x.id !== m.id);
  const shown = () => { render(); renderJotList(); renderMoments(); if (!$("notes").hidden) showYours(notes.track); };
  shown();
  vow.forget_moment(m.id).then(l => { moments = l; shown(); }).catch(() => {});
}

// a note's time in the song takes you there, when it is this song and not the radio
function goTo(m) {
  const g = current();
  if (!g || live(g) || m.pos < 0 || g.track.title !== m.title || g.track.artist !== m.artist) return;
  clock = { at: Date.now(), pos: m.pos };
  tick();
  act(vow.seek(g.host, m.pos));
}

function noteRow(m, withSong) {
  const row = el("li", "moment");
  const head = el("div", "moment-head");
  const at = el("button", "moment-at", where(m));
  at.disabled = m.pos < 0;
  at.onclick = () => goTo(m);
  if (m.pos >= 0) at.dataset.tip = "Play from here";
  const drop = el("button", "moment-drop");
  drop.setAttribute("aria-label", "Delete this note");
  drop.dataset.tip = "Delete";
  drop.append(svgIcon("#i-x"));
  drop.onclick = () => forget(m);
  head.append(at, drop);
  row.append(head, el("p", "moment-text", m.text));
  if (withSong) row.prepend(el("div", "moment-song", [m.title, m.artist].filter(Boolean).join(" · ")));
  return row;
}

function renderJotList() {
  if ($("jot-box").hidden || !jot.track) return;
  const mine = notesOn(jot.track).slice().reverse();
  $("jot-list").replaceChildren(...mine.map(m => noteRow(m, false)));
  $("jot-list").hidden = !mine.length;
}

// a note comes back as the song passes its moment again, or as a radio song you wrote about comes round
let sayTimer = 0;
function sayMoment(m) {
  $("moment-say-when").textContent = m.pos === NO_POS ? `You wrote, ${when(m.at)}` : `You wrote at ${hms(m.pos)}, ${when(m.at)}`;
  $("moment-say-text").textContent = m.text;
  $("moment-say").hidden = false;
  $("moment-say").classList.remove("going");
  clearTimeout(sayTimer);
  sayTimer = setTimeout(() => {
    $("moment-say").classList.add("going");
    sayTimer = setTimeout(() => { $("moment-say").hidden = true; }, 600);
  }, 9000);
}

// app.js's tick calls this with where the song is now
function momentTick(g, pos) {
  const t = g.track, song = songKey(t);
  if (!t.title || !playing(g)) { heardAt = { song, pos }; return; }
  const was = heardAt;
  heardAt = { song, pos };
  const fresh = m => Date.now() - Number(m.id) > 60000;          // not the one just written
  if (song !== was.song) {
    const m = live(g) && notesOn(t).filter(fresh).pop();
    if (m) sayMoment(m);
    return;
  }
  if (live(g) || pos < was.pos || pos - was.pos > 3) return;   // a seek, not listening through
  const m = notesOn(t).find(x => x.pos >= 0 && was.pos < x.pos && x.pos <= pos && fresh(x));
  if (m) sayMoment(m);
}

// ---------- your notes inside The story ----------

// The story of a song shows what you wrote about it too, newest first, as if pencilled in its margin
function showYours(t) {
  const box = $("notes-yours"), mine = t ? notesOn(t).slice().reverse() : [];
  const drawn = mine.map(m => m.id).join(",");
  box.hidden = !mine.length;
  if (box.dataset.drawn === drawn) return;           // the story re-renders as it is written; leave the notes still
  box.dataset.drawn = drawn;
  const head = el("div", "yours-head");
  head.append(el("span", "", mine.length === 1 ? "Your note" : `Your notes · ${mine.length}`));
  const all = el("button", "yours-all", "All notes");
  all.onclick = openMoments;
  head.append(all);
  const list = el("ul", "yours-list");
  mine.forEach((m, i) => {
    const row = noteRow(m, false);
    row.style.setProperty("--i", i);
    list.append(row);
  });
  box.replaceChildren(head, list);
}

// ---------- every note ----------

function renderMoments() {
  if ($("moments").hidden) return;
  $("moments-count").textContent = moments.length === 1 ? "1 note" : `${moments.length} notes`;
  if (!moments.length) {
    $("moment-days").replaceChildren(el("p", "empty", "No notes yet. Press the pencil while a song plays to write one; it keeps the moment in the song."));
    return;
  }
  const out = [];
  let last = "";
  for (const m of moments.slice().reverse()) {
    const d = day(m.at);
    if (d !== last) { out.push(el("h3", "day", d)); last = d; }
    const row = el("div", "moment-entry");
    const list = el("ul", "moment-one");
    list.append(noteRow(m, true));
    row.append(coverOf(m), list);
    out.push(row);
  }
  $("moment-days").replaceChildren(...out);
}

function openMoments() {
  closeJot();
  go("moments");
}

$("jot").onclick = () => ($("jot-box").hidden ? openJot() : closeJot());
$("jot-save").onclick = saveJot;
$("jot-cancel").onclick = closeJot;
$("jot-all").onclick = openMoments;
$("moment-say").onclick = () => { $("moment-say").hidden = true; openJot(); };
$("jot-text").onkeydown = e => {
  e.stopPropagation();                                   // typing is not a shortcut
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); saveJot(); }
  if (e.key === "Escape") closeJot();
};
document.addEventListener("keydown", e => {
  if (e.metaKey || e.ctrlKey || e.altKey || (e.key !== "j" && e.key !== "J")) return;
  const a = document.activeElement;
  if (a && ["INPUT", "SELECT", "TEXTAREA"].includes(a.tagName)) return;
  if (!onScreen() && !$("jot").hidden) { e.preventDefault(); openJot(); }
});
// a click elsewhere puts an empty box away; one with words in it waits for Keep or Close
document.addEventListener("pointerdown", e => {
  if ($("jot-box").hidden || $("jot-text").value.trim() || $("jot-box").contains(e.target) || $("jot").contains(e.target)) return;
  closeJot();
});
vow.moments().then(l => { moments = l; render(); }).catch(() => {});
