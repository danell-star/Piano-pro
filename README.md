# Piano-pro (Fallboard) – piano lessons with falling notes

A web app for iPad and iPhone (Safari, add to Home Screen) that teaches piano pieces from MIDI files:
notes fall onto an on-screen keyboard, right hand in coral, left hand in blue.

## Features
- **Library** of 23 free pieces: 14 classical piano works compiled from Mutopia Project LilyPond scores
  (CC0 / CC BY-SA), and 9 carols and folk tunes from the Nottingham Music Database (GPL-3.0).
- **Search** across the built-in songs and a catalogue of 567 more pieces with a piano part: every
  Mutopia Project score that compiled cleanly with LilyPond 2.24 (solo piano, duets, songs and
  chamber music with piano). Search by title, composer, instrument or style; filter by level.
  Levels in the catalogue are estimated from notes per second and chord density.
- **BitMidi search**: the same search box also queries [BitMidi](https://bitmidi.com)'s public API
  (it allows cross-origin requests). Each hit is downloaded on the device and checked for a real piano
  track (an explicit piano program, or a track named piano/keys); by default only files with a piano
  part are shown, tagged "Piano solo" or "Piano + N other parts". Nothing from BitMidi is stored in
  this repository; the files belong to their rights holders.
- **Piano part extraction**: finds piano tracks (GM programs 0–7), splits them into right/left hand
  (by staff, or at middle C when one track holds both hands); everything else becomes backing.
  Open any `.mid` file from Files/iCloud and change track roles in Practice settings.
- **Learn the melody**: when a song has a separate tune (vocal, lead, trumpet, flute…), the song card
  and Practice settings offer *Learn: Piano part / Melody*. Melody puts the tune in your right hand
  with a piano sound, keeps the piano's left hand for you, and lets the piano's right hand and the
  rest of the arrangement play along. The choice is remembered per song.
- **Lesson plan** per song: Listen → Right hand → Left hand → Hands together → Up to tempo.
- **Wait mode**: playback holds at each note until you press the right key(s); while paused, pressing
  the next notes steps through the piece.
- **Tempo** 20–150%, with optional +5% auto speed-up after each loop played at 90%+.
- **Looping**: drag the loop handles on the timeline (snaps to bars).
- **Metronome** with one-bar count-in, following the song's metre and tempo changes.
- **Backing**: the hand you're not playing, chord tracks as guitar/strings, and a drum groove that
  follows the metre (4/4, 3/4, 2/4, 6/8).
- Scoring (right / missed / wrong keys), best scores saved per song and lesson step.
- Salamander Grand Piano samples (CC BY 3.0, Alexander Holm).

## Language
The interface is in Swedish, including Swedish note names (H for B natural, B for B-flat) and key
names (Ess-dur, Fiss-moll). Built-in song titles with an established Swedish name are translated,
and their English titles stay searchable. Catalogue and BitMidi titles keep their original names;
search also understands Swedish words for instruments, styles and categories (fiol, sång, barock, jul).

## Files
- `index.html` – layout and styles
- `js/midi.js` – Standard MIDI File parser, tempo map, hand split, bars/beats
- `js/audio.js` – Web Audio engine: sampled piano, synth backing voices, drums, metronome
- `js/app.js` – library, player engine (clock, scheduling, wait/loop), renderer, touch keyboard
- `songs/` – MIDI files and `library.json` (built-in songs)
- `songs/catalog.json`, `songs/catalog/` – the searchable Mutopia catalogue (MIDI as base64 JSON)
- `tools/build-catalog.js` – builds the catalogue from compiled Mutopia MIDI files and their metadata
- `piano/` – piano samples (every third semitone, pitch-shifted in between)

## Run locally
Serve the folder with any static server, e.g. `python3 -m http.server`, then open `index.html`.

## Limits
Safari on iPad/iPhone has no Web MIDI, so a hardware keyboard can't be connected there (it works in
Chrome/Edge on desktop and Android). A native iOS app wrapper (e.g. Capacitor with a CoreMIDI plugin)
would be needed for Bluetooth/USB MIDI keyboards on iOS.

## Microphone (real piano)
Tap **Mic** in the player to have wait mode listen to an acoustic or digital piano through the
microphone. The detector (`js/listen.js`) checks each new sound against the notes the lesson
expects: harmonics, neighbouring semitones, octave above/below, and a per-note onset. Notes the app
plays itself are ignored. The microphone only works when the app runs from its own address
(e.g. GitHub Pages), not inside an embedded viewer.

## Hosting
It is a static site with no build step: GitHub Pages can serve the repository root
(Settings → Pages → Deploy from a branch → `main` / root). Open the address in Safari and use
Share → Add to Home Screen.

Song data: `songs/*.mid` are the source MIDI files; `songs/*.json` hold the same bytes (base64)
and are what the app loads, because some hosts don't serve `.mid` files.
