// Up Next: the queue of the room on screen. Click a track to play it, drag one to move it, remove one with its
// cross. Radio and TV play outside the queue, so then nothing in it is marked as playing.

const upNext = { items: [], current: -1, host: "", busy: false, said: "", dragging: -1 };

async function openUpNext() {
  over("upnext");
  await loadUpNext();
}

async function loadUpNext() {
  const g = current();
  if (!g) return;
  upNext.host = g.host;
  const q = await vow.up_next(g.host).catch(() => ({ items: [], current: -1, ok: false }));
  if (current()?.host !== g.host) return;                      // the room on screen changed meanwhile
  Object.assign(upNext, { items: q.items, current: q.current, said: q.ok ? "" : "The speaker did not answer. Try again in a moment." });
  renderUpNext();
}

// Each change is sent, then the queue is read again so the page shows what the speaker now holds.
async function changeQueue(job) {
  if (upNext.busy) return;
  upNext.busy = true;
  try { if (!(await job.catch(() => false))) upNext.said = "The speaker would not make that change."; }
  finally { upNext.busy = false; }
  await loadUpNext();
}

function renderUpNext() {
  if ($("upnext").hidden) return;
  const g = current();
  $("upnext-room").textContent = g ? g.rooms.map(r => r.name).join(" + ") : "";
  const n = upNext.items.length;
  $("upnext-count").textContent = n === 1 ? "1 track" : `${n} tracks`;
  $("upnext-clear").disabled = !n;
  $("upnext-said").hidden = !upNext.said;
  $("upnext-said").textContent = upNext.said;
  if (!n) { $("upnext-list").replaceChildren(el("p", "empty", "Nothing queued. Pick a playlist in Your music, or something in Find.")); return; }
  const rows = upNext.items.map((x, i) => {
    const row = el("div", "song queue-row");
    if (i === upNext.current) row.classList.add("now-row");
    if (upNext.current >= 0 && i < upNext.current) row.classList.add("played");
    row.draggable = true;
    if (i === upNext.current && playing(g)) {
      const bars = el("time", "bars-now");
      bars.title = "Playing now";
      bars.append(el("i"), el("i"), el("i"));
      row.append(bars);
    } else row.append(el("time", "", String(i + 1)));
    const what = el("div", "what");
    what.append(el("b", "", x.title || "Unknown"), el("span", "", [x.artist, x.album].filter(Boolean).join(" · ")));
    const drop = el("button", "drop");
    drop.setAttribute("aria-label", `Remove ${x.title} from Up Next`);
    drop.append(svgIcon("#i-x"));
    drop.onclick = e => { e.stopPropagation(); changeQueue(vow.remove_from_queue(upNext.host, i)); };
    withThumb(what, x);
    row.append(what, drop);
    row.onclick = () => changeQueue(vow.play_from_queue(g.host, g.id, i));
    row.ondragstart = e => { upNext.dragging = i; row.classList.add("dragging"); e.dataTransfer.effectAllowed = "move"; };
    row.ondragend = () => { upNext.dragging = -1; row.classList.remove("dragging"); clearDropMarks(); };
    row.ondragover = e => {
      if (upNext.dragging < 0) return;
      e.preventDefault();
      clearDropMarks();
      row.classList.add(below(e, row) ? "drop-after" : "drop-before");
    };
    row.ondrop = e => {
      e.preventDefault();
      const from = upNext.dragging, before = below(e, row) ? i + 1 : i;
      clearDropMarks();
      if (from >= 0 && before !== from && before !== from + 1) changeQueue(vow.move_in_queue(upNext.host, from, before));
    };
    return row;
  });
  $("upnext-list").replaceChildren(...rows);
}

const below = (e, row) => { const r = row.getBoundingClientRect(); return e.clientY > r.top + r.height / 2; };
const clearDropMarks = () => document.querySelectorAll(".drop-before, .drop-after").forEach(r => r.classList.remove("drop-before", "drop-after"));

$("queue-open").onclick = openUpNext;
// Clear asks once more in its own words (the window has no dialog boxes), and forgets the ask after a few seconds
$("upnext-clear").onclick = () => {
  const b = $("upnext-clear");
  if (b.dataset.sure) { delete b.dataset.sure; b.textContent = "Clear"; changeQueue(vow.clear_queue(upNext.host)); return; }
  b.dataset.sure = "1"; b.textContent = "Clear all?";
  setTimeout(() => { delete b.dataset.sure; b.textContent = "Clear"; }, 4000);
};
// keep it current while open: a new track playing moves the marker
let upNextSong = "";
setInterval(() => {
  if ($("upnext").hidden || upNext.busy) return;
  const g = current(), song = g ? `${g.host}\n${g.track.title}\n${g.track.artist}` : "";
  if (song !== upNextSong) { upNextSong = song; loadUpNext(); }
}, 2000);
