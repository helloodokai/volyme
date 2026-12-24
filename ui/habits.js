/* Room habits: when music starts in a room, a quiet line under the volume says how loud the room usually plays
   at this time of day and what it usually plays, from your own history, with a tap to set that volume or to
   find songs with that feel on the mood map. It goes after two minutes. */

const PARTS = { morning: "Mornings", afternoon: "Afternoons", evening: "Evenings", night: "Late at night" };
const habitWas = new Map();      // group id -> whether it was playing when last seen
let habitFor = "", habitTimer = 0, habitNow = [];

function habitSync() {
  const g = current();
  for (const x of home.groups) {
    const was = habitWas.get(x.id);
    habitWas.set(x.id, playing(x));
    if (was === false && playing(x) && x === g) showHabit(x);
  }
  if (habitFor && (!g || g.id !== habitFor)) hideHabit();
}

function hideHabit() { $("habit").hidden = true; habitFor = ""; clearTimeout(habitTimer); }

// "Den 30, Office 22" or "usually 30"
function usualWords(hs) {
  const known = hs.filter(h => h.volume >= 0);
  if (!known.length) return "";
  return hs.length === 1 ? `usually ${known[0].volume}` : known.map(h => `${h.room} ${h.volume}`).join(", ");
}

async function showHabit(g) {
  const hs = (await vow.room_habits(g.rooms.map(r => r.name).join(" + "), stamp()).catch(() => [])).filter(h => h.plays >= 3);
  if (!hs.length || current()?.id !== g.id) return;
  habitNow = hs;
  const lead = hs.reduce((a, b) => (b.plays > a.plays ? b : a));
  const feel = [lead.moods[0]?.name, lead.genres[0]?.name].filter(Boolean).join(" ");
  const where = hs.length === 1 ? ` in the ${hs[0].room}` : " here";
  const bits = [usualWords(hs), feel ? `mostly ${feel}` : ""].filter(Boolean).join(", ");
  if (!bits) return;
  $("habit-text").textContent = `${PARTS[lead.part] || "Usually"}${where}: ${bits}`;
  const off = g.rooms.some(r => { const h = hs.find(x => x.room === r.name); return h && h.volume >= 0 && Math.abs(h.volume - r.volume) > 4; });
  $("habit-volume").hidden = !off;
  $("habit-volume").textContent = hs.length === 1 ? `Set ${hs[0].volume}` : "Set the usual volumes";
  $("habit-play").hidden = lead.energy < 0 || lead.brightness < 0;
  $("habit").hidden = false;
  habitFor = g.id;
  clearTimeout(habitTimer);
  habitTimer = setTimeout(hideHabit, 120000);
}

$("habit-volume").onclick = () => {
  const g = current();
  if (!g) return;
  const usual = r => habitNow.find(h => h.room === r.name && h.volume >= 0)?.volume;
  if (evenGroup(g)) {
    const vs = g.rooms.map(usual).filter(v => v !== undefined);
    if (vs.length) setEven(g, vs.reduce((a, b) => a + b, 0) / vs.length);
  } else {
    for (const r of g.rooms) {
      const v = usual(r);
      if (v === undefined) continue;
      setRoom(r, v);
    }
  }
  $("habit-volume").hidden = true;
  render();
};

$("habit-play").onclick = async () => {
  const lead = habitNow.reduce((a, b) => (b.plays > a.plays ? b : a));
  hideHabit();
  await openMoodMap();
  mm.spot = { e: lead.energy, b: lead.brightness };
  renderMoodMap();
  findMoodPicks();
};

$("habit-close").onclick = hideHabit;
