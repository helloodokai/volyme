/* The three places. Now playing is the page itself; Your music holds what is yours, in five tabs; Find is where to
   look when you don't know what to play. Settings sits beside them. The rest (a song's story, the queue, a playlist,
   the mood map, the rooms on a phone) open over the place you are in, with one way back to where you came from.
   trail is that way: the place's screen first, then what was opened over it; empty on Now playing. */

const TABS = [["library", "Playlists"], ["saved", "Saved"], ["heard", "Heard"], ["stats", "Listening"], ["moments", "Notes"]];
const OVER = { rooms: "Rooms", upnext: "Up next", notes: "The story", playlist: "More like this", moodmap: "Mood map", shape: "Shape an evening" };
const overlays = [...TABS.map(([id]) => id), "find", "settings", ...Object.keys(OVER)];
const screens = {};                // id -> { open, close }: what a screen does on arriving, and on being left
let trail = [];
let musicTab = "library";          // the tab Your music opens on: the last one used

const placeOf = id => !id ? "now" : TABS.some(([t]) => t === id) ? "music" : id === "find" || id === "settings" ? id : "";
const onScreen = () => trail[trail.length - 1] || "";
const nameOf = id => TABS.find(([t]) => t === id)?.[1] || OVER[id] || { find: "Find", settings: "Settings" }[id] || "Now playing";

function onArrive(id, does) { screens[id] = does; }
const leave = ids => { for (const id of ids) screens[id]?.close?.(); };

// To a place's own screen ("" is Now playing), leaving everything that was open.
function go(id) {
  if (trail.length < 2 && onScreen() === id) return;
  const left = trail.reverse();
  trail = id ? [id] : [];
  if (placeOf(id) === "music") musicTab = id;
  showPlace();
  leave(left);
  screens[id]?.open?.();
}

// Opens a screen over the one showing; one already open further back is gone back to.
function over(id) {
  const at = trail.indexOf(id);
  const left = at < 0 ? [] : trail.slice(at + 1).reverse();
  trail = at < 0 ? [...trail, id] : trail.slice(0, at + 1);
  showPlace();
  leave(left);
}

function goBack() {
  if (!trail.length) return;
  const left = trail.pop();
  showPlace();
  leave([left]);
}

function showPlace() {
  const top = onScreen();
  for (const id of overlays) $(id).hidden = id !== top;
  document.body.dataset.screen = top || "now";
  const place = trail.length ? placeOf(trail[0]) || "now" : "now";
  for (const p of ["now", "music", "find", "settings"]) {
    const b = $(`${p}-open`), on = p === place;
    b.classList.toggle("on", on);
    if (on) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  }
  const over = Boolean(OVER[top]);
  $("back").hidden = !over;
  if (over) $("back-to").textContent = nameOf(trail[trail.length - 2]);
  render();
}

// Settings, at the part that needs something: "set-model" or "set-spotify"
function goSettings(part) {
  go("settings");
  if (part) $(part).scrollIntoView({ block: "center" });
}

// The same tabs at the head of each screen of Your music
for (const [id] of TABS) {
  const bar = el("nav", "tabs");
  bar.setAttribute("aria-label", "Your music");
  for (const [to, name] of TABS) {
    const b = el("button", to === id ? "on" : "", name);
    if (to === id) b.setAttribute("aria-current", "page");
    b.onclick = () => go(to);
    bar.append(b);
  }
  $(id).prepend(bar);
}

$("now-open").onclick = () => go("");
$("music-open").onclick = () => go(musicTab);
$("find-open").onclick = () => go("find");
$("settings-open").onclick = () => go("settings");
$("back").onclick = goBack;

document.addEventListener("keydown", e => {
  if (!home || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.target.closest?.("input:not([type=range]), textarea, select")) return;
  const to = { 1: "", 2: musicTab, 3: "find" }[e.key];
  if (to !== undefined) go(to);
});
