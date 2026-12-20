# Changelog

## [1.0.0](https://github.com/AnthonyDry/trkr/compare/v0.2.0...v1.0.0) (2026-12-20)


### ⚠ BREAKING CHANGES

* trkr now needs Node.js 24 or newer.

### Features

* add effects, block editing, themes, layouts ([ba0d779](https://github.com/AnthonyDry/trkr/commit/ba0d779b634f2f0ba0e8e525699e6258a80c09dc))
* add Song and Config screens, files, export ([b46df20](https://github.com/AnthonyDry/trkr/commit/b46df2098247b6244ddcabbd0d5aa9dee16376ec))
* add tracks 5 and 6 ([e84f589](https://github.com/AnthonyDry/trkr/commit/e84f58906bc7e0b7968cf948154ecda0f28c9ce6))
* **audio:** add live playback through a worker ([ea4f70c](https://github.com/AnthonyDry/trkr/commit/ea4f70c345e88a55f91ae31f704f242c8bf883ce))
* **cli:** add examples, example and docs commands ([bd0e943](https://github.com/AnthonyDry/trkr/commit/bd0e9431445e70223639e236ca965710e2743b2e))
* **engine:** add a master limiter, lower synths ([4388e08](https://github.com/AnthonyDry/trkr/commit/4388e08cf7c1d296a24120e54b83d15a80b2a4cc))
* **engine:** add skeleton and offline WAV render ([7a7d4b4](https://github.com/AnthonyDry/trkr/commit/7a7d4b42f6a63b2d359c579303115d7dc4cde988))
* **examples:** add songs that show every feature ([8bd7806](https://github.com/AnthonyDry/trkr/commit/8bd78063a4fdcb254b76c17eba0230aabe146079))
* **file:** add File screen with open, save, quit ([e02fdba](https://github.com/AnthonyDry/trkr/commit/e02fdba502787f0689f9a8f9401c8d5ac7d64a72))
* **fx:** add chorus, delay and reverb ([e5f63c6](https://github.com/AnthonyDry/trkr/commit/e5f63c644bab0119f2423a9ecedd645aa4136da1))
* **fx:** add drive, filter, bitcrush and decimate ([9f4a88f](https://github.com/AnthonyDry/trkr/commit/9f4a88f49f44eef549b15057d57d1398660ee9e6))
* **instruments:** add voices and their screen ([3a0fa16](https://github.com/AnthonyDry/trkr/commit/3a0fa16a59b6fd9df1a335830fffe9a7336a1f5a))
* **kits:** add drum kits and the Kits screen ([2c7789e](https://github.com/AnthonyDry/trkr/commit/2c7789ea8ba2efc47e4ae5c30437c726f4ca8457))
* **output:** show scope, meters and limiter gain ([395d4f0](https://github.com/AnthonyDry/trkr/commit/395d4f013a0c1e8fd28dfd3bbbf02a771d7b104d))
* **pattern:** add the pattern screen ([dee35a9](https://github.com/AnthonyDry/trkr/commit/dee35a9f7fe3d9d881c6659597d9fb7cb694224a))
* **pattern:** edit track volume and pan ([a9612b0](https://github.com/AnthonyDry/trkr/commit/a9612b0f73c75f2067105d1387a42d2378c23932))
* **song:** save songs as .trkr files ([fb120a6](https://github.com/AnthonyDry/trkr/commit/fb120a6139a82257db8748eed07d1e9142a95538))
* **song:** show settings and clearer pattern adds ([078fda9](https://github.com/AnthonyDry/trkr/commit/078fda95afad22899a20a26a7de2b657d35afbd2))
* **tui:** add a loading screen and the trkr logo ([f0eb096](https://github.com/AnthonyDry/trkr/commit/f0eb09691d20d039cdf6c0f0e51b9a1c5213c5ba))
* **tui:** give every screen the same navigation ([1f74e8b](https://github.com/AnthonyDry/trkr/commit/1f74e8b5129570da45d48171a8b736d91e0db512))
* **tui:** outline the area that has the keys ([45a98b1](https://github.com/AnthonyDry/trkr/commit/45a98b1f71cb639cd03d9ba5ad5a8ca17a657d8d))


### Bug Fixes

* **audio:** load the worklet on windows ([070bfb2](https://github.com/AnthonyDry/trkr/commit/070bfb235709dca2f14119426f20305e68f9da90))
* **cli:** exit quietly when the output pipe closes ([5d7f642](https://github.com/AnthonyDry/trkr/commit/5d7f642b552ab8cdae76709e9701e5e99ba00e2d))
* **cli:** open examples by name in the tracker ([bda20ec](https://github.com/AnthonyDry/trkr/commit/bda20ec4498f0b612c0dae2ce6f54e51dbf28fe2))
* **pattern:** clear notes without moving the track ([d34cbf1](https://github.com/AnthonyDry/trkr/commit/d34cbf11925a1b73dc10d9da5841af2641ab40b7))
* **pattern:** clear one column, show beats clearly ([bad2e2f](https://github.com/AnthonyDry/trkr/commit/bad2e2f0374a15aad0a0c27d9cac4cd8f167fd81))
* **pattern:** use the last chosen instrument ([1227799](https://github.com/AnthonyDry/trkr/commit/1227799a500eb60cdf35d41ea9d36057abaccad9))
* publish to npm as termtrkr ([5532879](https://github.com/AnthonyDry/trkr/commit/55328797a798b9b697f112d728d1c9d25fb5bdb1))
* retry saving while windows holds the file ([f25a06d](https://github.com/AnthonyDry/trkr/commit/f25a06d88da8b4ce12b5d5b622c9d8b65fd53e3c))
* **tui:** keep backslashes in windows paths ([f581d8c](https://github.com/AnthonyDry/trkr/commit/f581d8cae9febab72f2f733d3be7632e1a52595f))


### Build

* require node 24 or newer ([94b3455](https://github.com/AnthonyDry/trkr/commit/94b3455aa3e47ff04e33301312656c6b92e5a672))

## [0.2.0](https://github.com/AnthonyDry/trkr/compare/v0.1.0...v0.2.0) (2026-12-19)


### ⚠ BREAKING CHANGES

* trkr now needs Node.js 24 or newer.

### Build

* require node 24 or newer ([94b3455](https://github.com/AnthonyDry/trkr/commit/94b3455aa3e47ff04e33301312656c6b92e5a672))

## 0.1.0 (2026-12-19)

The first release.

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
- trkr needs Node.js 22 or newer, as its audio library does. On Node 20
  the webaudio output could not open.
- `trkr examples | head -1` and other early-closing pipes end quietly
  instead of crashing with an EPIPE stack trace.
- Saving on Windows no longer fails with "permission denied" when a
  virus scanner, sync client or other program has the song open for a
  moment: trkr tries again for about a second.
