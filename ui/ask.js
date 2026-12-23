/* Ask your house: say what you want in your own words ("something mellow in the kitchen", "turn the den down and
   play what I liked last Sunday"). The model answers with a plan; Vow keeps only the steps Volyme knows (read_plan),
   and they are done here with the same calls the buttons make. Nothing else can happen. */

let askStream = 0;

function openAsk() {
  $("ask").hidden = false;
  $("ask-text").focus();
  $("ask-text").select();
}
function closeAsk() {
  $("ask").hidden = true;
  if (askStream) { vow.stream_stop(askStream).catch(() => {}); askStream = 0; }
}

// The rooms as the model reads them: each group, what it plays, and each room's volume.
function houseText() {
  return home.groups.map(g => {
    const t = g.track;
    const what = !t.title ? "nothing playing" : `${playing(g) ? "playing" : "paused on"} ${t.title}${t.artist ? ` by ${t.artist}` : ""}${t.source ? ` (${t.source})` : ""}`;
    const rooms = g.rooms.map(r => `${r.name} at volume ${r.volume}${r.muted ? ", muted" : ""}`).join("; ");
    return `${g.rooms.length > 1 ? "Group" : "Room"}: ${rooms}. ${what}.`;
  }).join("\n");
}

const findRoom = name => {
  const n = name.trim().toLowerCase();
  for (const g of home.groups) for (const r of g.rooms) if (r.name.toLowerCase() === n) return r;
  return null;
};

function askSay(text) { $("ask-said").hidden = !text; $("ask-said").textContent = text; }
function stepRow(text) {
  const li = el("li", "", text);
  $("ask-steps").append(li);
  return ok => { li.classList.add(ok ? "done" : "failed"); };
}

// One step, with the actions the page already has; true if it went through.
async function doStep(s) {
  if (s.act === "group") {
    const lead = findRoom(s.rooms[0]);
    if (!lead) return `No room called ${s.rooms[0]}`;
    const g = groupOf(lead.id);
    for (const name of s.rooms.slice(1)) {
      const r = findRoom(name);
      if (isMac(g) || isMac(r)) return "This Mac can't be grouped with Sonos rooms";
      if (r && groupOf(r.id) !== g) await vow.join(r.host, g.id);
    }
    return true;
  }
  const r = findRoom(s.room);
  if (!r) return `No room called ${s.room}`;
  const g = groupOf(r.id);
  switch (s.act) {
    case "volume":
      if (evenGroup(g)) setEven(g, s.level);
      else { r.volume = s.level; hold(`room:${r.id}`); await vow.set_volume(r.host, s.level); }
      return true;
    case "mute": case "unmute":
      r.muted = s.act === "mute"; hold(`mute:${r.id}`);
      return vow.set_mute(r.host, r.muted);
    case "play": return vow.play(g.host);
    case "pause": return vow.pause(g.host);
    case "next": return vow.next(g.host);
    case "previous": return vow.previous(g.host);
    case "ungroup": return g.rooms.length > 1 ? vow.leave(r.host) : true;
    case "favourite": {
      const want = s.name.toLowerCase();
      const f = (favorites || []).find(x => x.title.toLowerCase() === want) || (favorites || []).find(x => x.title.toLowerCase().includes(want));
      if (!f) return `No favourite called ${s.name}`;
      if (isMac(g)) return "This Mac can't play Sonos favourites";
      return vow.play_favorite(g.host, g.id, f.index);
    }
    case "radio": {
      if (!radioReady()) return "Add your Spotify key in Settings first";
      const r = await radioStart(g, s.seed);
      return r === true ? true : r;
    }
    case "songs": {
      const p = await vow.play_songs(g.host, g.id, JSON.stringify(s.songs));
      return p.error ? p.error : p.missing ? `${p.queued} playing, ${p.missing} not found` : true;
    }
  }
  return "Not something Volyme can do";
}

function stepWords(s) {
  const songs = s.songs.slice(0, 3).map(x => x.title).join(", ") + (s.songs.length > 3 ? ` and ${s.songs.length - 3} more` : "");
  return {
    volume: `${s.room} to ${s.level}`, mute: `Mute ${s.room}`, unmute: `Unmute ${s.room}`, play: `Play in ${s.room}`, pause: `Pause ${s.room}`,
    next: `Next in ${s.room}`, previous: `Back in ${s.room}`, group: `Play ${s.rooms.join(", ")} together`, ungroup: `${s.room} on its own`,
    favourite: `${s.name} in ${s.room}`, songs: `In ${s.room}: ${songs}`, radio: `Radio in ${s.room}: ${s.seed}`,
  }[s.act] || s.act;
}

async function ask(request) {
  if (askStream) { vow.stream_stop(askStream).catch(() => {}); askStream = 0; }
  $("ask-steps").replaceChildren();
  askSay("Thinking…");
  $("ask").classList.add("busy");
  const rooms = home.groups.flatMap(g => g.rooms.map(r => r.name)).join(" + ");
  const favs = (favorites || []).map(f => f.title).join("\n");
  const s = await vow.ask_start(request, houseText(), favs, rooms, stamp()).catch(e => ({ stream: 0, error: String(e.message || e) }));
  if (!s.stream) {
    $("ask").classList.remove("busy");
    askSay(s.error === "connect" || s.error === "model" ? "Choose a model in Settings first." : "Could not ask just now.");
    return;
  }
  const id = askStream = s.stream;
  let text = "";
  for (;;) {
    if (id !== askStream) return;
    const p = await streamPoll(id).catch(e => ({ text: "", done: true, error: String(e.message || e) }));
    text += p.text;
    if (p.done) { askStream = 0; if (p.error) { $("ask").classList.remove("busy"); askSay("Could not ask just now."); return; } break; }
    await wait(250);
  }
  const plan = await vow.read_plan(text);
  $("ask").classList.remove("busy");
  askSay(plan.say || (plan.steps.length ? "" : "Nothing to do."));
  for (const step of plan.steps) {
    const mark = stepRow(stepWords(step));
    let r;
    try { r = await doStep(step); } catch (e) { r = String(e.message || e); }
    mark(r === true);
    if (r !== true) $("ask-steps").lastChild.append(el("span", "why", typeof r === "string" ? ` · ${r}` : " · did not go through"));
    if (step.act === "group" || step.act === "ungroup") { await wait(1200); await refresh(); }
  }
  refresh();
}

$("ask-open").onclick = () => ($("ask").hidden ? openAsk() : closeAsk());
$("ask-form").onsubmit = e => { e.preventDefault(); const q = $("ask-text").value.trim(); if (q) ask(q); };
$("ask-text").onkeydown = e => { e.stopPropagation(); if (e.key === "Escape") closeAsk(); };
