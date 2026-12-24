<p align="center"><img src="icon.png" width="128" alt="Volyme"></p>

<h1 align="center">Volyme</h1>

<p align="center">One small, fast app for the music on your Mac and your Sonos speakers, for macOS and Linux. Say it VOL-im.<br>
An <a href="https://odok.ai">Odokai</a> app, written in <a href="https://github.com/helloodokai/vow">Vow</a>.</p>

<p align="center"><a href="https://helloodokai.github.io/volyme/">helloodokai.github.io/volyme</a></p>

---

Volyme finds the Sonos speakers on your network and lets you play, pause, skip, group rooms and turn them up,
from a window or from the menu bar. Your Mac is a room beside them, and it works with just the Mac too. No account,
no sign-in, no cloud: it talks to them directly.

- **Three places**: Now playing, Your music (playlists, Saved, Heard, your listening and notes) and Find (ask, Keep playing, sets and the mood map). A small player stays at the bottom of the other screens.
- **This Mac**: whatever is playing on it, from any app, shows as a room of its own, with play, skip and volume. Spotify can play there or move between the Mac and a Sonos room, carrying on from the same spot.
- **Ready for you** (optional): with a model of your own (on this Mac, or Ollama) and a Spotify key, Volyme lines up three sets for the room and the time of day from what you play there: songs you know, some you've left alone for a while, and some new to you, each checked on Spotify. One press plays one. Songs already looked up are remembered, so Spotify is asked as little as possible. Keep playing and playlists play only the very song named: one Spotify doesn't have is left out, and the list says so. Ask for an artist and the songs come from Spotify's own list of theirs, not from the model's memory.
- **Now playing**: album art, the room or group, volume for each room, drag rooms together to group them.
- **Move the music**: Move to, beside the room's name, sends what's playing (queue and all) to another room without a gap, and the rooms it leaves go quiet.
- **Menu bar player**: play, skip, volume and grouping for every room, and one press to play a ready set or something you started lately, without opening the window.
- **Favourites**: your Sonos favourites, in Your music, one click to play.
- **Up next**: the queue of the room on screen. Click a track to play it, drag one to move it, remove one, or clear it all.
- **Even out**: a group whose speakers differ gets Even out, which sets every speaker to their average. Or set Settings to keep grouped speakers even: then the group, or any one room, moves them all together.
- **Speaker icons**: each room shows what kind of speaker it is (a speaker, a big speaker, a portable, a soundbar, an amp or a sub), read once from the speaker; hover for its model.
- **Open in Spotify or Apple Music**: every song in Heard, Saved, playlists and the mood map has a small icon that opens it in the Spotify or Music app (Apple Music at the song itself), or on the web when the app isn't installed. Pick Spotify, Apple Music or both in Settings.
- **Your Spotify playlists**: sign in to Spotify once in Settings and your playlists sit under Favourites, with a box to find one. A tap plays it on the room on screen through your Sonos's own Spotify account, and Volyme's usual controls take it from there. Volyme's own playlists and the mood map's picks have Save to Spotify, which makes them a private playlist there. Sign-in needs your developer key and `http://127.0.0.1:8899/callback` added as a Redirect URI in that app's settings.
- **Play these**: a playlist or the mood map's picks play on the room on screen, through the Spotify account your Sonos already has. Volyme finds each song with a free Spotify developer key of your own (Settings), kept in the system keychain.
- **Ask**: press A, or open Find, and say what you want, like "something mellow for the kitchen while I cook" or "turn the den down and play what I liked last Sunday". Your model writes a short plan; Volyme keeps only steps it already knows (volume, mute, play, pause, skip, group, a Sonos favourite, songs through Spotify) and does them, showing each, and says which didn't go through. Say what to change and it carries on from there.
- **Your taste**: a short profile your model writes from what you saved, turned down and skipped, and when you listen. It's yours to edit, and playlists, mood picks, the DJ and Ask lean on it.
- **The DJ**: between songs, one line on how the next follows the last. Off in Settings.
- **Room habits**: when music starts in a room, a quiet line says how loud it usually plays at this time of day and what, with a tap to set that volume or find songs with that feel.
- **Your listening**: this week first, with a short note from your model on how it went, artists new to you, and the genres, moods and energy of what you played (from the mood map's sound cards); then plays over the last two weeks and through the day, and your top artists, songs, rooms and sources, from what Volyme has heard.
- **Aura strength**: Settings sets how strong the glow behind the cover is, or turns it off.
- **Media keys**: on a Mac, F7, F8 and F9 (and headphone buttons) go back, play or pause, and skip in the room on screen once a room is playing from Volyme (the Mac sends them to the app that last played sound), and Control Center's Now Playing shows the song and its cover. The volume keys stay with the Mac's own volume; ↑ ↓ turn the speakers up and down.
- **When a speaker doesn't answer**: every press shows at once; if the speaker didn't take it, the screen goes back to how things are, says which room, and offers to try again.
- **Keys**: 1, 2 and 3 go to Now playing, Your music and Find, Space plays or pauses, ← and → skip, ↑ and ↓ change the volume, + saves the song and − marks it not for you, N opens the story and P makes more like this, U shows Up next, V opens the show, A asks, Esc goes back.
- **Updates**: Volyme checks GitHub for a new version once a day and says so with a small note at the top (and a system notification, once). Update installs it; Later skips that version.
- **Where it's from**: the service playing (Spotify, Apple Music, TuneIn, AirPlay and others) shows quietly beside the room names.
- **Moves with the music**: Sonos doesn't share the sound itself, so Volyme can listen for it through your computer's microphone, once you say it may; the microphone at the top turns that on and off. The glow, the dots round the cover and the show then follow what's really playing: bass, treble and every hit. The sound is turned into a few numbers on the spot and never recorded, kept or sent, and it only listens while music plays with something moving on screen. If a microphone gives nothing (a laptop's own is off while its lid is closed) it moves to one that works, and Settings says which it is using. Without it the glow just sways at the song's tempo.
- **The show**: V gives the whole window to the song. Your model picks a form and colours for each one (a tide, a city, a murmuration, a galaxy and six more), and thousands of points of light move in it to the sound of the room. A hit lands, then rolls away through the picture.
- **Shape an evening**: say how it should go ("dinner at 7, then dancing, everyone gone by midnight") and your model draws it as a line, calm to lively across the clock. Drag it anywhere to change it. Your own songs ride the line, with new ones mixed in, and bending it while it plays changes what comes next.
- **Aura**: a soft glow in the song's colours breathes behind the cover.
- **Room sound**: bass, treble and loudness for each room. The speaker keeps them, so they hold in every app.
- **Saved songs**: keep what you like with its album art and notes; export as CSV or text.
- **Keep playing** (optional, with a model and Spotify): type a style, an artist or a mood in Find, or press R to follow the song playing, and Volyme picks one song after another until you stop it, two ahead. Your model names artists who belong, Spotify supplies their real songs, and the model, shown the tempo, genre and year Deezer has for them, picks the one that follows best; if none belongs it looks again. Nothing comes round twice, nor anything you heard in the last day, and an artist rests for eight songs unless you asked for them. It shows what is next and why, and learns from what you skip, save and turn down. On Sonos, Blend fades each song into the next while it is on, and the room goes back to how it was after. Volyme has to stay open for it.
- **Not for me**: the minus beside Save marks a song you dislike: it is dimmed in Heard and left out of playlist and mood map suggestions. Turn on "Play them quietly" in Settings and, when one comes on (on the radio, say), the rooms playing it drop to 5 until the next song.
- **Notes**: the pencil (or J) keeps a note on the moment: the song, the time and how far in you were. A small mark on the song's line shows where it is, and the note comes back on the cover when the song reaches that spot again (on the radio, when the song comes round). All notes, newest first, are a click away.
- **Heard**: a log of everything that played, to go back to.
- **A model of its own** (optional, Macs with Apple silicon): Settings, On this Mac gets the best model for your Mac with one press and runs it there, free and private. It comes from [up](https://github.com/helloodokai/up), so other apps share the same one, and it steps aside when they need the memory. Nothing is downloaded until you say yes.
- **The story** (optional): a model you choose (the one on this Mac, OpenAI, Anthropic, or Ollama) writes
  about the track as it plays, with sources and pictures of the artist. You can pause it at any time.
- **Sound card** (optional): beside the notes, the same model sizes the track up: genre and style, era,
  three moods, and a radar of energy, brightness, danceability, acoustic, vocals and tempo. It's the model's
  judgement, guided by the song's measured tempo, genres and year from [Deezer](https://developers.deezer.com)'s
  open catalogue, which the card also shows.
- **Mood map** (optional): on Find in small, with your evening line beside it; press either for the whole of it. every song you've heard, placed by its sound card, brightness across and energy up. A soft colour field shows where your listening sits, your model names the places where your songs gather ("Midnight piano"), a trail joins your last few songs, and the songs nearest the dot light up. Mood radio fills the room's queue with your songs that feel like the dot, or drifting from it to a second ring you place (say calm to lively over an hour), with new songs from your model mixed in if you like. Once started it plays from the Sonos queue, so Volyme can close. Settings can place songs in the background while Volyme is open.
  Drag the dot to a feel to see your songs near it, and ask the model for new ones there.
  Songs the model names are checked against [MusicBrainz](https://musicbrainz.org); any it doesn't know are marked.
- **More like this** (optional): ask the same model for 20 songs that follow the one playing, then export them
  for Spotify or Apple Music.

Everything stays on your computer, and Settings can clear any of it. Keys you type are kept in the
system keychain.

## Install

On a Mac with Apple silicon and macOS 26, [download Volyme.dmg](https://github.com/helloodokai/volyme/releases/latest/download/Volyme.dmg), open it and drag
Volyme to Applications. Or, on a Mac or Linux:

```sh
curl -fsSL https://raw.githubusercontent.com/helloodokai/volyme/main/install.sh | sh
```

On a Mac with Apple silicon this puts `Volyme.app` in Applications and opens it. On Linux (x86_64) it
installs to `~/.local/share/volyme`, adds Volyme to your apps menu and a `volyme` command; the window opens
in Chrome, Edge or Chromium as an app window, or in your browser. On other machines the installer builds
Volyme with Vow, which needs a C compiler and python3. Run the same line again to update, or use Check for updates in Settings.

To remove it: delete `Volyme.app` (macOS) or `~/.local/share/volyme`, `~/.local/bin/volyme` and
`~/.local/share/applications/volyme.desktop` (Linux). Your saved things are in `~/.config/volyme` and
`~/.cache/volyme`.

Volyme checks GitHub for a newer release from Settings, and updates itself with one more click.

## Support Volyme

Volyme is free. If it's earned a place in your menu bar, you can [sponsor it on GitHub](https://github.com/sponsors/helloodokai) or [buy us a coffee on Ko-fi](https://ko-fi.com/helloodokai).
Both are in Settings too.

## Build it yourself

Volyme is a [Vow](https://github.com/helloodokai/vow) program: `main.vow` and its modules hold the app,
`ui/` holds the page it shows. With Vow at the version in `VOW_REF`:

```sh
vowc test main.vow                 # every example in the code
vowc run main.vow --app            # run it
vowc build main.vow --app --release -o Volyme.app
./build-mac.sh                     # the Mac release, with up inside
NOTARY_PROFILE=volyme ./package-mac.sh   # signs and notarizes it: Volyme.dmg and the zip
vowc run main.vow --app --target ios       # the same app on an iPhone, in the iOS Simulator (a Mac with Xcode)
vowc build main.vow --app --target ios     # for your own iPhone, signed with your Xcode profile
```

On a phone the rooms get their own view, and the speaker found last time is tried first.

`vowc review *.vow` prints what every function is allowed to do: which hosts it may reach, which files
it may touch, where a model is used.

Releases are built by GitHub Actions when a `v*` tag is pushed.

## Privacy

Volyme talks to your speakers on the local network. It only reaches the internet for album art,
Wikipedia pictures of the artist, Apple's music search (album covers for saved songs) and, if you turn
them on, the model and web search you choose. If you let it use the microphone, the sound never leaves the
window: it isn't recorded, kept or sent. It has no analytics.

---

Volyme is not made by or affiliated with Sonos, Inc. Sonos is a trademark of Sonos, Inc.
