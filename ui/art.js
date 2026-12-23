/* Album art for songs in lists. Lists show small covers (128 pixels, a few kilobytes), kept on disk by Vow so
   they load at once on every launch: all the ones a list needs come in one call. Only a song with no small
   cover yet fetches its full cover (one at a time, and not while the controls are in use, since each fetch
   holds the app's calls for a moment); the page then makes the small one from it and keeps it for next time.
   A picture shows only once it has decoded: until then, or if there is none, the artist's initial on the
   artist's colour. Never a broken image. */

const artWaiting = new Map();   // "title\nartist" -> promise of a checked data: URL or ""
const artQueue = [];
let artBusy = false, touched = 0;
for (const ev of ["pointerdown", "keydown"]) addEventListener(ev, () => { touched = Date.now(); }, true);

// a data: URL that really is a picture, or "". A picture of one flat colour counts as none: some stations
// send a plain grey square as their "cover" for every song.
async function decodes(d) {
  if (typeof d !== "string" || !d.startsWith("data:image/")) return "";
  try {
    const img = new Image();
    // load, not decode(): WebKit's decode() can stay pending for good, which left the cover empty
    await new Promise((ok, no) => {
      img.onload = ok; img.onerror = no; setTimeout(no, 8000);
      img.src = d;
    });
    return img.naturalWidth > 1 && !flat(img) ? d : "";
  } catch (_) { return ""; }
}
function flat(img) {
  const c = document.createElement("canvas");
  c.width = c.height = 16;
  const x = c.getContext("2d");
  x.drawImage(img, 0, 0, 16, 16);
  const px = x.getImageData(0, 0, 16, 16).data;
  let lo = 255, hi = 0;
  for (let i = 0; i < px.length; i += 4) for (let k = 0; k < 3; k++) { lo = Math.min(lo, px[i + k]); hi = Math.max(hi, px[i + k]); }
  return hi - lo < 10;
}

// a full cover for a song (for the big places: the now-playing cover, notes)
function coverFor(x) {
  const key = `${x.title}\n${x.artist}`;
  const got = covers.get(key);
  if (typeof got === "string") return Promise.resolve(got);
  if (!artWaiting.has(key)) artWaiting.set(key, new Promise(resolve => { artQueue.push({ x, key, resolve }); drainArt(); }));
  return artWaiting.get(key);
}

async function drainArt() {
  if (artBusy) return;
  artBusy = true;
  while (artQueue.length) {
    while (Date.now() - touched < 800) await wait(200);
    const job = artQueue.shift();
    const d = await decodes(await vow.cover(job.x.title, job.x.artist).catch(() => ""));
    covers.set(job.key, d);
    artWaiting.delete(job.key);
    job.resolve(d);
  }
  artBusy = false;
}

// ---------- small covers for lists ----------

const smalls = new Map();         // "title\nartist" -> small cover data: URL, or "" for none
const smallWanted = new Map();    // key -> {x, boxes: [...]}, gathered for one batch read
let smallBatch = 0;

// the small cover made from a full one: 128 pixels square, centre-cropped
async function shrink(d) {
  try {
    const img = new Image(); img.src = d; await img.decode();
    const n = 128, c = document.createElement("canvas");
    c.width = c.height = n;
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    c.getContext("2d").drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, n, n);
    return c.toDataURL("image/jpeg", .82);
  } catch (_) { return ""; }
}

function paintSmall(box, d, fresh) {
  if (!d) return;
  box.style.backgroundImage = `url("${d}")`;
  box.classList.add("in");
  if (fresh) box.classList.add("fresh");
}

// after one moment of drawing, every song still wanted is read in one call; the rest are fetched in turn
async function readSmalls() {
  smallBatch = 0;
  const wanted = [...smallWanted.values()];
  smallWanted.clear();
  if (!wanted.length) return;
  const kept = JSON.parse(await vow.thumbs(JSON.stringify(wanted.map(w => [w.x.title, w.x.artist]))).catch(() => "[]") || "[]");
  wanted.forEach((w, i) => {
    const d = kept[i] || "";
    if (d) {
      smalls.set(w.key, d === "none" ? "" : d);
      if (d !== "none") for (const b of w.boxes) paintSmall(b, d, false);
      return;
    }
    // not kept yet: fetch the full cover once it is on screen, then keep its small one
    for (const b of w.boxes) {
      b.load = () => {
        if (smalls.has(w.key)) { paintSmall(b, smalls.get(w.key), true); return; }
        coverFor(w.x).then(async full => {
          const small = full ? await shrink(full) : "";
          smalls.set(w.key, small);
          vow.keep_thumb(w.x.title, w.x.artist, small || "none").catch(() => {});
          paintSmall(b, small, true);
        });
      };
      seen.observe(b);
    }
  });
}

const seen = new IntersectionObserver(entries => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    seen.unobserve(e.target);
    e.target.load();
  }
}, { rootMargin: "300px" });

// The station talking about itself (a show and its time slot, or just the station's name) rather than a song;
// the same test as is_programme in heard.vow, which keeps these out of the stats.
const SLOT = /\d:\d\d\s*[-–—]\s*\d{1,2}:\d\d/;
function isProgramme(x) {
  if (SLOT.test(x.artist || "") || SLOT.test(x.title || "")) return true;
  const station = (x.source || "").trim();
  if (!station) return false;
  return (x.title || "").trim() === station || (x.artist || "").trim() === station || !(x.artist || "").trim();
}

// a cover tile for a song, filled once its picture is ready; a radio show gets the faint Volyme speaker instead
function thumb(x, cls = "thumb") {
  const box = el("i", cls);
  if (isProgramme(x)) { box.classList.add("programme"); box.title = "The station, between songs"; return box; }
  const who = (x.artist || x.title || "?").trim();
  box.dataset.initial = who.charAt(0).toUpperCase();
  let h = 0;
  for (const ch of who) h = (h * 31 + ch.codePointAt(0)) % 360;
  box.style.setProperty("--h", h);                                   // the artist's own colour behind the initial
  const key = `${x.title}\n${x.artist}`;
  if (smalls.has(key)) { paintSmall(box, smalls.get(key), false); return box; }   // already here: shown still
  if (!x.title) return box;
  const w = smallWanted.get(key) || { x, key, boxes: [] };
  w.boxes.push(box);
  smallWanted.set(key, w);
  if (!smallBatch) smallBatch = setTimeout(readSmalls, 0);
  return box;
}

// a row's title block with its cover beside it
function withThumb(what, x) {
  what.classList.add("has-art");
  what.prepend(thumb(x));
  return what;
}
