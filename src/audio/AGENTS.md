# src/audio

Live playback, output backends, WAV files and export. It uses `engine/`
to render and `core/` for the song; it never imports from `tui/`.

## Files

- `protocol.ts`: the message types. `ToEngine` (UI -> worker: `load`,
  `edit`, `play`, `stop`, `preview`, `kit`, `seek`, `close`), `FromEngine`
  (`ready`, `status`, `error`, `warning`), `EngineStatus`, `SinkConfig`, `WorkerData`,
  `STATUS_INTERVAL_MS` (33), `SCOPE_FRAMES` (512), `SCOPE_POINTS` (128)
  and `RING_PROCESSOR`. Besides `playing`, `position`, `levels` and
  `underruns`, `EngineStatus` carries the OUTPUT display's data, all taken
  from the final output after the master limiter: `wave` (the last
  `SCOPE_FRAMES` frames as mono (L+R)/2, cut down to `SCOPE_POINTS`
  points), `peakLeft` and `peakRight` (peaks since the last status) and
  `limiterGain` (the limiter's lowest gain since the last status, 1 when
  it did nothing).
- `player.ts`: `Player`, the UI thread's handle. `Player.open()` tries
  backends (`auto` = webaudio, sox, aplay), starts the worker, and turns
  method calls into messages. `sendKits()` renders kits on the UI thread
  before the edits that need them. `statusFrom()` copies a status
  message's fields one by one; a new `EngineStatus` field must be added
  there too. Throws `AudioOutputError`.
- `worker.ts`: the worker thread's entry (bundled as `dist/audio-worker.js`).
  Loops on `Atomics.wait` on a shared wake counter instead of timers, reads
  commands with `receiveMessageOnPort`, and calls `EngineHost`. Before
  that it loads `WorkerData.pluginAudio` with `loadPluginAudio()`.
- `plugin-audio.ts`: `loadPluginAudio()` imports plugins' audio modules
  and returns a `PluginAudioHost`, the engine's `PluginVoices`. It wraps
  each `PluginVoice`: adds transpose, writes at the engine's offset, and
  a module that throws goes silent with one warning (a `warning` message
  from the worker, the status bar in the App, stderr for the CLI).
- `host.ts`: `EngineHost`, the worker's logic without threads or timers,
  so it is testable. `handle(message)`, `pump()` fills the sink in
  `BLOCK_FRAMES` (128) blocks, `status()` reports the position heard (not
  just rendered), levels and underruns. Also plays preview notes
  (`PREVIEW_SECONDS`) over the song, through their own `Sends` so an
  instrument's chorus, delay and reverb tails ring on when auditioned
  (stop clears them). It runs its engine with
  `limit: false` and puts the master `Limiter` last, after the previews,
  so everything the speakers get is limited. After limiting, each block
  goes into a ring for the scope picture and updates the L/R peaks and the
  lowest limiter gain, which `status()` sends and resets. The picture is
  of rendered audio, a buffer's length ahead of what is heard; that is
  fine for a picture, unlike the position.
- `sinks.ts`: `Sink` and its implementations: `RingSink` (webaudio ring),
  `ClockSink` (no sound, paced by the clock: `--backend none`),
  `PipeSink` (writes 16-bit PCM to a child process).
- `ring.ts`: `RingBuffer` / `createRingBuffer()`, a lock-free SPSC ring of
  stereo frames in a `SharedArrayBuffer`.
- `ring-processor.ts`: the AudioWorklet processor (bundled as
  `dist/ring-processor.js`); it only copies frames out of the ring.
- `out-webaudio.ts`: lazy-loads `node-web-audio-api`, lists devices, opens
  an `AudioContext` with the ring worklet. Lazy so a broken native module
  can fall back to a pipe.
- `out-pipe.ts`: `pipeCommand()` for `sox` or `aplay`, `spawnFirst()`.
- `wav.ts`: `encodeWav()` (16 or 24-bit PCM) and `decodeWav()` (for loading
  samples), `WavFormatError`.
- `export.ts`: `exportSong()` renders with `SongRenderer` a second at a
  time, yielding between pieces. `plugins` is the main thread's
  `PluginAudioHost`, so plugin instruments export as they play. With stems it also writes `song-N.wav`
  (`stemPath()`) for each track in `playingTracks()`, the tracks that play
  a note in a pattern the order list uses, using `soloTrack()`.

## Rules

- The worker must never block on slow work: no kit rendering, no file I/O.
  Do heavy work on the UI thread and send the result (see the `kit` message).
- Every `SongEdit` the UI applies must also reach the worker via
  `Player.edit()`; App does this in `execute()` and undo/redo.
- Keep logic in `EngineHost`, not in `worker.ts`, so it stays testable
  with a fake sink (`test/host.test.ts`).
- Adding a status field: set it in `EngineHost.status()`, copy it in
  `statusFrom()` in `player.ts`, and add it to `engineStatus()` in
  `test/app-harness.ts`.
- Changing a message: update `protocol.ts`, `EngineHost.handle()`, the
  `Player` method, and `PlaybackControl` in `src/tui/app.ts` plus
  `FakePlayer` in `test/app-harness.ts` if the App uses it.
- The worker and worklet are separate bundles (`tsup.config.ts`).
  `Player` finds them next to `cli.js` by default.

## Adding a message to the worker

1. Add a variant to `ToEngine` (or `FromEngine`) in `protocol.ts`.
2. Handle it in `EngineHost.handle()`; add a `Player` method that sends it.
3. Test it in `test/host.test.ts`.

## Adding an output backend

Add the name to `BACKENDS` in `src/config.ts`, a branch in `Player.open()`
(and `backendsToTry()` if `auto` should try it), and a `Sink` if it
needs a new kind. Update the Config screen names (`BACKEND_NAMES` in
`src/tui/screens/config.ts`) and the README. Tests: `test/sinks.test.ts`,
`test/outputs.test.ts`.

## Adding an export option

Add it to `ExportOptions` here and to `FilesConfig` in `src/config.ts`
(with parsing and a default), pass it from `App.exportTo()`, and add a
Config screen setting. Test in `test/export.test.ts`.
