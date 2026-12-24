/* Ready: three sets of songs your model has lined up before you ask, for the room on screen at this time of day
   (ready.vow says how). They wait in Find, on Now playing when nothing is on, and in the menu bar; one press plays
   one. The model is asked once for each room and part of the day, quietly, a little after Volyme opens or when Find
   does; only a model of your own is asked unasked. */

const DAY_PARTS = [[5, "night"], [12, "morning"], [17, "afternoon"], [22, "evening"], [24, "night"]];
let ready = { key: "", room: "", sets: [], by: "", why: "" };   // why: what stopped them, as ready_start says it
let readyStream = 0, readyBusy = "";
const readyTried = new Set();      // room and time asked for already, so one that failed isn't asked over and over

const partNow = () => DAY_PARTS.find(([until]) => new Date().getHours() < until)[1];
const readyWhen = () => `${new Date().toLocaleDateString("en-GB", { weekday: "long" })} ${partNow()}`;
const readyRoom = () => current()?.rooms[0].name || "";
const readyKey = room => `${room}|${stamp().slice(0, 10)}|${partNow()}`;
const readySets = () => ready.key === readyKey(readyRoom()) ? ready.sets : [];

function setReady(room, key, r, why = "") {
  ready = { key, room, sets: r?.sets || [], by: r?.by || "", why };
  if (ready.sets.length) localStorage.setItem("volyme.ready", JSON.stringify({ key, room, sets: ready.sets }));
  renderReady();
  if (home) render();
}

// Has the sets for the room on screen: the kept ones, else asks the model. fresh asks for others.
async function getReady({ fresh = false } = {}) {
  const room = readyRoom(), at = stamp(), key = readyKey(room);
  if (!room || !radioReady() || readyBusy === key) return;
  if (!fresh) {
    if (ready.key === key && ready.sets.length) return;
    const kept = await vow.ready_sets_for(room, at).catch(() => null);
    if (readyKey(readyRoom()) !== key) return;
    if (kept?.sets.length) { setReady(room, key, kept); return; }
    if (readyTried.has(key)) return;
  }
  // what you asked for goes first
  if (readyBusy || askStream || radioBusy) return;
  readyTried.add(key);
  readyBusy = key;
  renderReady();
  const s = await vow.ready_start(room, at, fresh).catch(() => ({ stream: 0, error: "failed" }));
  if (!s.stream) { readyBusy = ""; setReady(room, key, fresh ? ready : null, s.error); return; }
  readyStream = s.stream;
  let text = "", failed = "";
  for (;;) {
    const p = await streamPoll(s.stream).catch(() => ({ text: "", done: true, error: "failed" }));
    text += p.text;
    if (p.done) { failed = p.error; break; }
    await wait(300);
  }
  const got = failed ? null : await vow.keep_ready(room, at, s.by, text).catch(() => null);
  readyStream = 0; readyBusy = "";
  if (got?.sets.length || !fresh) setReady(room, key, got, got?.sets.length ? "" : "failed");
  else { renderReady(); say("No new sets this time.", { act: "Try again", does: () => getReady({ fresh: true }) }); }
}

function playReady(set, g = current()) {
  if (!g) return;
  playList(g, set.name, set.songs);
  go("");
}

// "Kokoroko, Sade, Burial and 5 more"
function whoPlays(songs) {
  const names = [...new Set(songs.map(s => s.artist.split(/,| & | feat\.? /)[0].trim()))];
  return names.length <= 4 ? names.join(", ") : `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`;
}

function readyCard(set) {
  const b = el("button", "set");
  b.setAttribute("aria-label", `Play ${set.name}: ${set.why}`);
  const pics = el("div", "set-art");
  for (const s of set.songs.slice(0, 4)) pics.append(thumb(s, "set-pic"));
  const disc = el("span", "set-play");
  disc.innerHTML = '<svg aria-hidden="true"><use href="#i-play"/></svg>';
  pics.append(disc);
  const fresh = set.songs.filter(s => !s.known).length;
  const words = el("div", "set-words");
  words.append(el("b", "", set.name), el("span", "set-why", set.why), el("span", "set-who", whoPlays(set.songs)));
  if (fresh > set.songs.length / 2) pics.append(el("em", "set-new", "New to you"));
  b.append(pics, words);
  b.onclick = () => playReady(set);
  return b;
}

function renderReady() {
  if ($("find").hidden) return;
  const sets = readySets(), busy = readyBusy === readyKey(readyRoom());
  $("ready").hidden = !radioReady() || !modelReady || (!sets.length && !busy && ready.why !== "asked" && ready.why !== "failed");
  $("ready-title").textContent = `For ${readyWhen()} in ${readyRoom() === "This Mac" ? "This Mac" : `the ${readyRoom()}`}`.replace("in This Mac", "on This Mac");
  $("ready-again").hidden = busy;
  $("ready-again").textContent = sets.length ? "Line up others" : "Line some up";
  $("ready").classList.toggle("busy", busy);
  const sig = JSON.stringify([sets, busy]);
  if ($("ready-sets").dataset.sig === sig) return;
  $("ready-sets").dataset.sig = sig;
  if (busy && !sets.length) {
    $("ready-sets").replaceChildren(...[0, 1, 2].map(() => {
      const d = el("div", "set waiting"), w = el("div", "set-words");
      w.append(el("b"), el("span", "set-why"));
      d.append(el("div", "set-art"), w);
      return d;
    }));
    return;
  }
  $("ready-sets").replaceChildren(...sets.map((s, i) => { const c = readyCard(s); c.style.animationDelay = `${i * 60}ms`; return c; }));
}

$("ready-again").onclick = () => getReady({ fresh: true });
// a little after opening, once the rooms are in and nothing else wants the model; then as the day moves on
setTimeout(() => getReady(), 9000);
setInterval(() => { if (home && !document.hidden && ready.key !== readyKey(readyRoom()) && !readyTried.has(readyKey(readyRoom()))) getReady(); }, 120000);
