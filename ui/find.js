/* Find: the one place for "what should I play?". Say it in your own words (ask.js), carry on from the song playing
   (radio.js, playlist.js), or go by feel (glance.js). Whatever is missing for one of them says so here, with the
   button that puts it right. */

let modelReady = true;             // a model is chosen in Settings; asked each time Find opens

const roomNames = () => everyRoom().map(r => r.name);

// Things to say, about your own rooms, so they work as they stand
function ideas() {
  const rooms = roomNames().filter(n => n !== "This Mac"), here = current()?.rooms[0].name;
  const other = rooms.find(n => n !== here) || rooms[0];
  if (!rooms.length) return ["Something mellow while I cook", "Pause everything"];
  return [`Something mellow in the ${here && rooms.includes(here) ? here : other}`, `Turn the ${other} down a little`, ...(rooms.length > 1 ? ["Play this everywhere"] : [])];
}

function renderFind() {
  const g = current();
  if ($("find").hidden || !g) return;
  const t = g.track, song = Boolean(t.title) && !isProgramme(t);
  $("ask-form").hidden = !modelReady;
  $("find-ideas").hidden = !modelReady || !$("ask-said").hidden;       // an answer takes their place
  $("find-need").hidden = modelReady;
  const said = ideas(), sig = said.join("\n");
  if ($("find-ideas").dataset.sig !== sig) {
    $("find-ideas").dataset.sig = sig;
    $("find-ideas").replaceChildren(...said.map(text => {
      const b = el("button", "idea", text);
      b.onclick = () => { $("ask-text").value = text; ask(text); };
      return b;
    }));
  }
  const tuned = radio.on && radio.group === g.id;
  $("find-song").textContent = tuned ? `Radio is on, from ${radio.seed}` : song ? [t.title, t.artist].filter(Boolean).join(" · ") : "Play a song first, and it can start from there.";
  $("radio-open").hidden = !song && !tuned || !radioReady();
  $("radio-open").textContent = tuned ? "Stop radio" : "Start radio";
  $("radio-need").hidden = !song || radioReady();
  $("playlist-open").hidden = !song;
  renderGlances();
  renderReady();
}

onArrive("find", { open: async () => {
  $("find").scrollTop = 0;
  renderFind();
  loadGlances();
  const s = await vow.ai_settings().catch(() => null);
  modelReady = !s || Boolean(s.connected && s.model);
  renderFind();
  if (modelReady) getReady();
  if (modelReady && matchMedia("(hover: hover)").matches) $("ask-text").focus();
}, close: leaveAsk });

$("find-need-go").onclick = () => goSettings("set-model");
$("radio-need").onclick = () => goSettings("set-spotify");
$("like-this").onclick = () => go("find");
