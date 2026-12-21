# Changelog

## [1.4.0](https://github.com/AnthonyDry/trkr/compare/v1.3.0...v1.4.0) (2026-12-21)


### Features

* **plugins:** list official plugins in plugin list ([a89e410](https://github.com/AnthonyDry/trkr/commit/a89e41068adf6fc9bfb270aaf67771cd7c5b3acf))

## [1.3.0](https://github.com/AnthonyDry/trkr/compare/v1.2.0...v1.3.0) (2026-12-21)


### Features

* **plugins:** hear AU edits while the editor is open ([5ecf978](https://github.com/AnthonyDry/trkr/commit/5ecf9782bd78ad5721b9a0429281fb5e83bba5d9))
* **plugins:** host CLAP, VST3 and AU synths ([582de6b](https://github.com/AnthonyDry/trkr/commit/582de6b2ee1282599118e9d66891ed354454f4d1))
* **plugins:** let plugins add instruments ([718ff7b](https://github.com/AnthonyDry/trkr/commit/718ff7bdd59e32675a9ce4a5916172a9eb0d7c27))
* **plugins:** let plugins ship guides ([1914339](https://github.com/AnthonyDry/trkr/commit/1914339a39709fbc54772ada7ae139deb5cd5b17))
* **virtual:** publish with prebuilt helpers ([944268f](https://github.com/AnthonyDry/trkr/commit/944268ff4db7cf0aa37e14bc9e50141807b5c022))

## [1.2.0](https://github.com/AnthonyDry/trkr/compare/v1.1.0...v1.2.0) (2026-12-20)


### Features

* **fx:** add a mix control to crush ([40c891c](https://github.com/AnthonyDry/trkr/commit/40c891c88cc08702767131ce3beb2d02f54b037b))
* **fx:** add a tone control to drive ([98ceca2](https://github.com/AnthonyDry/trkr/commit/98ceca2fb955cf49c8edcd3b70e508aa00e7c629))
* **fx:** add a tone control to the reverb send ([2c81234](https://github.com/AnthonyDry/trkr/commit/2c81234d082301aa20fdd542a0e08169d19dd930))
* **fx:** add ping-pong to delay ([f2fee87](https://github.com/AnthonyDry/trkr/commit/f2fee87bc3ba20e8bb4d9874afde550688a656d2))
* **fx:** add rate and depth to chorus ([1afc83b](https://github.com/AnthonyDry/trkr/commit/1afc83b82a951014c1f1b8fe6cebad8c96cf1342))
* **fx:** add sidechain ducking to tracks ([2a89bac](https://github.com/AnthonyDry/trkr/commit/2a89bacb1b000353dfc50906f8d565566df5331b))
* **instruments:** add a 3-oscillator analog synth ([b01ca79](https://github.com/AnthonyDry/trkr/commit/b01ca79816077a5b5a0360a290b4fc051f7e7e9e))
* **instruments:** add a super synth for fat basses ([346e437](https://github.com/AnthonyDry/trkr/commit/346e43740b7890435eca407752fbf81e1afc0bff))
* **instruments:** add presets for each synth type ([50d326e](https://github.com/AnthonyDry/trkr/commit/50d326ed320772b58e12139202e4eb0662ded7a7))
* **instruments:** give type and name their own box ([074da92](https://github.com/AnthonyDry/trkr/commit/074da92cf09ea57c81cb83ab738d60c4d7783c2c))
* **instruments:** pick effects from chips with on/off ([14588c3](https://github.com/AnthonyDry/trkr/commit/14588c3d9d8acca4e1e1f93629481b9bbf8982fc))
* **instruments:** start new songs with 12 presets ([ff259ee](https://github.com/AnthonyDry/trkr/commit/ff259eee59d437a7fa00e904b9dcf8198493e05c))
* **plugins:** add plugins and pattern tools ([be19c37](https://github.com/AnthonyDry/trkr/commit/be19c37ee53ddb929788d1ea77dd038ed37874f7)), refs [#23](https://github.com/AnthonyDry/trkr/issues/23)
* **plugins:** add the tools plugin ([c71d42a](https://github.com/AnthonyDry/trkr/commit/c71d42a8d586385bd1c4ab257deb31965c322075)), refs [#23](https://github.com/AnthonyDry/trkr/issues/23)
* **tui:** need a terminal at least 34 rows tall ([d58b904](https://github.com/AnthonyDry/trkr/commit/d58b90432ac695091ef1274b9239867475c833e2))
* **tui:** show a full-screen too-small warning ([f7f76e1](https://github.com/AnthonyDry/trkr/commit/f7f76e179b6e12752e04cd2e9e3b4e7ba10970d3))


### Bug Fixes

* **pattern:** keep row bands inside the grid border ([04fad98](https://github.com/AnthonyDry/trkr/commit/04fad989ffe1813ce0cf0b7b93ba299655a944c1))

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
