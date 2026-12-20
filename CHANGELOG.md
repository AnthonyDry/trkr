# Changelog

## [1.1.0](https://github.com/AnthonyDry/trkr/compare/v1.0.0...v1.1.0) (2026-12-20)


### Features

* **instruments:** put each edit section in a box ([cdab25b](https://github.com/AnthonyDry/trkr/commit/cdab25b3a37ec080b54f936d615534a30b5ca38a))
* **tui:** show term over the logo ([3dee6f6](https://github.com/AnthonyDry/trkr/commit/3dee6f6b4e34f5bf69c533fb0de1bccd88e33c4f))

## 1.0.0 (2026-12-20)

The first release. Run it with `npx termtrkr`, or install it with
`npm install -g termtrkr` to get the `trkr` command. It needs Node.js 24
or newer.

- Pattern editor: 6 tracks (scrolling sideways on terminals too narrow
  for all of them), FastTracker 2 note entry, instrument, volume
  and effect columns, edit step, block selection with copy, cut, paste
  and transpose, mute and solo, and undo and redo for every edit.
- Effects: arpeggio (0), slide up and down (1, 2), slide to note (3),
  vibrato (4), volume slide (A) and retrigger (R).
- Instruments: pulse, wave, noise and FM synths, WAV samples, envelopes
  and modulation, auditioned as you edit.
- A master limiter at -1 dBFS on everything played and exported, so a
  loud mix can't go past full scale. Synths play 6 dB quieter than
  before, leaving headroom; samples keep their own level.
- Instrument effects: drive and a low-, high- or band-pass filter with
  resonance and an envelope amount before the volume envelope, bitcrush
  and decimate after it. Then chorus, a delay timed in rows with
  feedback, and a send to one reverb the song shares; their tails ring
  on after the note, in previews too.
- Drum kits: 808, 909, chip and lo-fi, with pitch, volume, pan and choke
  groups for every drum.
- Song screen: order list, loop range, pattern names and lengths, tempo.
  SONG and PATTERN boxes show and change the tempo, rows a beat, names
  and rows; A repeats a pattern, D adds a copy to change, and an add
  line under the order list adds an empty pattern.
- Alt+←→ on the Pattern screen switches to the previous or next pattern
  in the song.
- Files: songs as single JSON files with samples inside, saved as
  `.trkr` (`.json` songs open and keep their name), autosave, and
  WAV export at 44.1 or 48 kHz, 16 or 24 bit, with a stem for each track
  that plays. Songs from before 6 tracks (version 1) open with two empty
  tracks added.
- Config screen: audio output, buffer and backend, theme, colours,
  keyboard layout, note preview, edit step, folders and export settings.
- Themes: Night, Dusk, Paper (light) and 256 colours, with 256 colours
  picked by itself on terminals without truecolor.
- Keyboard layouts: US QWERTY, Swedish QWERTY, AZERTY and Dvorak.
- One way of moving on every screen: Tab between areas (tracks on the
  Pattern screen), ↑↓ inside them, ←→ to change. Ctrl+N and Ctrl+P
  switch screens, as well as F1–F5.
- Kits can be made on the Instruments screen; the Kits screen never
  replaces a synth with a kit.
- A File screen behind the ◆ File badge (F6) with New song, Open, Save,
  Save as, Export WAV, Save and exit, and Quit, for terminals that keep
  some Ctrl keys for themselves.
- An OUTPUT display on the Pattern screen's sidebar and the Song screen:
  an oscilloscope of the final mixed output, left and right meters from
  -36 dB to full scale with a peak hold, and how many dB the master
  limiter is taking off while it works.
- Track volume and pan on the Pattern screen: `vol` and `pan` lines
  under the track headers, reached with ↑ from row 00. ←→ change them,
  Enter types a value, and changes undo like any edit and save with the
  song. ↑ on row 00 used to wrap to the last row; End still gets there.
- Help on every screen with `?`.
- A loading screen while the tracker starts: the trkr logo, the version
  and each startup step (reading the song, loading the config, starting
  audio), in your theme as soon as the config is read. It stays up only
  as long as startup takes, at least a quarter of a second, and q or
  Ctrl+C there quits. `trkr play`, `trkr render` and `--version` don't
  show it.
- `trkr play`, `trkr render` and `trkr devices` on the command line.
- Four example songs (chip-quest, 808-nights, acid-909 and dusty-tape)
  that between them use every instrument kind, kit, pattern command and
  instrument effect, each with a guide to how it is made. They ship in
  the package with the tutorial: `trkr examples` lists them, `trkr
  example <name>` opens one, `trkr`, `trkr play` and `trkr render` take
  their names (`trkr chip-quest` opens the example, not an empty new
  song, unless there is a file of that name), and `trkr docs [name]`
  lists or shows the guides.
- Windows paths work in the Save, Open, Export and sample prompts:
  backslashes stay as folder separators instead of being read as
  escapes, and `~\` expands to the home folder like `~/`.
- Sound plays on Windows: the webaudio output failed to load its
  worklet there, so trkr always fell back to another output or none.
- `trkr examples | head -1` and other early-closing pipes end quietly
  instead of crashing with an EPIPE stack trace.
- Saving on Windows no longer fails with "permission denied" when a
  virus scanner, sync client or other program has the song open for a
  moment: trkr tries again for about a second.
