# src/core

The song model, its file format, and the only ways to change a song.
Nothing here imports from `engine/`, `audio/` or `tui/`, and nothing
touches a terminal or an audio device. `serialize.ts` uses Node's
`Buffer` for base64; that is the only Node API.

## Files

- `song.ts`: types (`Song`, `Pattern`, `Cell`, `Instrument` kinds,
  `SynthSettings` with the per-note effects (filter types include
  `ladder`; `cutoffEnv` is the filter's own envelope, missing = follow
  the volume envelope) and the tail effects chorus, delay, `delayRows`,
  feedback and reverb, `AnalogInstrument` with its three `AnalogOsc`s,
  noise, glide and the oscillator-3 LFO, `KitRef`, `DrumTweak`,
  `Sample`), constants
  (`SONG_FORMAT_VERSION = 2`, `TRACK_COUNT = 6`, `V1_TRACK_COUNT = 4`,
  `INSTRUMENT_SLOTS = 256`, `MAX_VOLUME = 0x40`, `NOTE_OFF = -1`, BPM and
  pan ranges), and `createEmptyCell/Pattern/Song()`.
  `PluginInstrument` (`kind: 'plugin'`: package, instrument type, params,
  opaque `state`, and the common volume, transpose and send settings).
  Use `isSynth(inst)` / `SynthInstrument` for "a built-in synth", not
  `kind !== 'kit'`; `hasSendSettings()` and `requiredPlugins(song)`.
- `serialize.ts`: `serializeSong()` and `parseSong()`. Validates every
  field and throws `SongFormatError` with the field path. Samples are
  base64 16-bit PCM. `upgrade()` pads version 1 songs to 6 tracks.
- `edits.ts`: `SongEdit` (plain data) and `applyEdit()`. The UI and the
  audio worker both apply the same edits to their own copies.
- `presets.ts`: `PRESETS`, a few ready-made sounds per synth kind (not
  kits), each a name (at most `MAX_NAME`), a line on it and settings over
  a new instrument of the kind (`undefined` removes one). `applyPreset()`
  replaces every setting but the name (and a sample's sample, root note
  and loop); `presetIndex()` finds the preset an instrument matches.
  Keep values on the steps the Instruments screen's sliders use;
  `test/presets.test.ts` checks it.
- `commands.ts`: `Command { edits, inverse, undoable, mergeKey? }`, the
  command builders (`setCell`, `setCells`, `setInstrument`, `loadSample`,
  `setSongInfo`, `setOrder`, `setOrderPattern`, `addPattern`,
  `setPatternInfo`, `setTrack` for mute and solo (not undoable),
  `setTrackMix` for volume, pan and ducking (undoable, merged per setting)) and
  `History` (undo, redo, merge, `seal()`).
- `instruments.ts`: instrument kinds, `createInstrument()` (keeps the
  envelope and synth settings when switching kind; a new analog or
  super gets a filter unless the old instrument had a filter),
  `createKitInstrument()`, `createPluginInstrument()` (keeps volume,
  transpose and sends), `ANALOG_WAVES`,
  `WAVE_PRESETS`, `firstFreeSlot()`, `patternsUsing()`, and
  `instrumentProblem()`, the per-kind validation `parseSong()` uses.
- `notes.ts`: `noteName()` (60 -> `C-4`), `parseNote()`, `noteFrequency()`.
- `demo.ts`: `createStarterSong()` (a new song: the presets and 808 kit
  listed in `STARTER_INSTRUMENTS`, in slots 01–0C) and `createDemoSong()`
  (for `trkr render`, the tests and `test/songs/demo.json`; it keeps its
  own four pulse instruments so the golden files stay put). Screen tests
  that count slots use `fourInstrumentSong()` from `test/helpers.ts`.
  `docs/first-song.md` names starter slots, so change both together.

## Rules

- A cell's `note` is MIDI 0–127, `NOTE_OFF` (-1), or `null` for empty.
  `inst: null` keeps the track's last instrument.
- `pattern.rows.length === pattern.length`, and each row has
  `TRACK_COUNT` cells. `setPatternInfo()` keeps this when length changes.
- Only `applyEdit()` mutates a song. New kinds of change get a new
  `SongEdit` variant, not ad hoc mutation in the UI.
- `History.undo()` applies `inverse` last to first. Order inverse edits so
  each sits at the same index as the edit it undoes (see `addPattern()`).
- `mergeKey` is only for commands whose edits replace the whole target,
  so the newest command's edits stand for the run.
- Builders copy their inputs (`structuredClone` or spreads), so later UI
  changes can't reach into history.

## Adding an instrument setting

1. Add an optional field to `SynthSettings` (all synth kinds) or to one
   instrument interface in `song.ts`. Optional means old files stay valid
   and no version bump is needed. Write down its default in a comment.
2. Validate it in `instrumentProblem()` with its `range()` helper.
3. If every synth kind should keep it when switching kind, add it to
   `COMMON_SETTINGS` in `instruments.ts`. That list also lets
   `instrumentProblem()` accept it when it's missing.
4. Use it in the engine (`src/engine/voices/`) and add a control in
   `src/tui/screens/instrument-params.ts`.
5. Tests: `test/instruments-core.test.ts`, `test/serialize.test.ts`.

## Adding a song-format field

- Optional, with a default when missing: add it to the type, validate it
  in `parseSong()`, set the default in `createEmptySong()`. No bump.
- Required or a change in meaning: bump `SONG_FORMAT_VERSION`, accept the
  old version in `parseSong()`, and convert in `upgrade()`. Test opening
  an old file. Update the README "Song format" section.
- If the UI can change it, add a `SongEdit` variant (or extend
  `setSongInfo`/`SongInfo`) and a command builder with its inverse.
