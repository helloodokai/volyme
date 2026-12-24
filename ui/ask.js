/* Asking, in Find: say what you want in your own words ("something mellow in the kitchen", "turn the den down and
   play what I liked last Sunday"). The model answers with a plan; Vow keeps only the steps Volyme knows (read_plan),
   and they are done here with the same calls the buttons make. Nothing else can happen. */

let askStream = 0;
let asked = null;                   // the last thing asked and what came of it, so "a bit louder" or "older than that" makes sense

// Leaving Find lets go of what was being asked; coming back starts with a clean box
function leaveAsk() { stopAsking(); askSay(""); $("ask-steps").replaceChildren(); }
function stopAsking() {
  if (askStream) { vow.stream_stop(askStream).catch(() => {}); askStream = 0; }
  asking(false);
}
// While the model thinks, the button that asked pulses
function asking(on) { $("find").classList.toggle("asking", on); }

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

function askSay(text) { $("ask-said").hidden = !text; $("ask-said").textContent = text; $("find-ideas").hidden = Boolean(text); }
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
      if (!r) return `No room called ${name}`;
      if (groupOf(r.id) !== g && !await vow.join(r.host, g.id)) return noAnswer(name);
    }
    return true;
  }
  const r = findRoom(s.room);
  if (!r) return `No room called ${s.room}`;
  const g = groupOf(r.id);
  switch (s.act) {
    case "volume":
      if (evenGroup(g)) setEven(g, s.level);
      else if (!await setRoom(r, s.level)) return noAnswer(r.name);
      return true;
    case "mute": case "unmute":
      r.muted = s.act === "mute"; hold(`mute:${r.id}`);
      if (await vow.set_mute(r.host, r.muted)) return true;
      holds.delete(`mute:${r.id}`);
      return noAnswer(r.name);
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
      const by = s.name ? await vow.artist_songs(s.name) : { picks: [], error: "" };
      if (by.error) return by.error;                             // not a station of other people's songs
      const r = await radioStart(g, s.seed, { by: s.name, open: mixed(by.picks) });
      return r === true ? true : r;
    }
    case "artist": case "songs": {
      if (s.act === "artist") {
        if (!radioReady()) return "Add your Spotify key in Settings first";
        const by = await vow.artist_songs(s.name);
        if (by.error) return by.error;
        s.songs = by.picks;
      }
      await inOrder(g);
      const p = await vow.play_songs(g.host, g.id, songJson(s.songs));
      if (!p.error) s.songs = thatPlay(asSent(s.songs, p));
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
    favourite: `${s.name} in ${s.room}`, artist: `${s.name} in ${s.room}${s.songs.length ? `: ${songs}` : ""}`, songs: `In ${s.room}: ${songs}`, radio: `Keep playing in ${s.room}: ${s.seed}`,
  }[s.act] || s.act;
}

async function ask(request) {
  stopAsking();
  $("ask-steps").replaceChildren();
  askSay("Thinking…");
  asking(true);
  const rooms = home.groups.flatMap(g => g.rooms.map(r => r.name)).join(" + ");
  const favs = (favorites || []).map(f => f.title).join("\n");
  const s = await vow.ask_start(asked && Date.now() - asked.at < 600000 ? `${request}\n(Just before, I asked: ${asked.request}. You answered: ${asked.said})` : request, houseText(), favs, rooms, stamp()).catch(e => ({ stream: 0, error: String(e.message || e) }));
  if (!s.stream) {
    asking(false);
    askSay(noModel(s.error) || "Could not ask just now.");
    return;
  }
  const id = askStream = s.stream;
  let text = "";
  for (;;) {
    if (id !== askStream) return;
    const p = await streamPoll(id).catch(e => ({ text: "", done: true, error: String(e.message || e) }));
    text += p.text;
    const words = /"say"\s*:\s*"((?:[^"\\]|\\.)*)/.exec(text);          // its first words show as they come
    if (words && words[1]) askSay(words[1].replace(/\\(.)/g, "$1"));
    if (p.done) { askStream = 0; if (p.error) { asking(false); askSay("Could not ask just now."); return; } break; }
    await wait(250);
  }
  const plan = await vow.read_plan(text);
  asked = { at: Date.now(), request, said: [plan.say, ...plan.steps.map(stepWords)].filter(Boolean).join("; ") };
  $("ask-text").value = ""; $("ask-go").disabled = true;
  $("ask-text").placeholder = "Anything to change?";
  asking(false);
  askSay(plan.say || (plan.steps.length ? "" : "Nothing to do."));
  for (const step of plan.steps) {
    const mark = stepRow(stepWords(step));
    let r;
    try { r = await doStep(step); } catch (e) { r = String(e.message || e); }
    mark(r === true);
    if (step.songs.length) $("ask-steps").lastChild.textContent = stepWords(step);      // as Spotify has them
    if (r !== true) $("ask-steps").lastChild.append(el("span", "why", typeof r === "string" ? ` · ${r}` : " · did not go through"));
    if (step.act === "group" || step.act === "ungroup") { await wait(1200); await refresh(); }
  }
  refresh();
}

$("ask-form").onsubmit = e => { e.preventDefault(); const q = $("ask-text").value.trim(); if (q) ask(q); };
$("ask-text").oninput = () => { $("ask-go").disabled = !$("ask-text").value.trim(); };
$("ask-text").onkeydown = e => { if (e.key !== "Escape") e.stopPropagation(); else $("ask-text").blur(); };
