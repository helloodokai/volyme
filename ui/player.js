/* The small player: what is playing and its controls along the bottom of every screen but Now playing (and the
   story, which is about the song already), so there is always a way to pause, skip, turn it down or pick the room.
   It moves the same things the big one does: app.js's toggle, skips, groupVolume and showGroup. */

function renderPlayer() {
  const g = current();
  if (!g) return;
  const t = g.track, s = starting.get(g.id);
  const data = smallCover(g);
  if ($("bar-art").dataset.src !== data) {
    $("bar-art").dataset.src = data;
    $("bar-art").style.backgroundImage = data ? `url("${data}")` : "";
  }
  $("bar-title").textContent = s?.name || t.title || "Nothing playing";
  $("bar-artist").textContent = s?.name ? "Starting…" : t.artist || t.source;
  $("bar").classList.toggle("starting", Boolean(s));
  const on = playing(g);
  $("bar-toggle").querySelector("use").setAttribute("href", on ? "#i-pause" : "#i-play");
  $("bar-toggle").setAttribute("aria-label", on ? "Pause" : "Play");
  for (const id of ["bar-prev", "bar-next"]) $(id).disabled = live(g);
  if (!held("gvol")) { $("bar-vol").value = g.volume; fill($("bar-vol")); }
  // the rooms to choose from: drawn again only when they change, so an open list is never pulled away
  const groups = [...home.groups].sort(byName);
  const sig = groups.map(x => `${x.id}|${names(x)}`).join("\n");
  if ($("bar-room").dataset.sig !== sig) {
    $("bar-room").dataset.sig = sig;
    $("bar-room").replaceChildren(...groups.map(x => new Option(x.rooms.map(r => r.name).join(" + "), x.id)));
  }
  if ($("bar-room").value !== g.id) $("bar-room").value = g.id;
}

$("bar-song").onclick = () => go("");
$("bar-toggle").onclick = toggle;
$("bar-prev").onclick = () => skips.prev();
$("bar-next").onclick = () => skips.next();
$("bar-room").onchange = () => { const g = home.groups.find(x => x.id === $("bar-room").value); if (g) showGroup(g); };
$("bar-vol").oninput = () => groupVolume(Number($("bar-vol").value));
