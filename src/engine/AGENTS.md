# src/engine

The renderer. Pure computation over a `Song`: no threads, timers, files or
devices. It imports only from `src/core/`. One `Engine` renders both live
playback (via `src/audio/host.ts`) and export (via `SongRenderer`), so
exports match what you hear.

## Files

- `engine.ts`: `Engine.render(out, frames)` fills interleaved stereo and
  advances the sequencer; triggers rows on tick 0, runs effects every tick,
  mixes tracks with volume and pan (through `Sends` for instruments with
  chorus, delay or reverb), applies `MASTER_GAIN` (0.5) and the
  master `Limiter` (off with `limit: false`, which the live host uses).
  `takeLevels()` returns per-track peaks. `SongRenderer` and
  `renderSong()` render one pass of a song in blocks.
- `duck.ts`: sidechain ducking. `Ducker` follows a key track's level
  (fast attack, a straight-line release timed in rows by
  `duckReleaseFrames()`) and gives the ducked track's gain per frame.
  When any track ducks (`duckSource()` in `src/core/song.ts`),
  `Engine.mix()` takes `mixDucked()`: every track renders into its own
  buffers first, keys are measured before mute, solo and their own
  ducking, then each track is added with its gain. Songs without ducking
  take `mixDirect()`, unchanged, so their renders stay bit-identical.
  `takeDucks()` returns each track's lowest gain for the duck line.
- `limiter.ts`: `Limiter`, the master brickwall limiter at -1 dBFS
  (`LIMIT_CEILING`): stereo-linked, instant attack, 150 ms release, no
  delay, and NaN or infinite samples become silence. Every sample that
  reaches the speakers or a WAV goes through one.
- `sequencer.ts`: the clock. Tick boundaries come from whole tick counts,
  so nothing drifts. `Sequencer`, `songLengthTicks/Frames()`,
  `SongPosition { order, row }`, loop and pattern-loop handling.
- `effects.ts`: `TrackEffects`, the effect column per track (0, 1, 2, 3,
  4, A, R), with `00` recalling the last value per command.
  `EFFECT_NAMES` labels them in the pattern screen.
- `envelope.ts`: `EnvelopeGenerator`, a linear ADSR stepped per sample.
- `pan.ts`: `panGains()`, equal-power pan for -64..63, and
  `balanceGains()`, pan as balance for stereo voices (centre leaves both
  sides as they are).
- `voices/voice.ts`: the `Voice` interface (`noteOn`, `noteOff`,
  `render`, `bend`, `active`). A voice with `renderStereo` is stereo:
  the engine renders it into a second buffer (`TrackBuffers.voiceRight`)
  and pans it with `balanceGains()`. Built-in voices are mono, and their
  mixing code is unchanged.
- `voices/plugin.ts`: `PluginVoices` and `VoiceContext`, how the engine
  asks for a plugin instrument's voice without doing I/O itself.
  `src/audio/plugin-audio.ts` implements it; `EngineOptions.plugins`,
  `SongRenderer` and `renderSong()` take it. Without it, plugin
  instruments are silent.
- `voices/synth.ts`: `SynthVoice`, the base for synth kinds: envelope,
  volume, transpose, detune, vibrato, glide (`noteOn(note, from)`; the
  engine passes the track's last note while its voice still sounds) and
  the instrument's effects. Subclasses can set `cutoffShift` (octaves).
  Synths play at `SYNTH_LEVEL` (0.5, 6 dB down); `SampleVoice` overrides
  `level()` to keep a sample's recorded level. Subclasses implement
  `start()` and `oscillate()`.
- `voices/fx.ts`: `InstrumentFx`, the per-note effects chain: drive and a
  filter (a state-variable filter, or `LadderFilter`, a zero-delay
  4-pole ladder that self-oscillates at resonance 40), moved by the
  volume envelope or its own `cutoffEnv`, before the envelope; bitcrush
  and decimate after it. Also the functions that map
  on-screen values to Hz, Q, gain, bits and hold length.
- `sends.ts`: the effects with tails, which can't live in a voice
  because they ring on after the note. `Sends` keeps a stereo `Bus` per
  instrument slot that has chorus, delay or reverb (`hasTails()`):
  tracks playing it add into the bus after volume and pan instead of
  into the output, and `finish()` runs each bus (chorus, then a delay
  timed in rows by `delayFrames()`) and the one shared `Reverb`
  (Freeverb) into the output. Instruments without them never get a bus,
  so their sound is exactly as before. The live host has a second
  `Sends` for previews.
- `voices/pulse.ts`, `wave.ts`, `noise.ts`, `fm.ts`, `sample.ts`,
  `analog.ts`: one voice per instrument kind. `AnalogVoice` mixes three
  band-limited oscillators and seeded noise; with `lfo` on, oscillator
  3 is an LFO that bends the pitch and sets `cutoffShift`.
  `super.ts`: `SuperVoice`, a unison stack of up to 7 detuned
  oscillators morphing from sine through triangle, saw and square to a
  thin pulse, plus a sub sine an octave down.
- `voices/index.ts`: `createVoice()`, the kind -> voice switch; `plugin`
  goes to `PluginVoices` with the track and slot.
- `kits/drums.ts`: the 12 `DRUM_ROLES` in fixed order on notes C-1..B-1
  (`FIRST_DRUM_NOTE = 24`), `KitDefinition`, `STANDARD_MIX`, `drumSettings()`.
- `kits/synth.ts`: deterministic drum building blocks: seeded noise,
  `Biquad` filter, dropping sines, 808 metal squares, LFSR noise, `finish()`.
- `kits/kit808.ts`, `kit909.ts`, `lofi.ts`, `chip.ts`: the built-in kits.
- `kits/registry.ts`: `KITS`, `builtInKits()` (newest version of each),
  `findKit(id, version)`.
- `kits/bank.ts`: cache of rendered kits per sample rate.
- `kits/player.ts`: `KitPlayer`, up to `MAX_RINGING` (4) overlapping hits
  per track, with choke groups.

## Rules

- Keep it deterministic: no `Math.random()`, no wall-clock time. Noise is
  seeded. `test/demo.test.ts` compares a render against golden numbers.
- Count time in samples. Don't accumulate fractional samples-per-tick.
- One synth note per track: a new note replaces the voice, except under
  `3xx`, which slides the playing note. Kit hits ring over each other.
- Muted tracks keep rendering their voices, so unmuting stays in time.
- Missing optional instrument fields use their defaults (`?? MAX_VOLUME`,
  `?? 0`), because old songs don't have them.
- Never edit a released kit version: add a new version to `KITS`.

## Adding a pattern effect

1. Add a `case` in `TrackEffects.tick()` in `effects.ts`, and any state the
   effect needs (reset it in `noteStarted()` if it is per note). Return
   pitch through `bend`, volume through `volume`, restarts via `retrigger`.
2. Add its name to `EFFECT_NAMES` and document it in the header comment.
3. The pattern screen already accepts any `0-9`/`A-Z` command letter.
4. Update `EFFECT_HELP` in `src/tui/help.ts` and the README "Effects"
   table. The `feat` commit becomes the CHANGELOG line.
5. Tests in `test/effects.test.ts` (unit) and, if it changes the mix,
   `test/engine.test.ts`.

## Adding an instrument kind

Add the type in `src/core/song.ts` and `instruments.ts`, a voice class in
`voices/` (extend `SynthVoice` for pitched synths), a case in
`createVoice()`, and controls in `src/tui/screens/instrument-params.ts`.
Test it in `test/voices.test.ts`.

## Adding a kit

Write `kits/<name>.ts` exporting a `KitDefinition` with an `id`,
`version: 1` and 12 drums in `DRUM_ROLES` order (`standardDrums()` fills
in the standard mix). Add it to `KITS` in `registry.ts`. Test in
`test/kits.test.ts`.
