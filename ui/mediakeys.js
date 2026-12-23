/* The Mac's media keys (F7, F8, F9, and F10 to F12 for the volume), headphone buttons and Control Center's Now Playing control the room on
   screen. The page plays a moment of silence, on a loop, while the room plays: that makes Volyme the Mac's
   "now playing" app, so the keys come here, and Now Playing shows the song and its cover. With the function
   keys pressed as plain F7 to F9 (fn held, or the keyboard set that way) the window takes them too. */

const mediaApi = "mediaSession" in navigator ? navigator.mediaSession : null;

// a quarter second of silence, as a WAV
function silentWav() {
  const rate = 8000, n = rate / 4, buf = new ArrayBuffer(44 + n), v = new DataView(buf);
  const text = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  text(0, "RIFF"); v.setUint32(4, 36 + n, true); text(8, "WAVEfmt "); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate, true);
  v.setUint16(32, 1, true); v.setUint16(34, 8, true); text(36, "data"); v.setUint32(40, n, true);
  for (let i = 0; i < n; i++) v.setUint8(44 + i, 128);
  return URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
}

const mediaHold = new Audio(silentWav());
mediaHold.loop = true;
mediaHold.volume = 0.01;

const mediaPrev = () => { const g = current(); if (g && !live(g)) act(vow.previous(g.host)); };
const mediaNext = () => { const g = current(); if (g && !live(g)) act(vow.next(g.host)); };
const mediaToggle = () => toggle();

if (mediaApi) {
  mediaApi.setActionHandler("play", () => { const g = current(); if (g && !playing(g)) toggle(); });
  mediaApi.setActionHandler("pause", () => { const g = current(); if (g && playing(g)) toggle(); });
  mediaApi.setActionHandler("previoustrack", mediaPrev);
  mediaApi.setActionHandler("nexttrack", mediaNext);
  for (const a of ["seekbackward", "seekforward", "seekto"]) { try { mediaApi.setActionHandler(a, null); } catch (_) {} }
}

// The volume keys (F10 to F12) reach the window the same way: as plain function keys, or as volume keys when
// the Mac passes them on. They change the room on screen, not the Mac.
const mediaVolume = step => { const g = current(); if (g) groupVolume(Number($("gvol").value) + step); };
const mediaMute = () => {
  const g = current();
  if (!g) return;
  muteRooms(g.rooms, !allMuted(g.rooms));
};

addEventListener("keydown", e => {
  if (e.target.closest?.("input, textarea, select, [contenteditable]")) return;
  const run = { F7: mediaPrev, MediaTrackPrevious: mediaPrev, F8: mediaToggle, MediaPlayPause: mediaToggle, F9: mediaNext, MediaTrackNext: mediaNext,
                MediaPlay: () => { const g = current(); if (g && !playing(g)) toggle(); }, MediaPause: () => { const g = current(); if (g && playing(g)) toggle(); },
                F10: mediaMute, AudioVolumeMute: mediaMute, F11: () => mediaVolume(-4), AudioVolumeDown: () => mediaVolume(-4),
                F12: () => mediaVolume(4), AudioVolumeUp: () => mediaVolume(4) }[e.key];
  if (run) { e.preventDefault(); run(); }
});

// keeps Now Playing in step with the room on screen; called after each render
let nowShown = "";
function mediaSync() {
  const g = current();
  if (!g || !mediaApi) return;
  // this Mac's own music already has the keys and Now Playing: Volyme must not take them from it
  if (isMac(g)) {
    if (!mediaHold.paused) mediaHold.pause();
    if (nowShown) { nowShown = ""; mediaApi.metadata = null; mediaApi.playbackState = "none"; }
    return;
  }
  const on = playing(g);
  if (on && mediaHold.paused) mediaHold.play().catch(() => {});
  if (!on && !mediaHold.paused) mediaHold.pause();
  mediaApi.playbackState = on ? "playing" : "paused";
  const t = g.track, cover = $("art").dataset.src || "";
  const shown = `${t.title}|${t.artist}|${t.album}|${cover.length}|${names(g)}`;
  if (shown === nowShown) return;
  nowShown = shown;
  mediaApi.metadata = new MediaMetadata({
    title: t.title || "Nothing playing", artist: t.artist || t.source || "", album: t.album || names(g),
    artwork: cover ? [{ src: cover, sizes: "600x600" }] : [],
  });
}
