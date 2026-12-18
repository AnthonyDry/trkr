# test

Vitest 3. `vitest.config.ts` runs `test/**/*.test.ts` except
`e2e.test.ts`, which has its own config (`vitest.e2e.config.ts`).
Run one file with `npx vitest run test/<file>.test.ts`.

## Shared helpers

- `app-harness.ts`: `harness(options)` builds an `App` with `MemoryFiles`
  (in-memory read/write/remove), a `FakePlayer` (records `edits`,
  `previews`, `plays`, `loads`, `stops`), a fake clock (`advance(ms)`)
  and the default config. `type(app, raw)` feeds raw terminal bytes
  through `InputParser`. `screenText(app, w=92, h=34)` and `statusBar(app)`
  read the frame. `flush()` lets pending saves and exports finish.
  `engineStatus(fields)` builds a worker status for `app.onStatus()`.
  `KEYS` holds common escape sequences.
- `helpers.ts`: `SQUARE`, `songWithSquare()`, `peak()`, `rms()`,
  `channel()`, `firstDifference()` (fast equality for long renders), and
  a WAV parser for checking output.
- `fixtures/mockups/*.json`: every cell (char, fg, bg, bold) of the design
  mockups for pattern-edit, pattern-play, instruments, kits, song, config.
- `songs/demo.json`: `createDemoSong()` saved as a version 1 file.
- `golden/demo.json`: frame count, peak and RMS of the demo render.
- `examples.ts`: builds the songs in `examples/` (`EXAMPLES`), with a
  small text format for pattern rows (`lines()`), drum step grids
  (`hits()`) and held effects (`hold()`). `examples.test.ts` checks the
  files match, that each plays cleanly with every track heard, and that
  together they use every instrument kind, kit, pattern command and
  instrument effect.

## Test files

- Core: `song`, `serialize`, `edits`, `commands`, `song-commands`,
  `blocks` (setCells), `instruments-core`, `notes`, `config`.
- Engine: `engine`, `sequencer`, `effects`, `envelope`, `voices`, `pulse`,
  `kits`, `demo` (demo song file and golden render).
- Audio: `host` (EngineHost with a fake sink, including the status's
  output picture, peaks and limiter gain), `player` (status fields pass
  through), `sinks`, `ring`, `outputs` (pipe commands), `wav`,
  `wav-decode`, `export`.
- UI units: `input`, `layouts`, `screen`, `terminal` (also the session,
  splash handover and startup order through `main()`), `splash` (logo
  and splash drawing), `themes`, `help`, `output-view` (braille scope,
  meters, limiter readout, peak hold).
- Instrument effects end to end (engine, validation, screen rows):
  `instrument-fx` (per-note: drive, filter, crush, decimate) and `sends`
  (chorus, delay, reverb: echo timing, tails, previews, screen rows).
- UI through the harness: `pattern`, `instruments-screen`, `kits-screen`,
  `song-screen`, `config-screen`, `file-screen`, `files` (save, open,
  autosave), `navigation` (Tab, ↑↓ and screen switching), `track-mix`
  (the Pattern screen's vol and pan lines).
- Whole flows: `first-song` (follows `docs/first-song.md`),
  `song-done-when` (write, save, reopen and export a full song; export
  matches live playback), `cli` (including `examples`, `example`,
  `docs`, and example names for `play` and `render`).
- Shipped files: `example-docs` (every guide exists; each example's
  guide names its instruments and patterns, and every row it quotes in
  a `rows <pattern> <track>` block matches the song), `package` (`npm
  pack --dry-run` includes the examples and guides, and no src/ or test/).
- `mockups`: screens compared cell by cell with the fixtures.
- `e2e`: builds bundles with tsup into `node_modules/.cache/trkr-e2e`
  and runs them with real audio paths. Slow; part of `npm run check`.

## Rules

- Every code change gets unit tests. Bug fixes get a test that fails
  without the fix.
- Drive the UI as a user would: `type(app, ...)` with raw keys, then
  assert on `app.song`, `player`, `files` or the screen text. Don't reach
  into private fields when a key can do it.
- Never touch the real config or home folder. The harness uses
  `/home/me` paths in memory.
- Keep tests deterministic: use the harness clock, not real time.
- Restore module state you change (`setKeyLayout('qwerty')` in
  `afterEach`, as `layouts.test.ts` does).
- Don't leave scratch or debug test files here.

## Mockup tests

`mockups.test.ts` draws each screen at the fixture's size and compares
every cell, ignoring the hint area of the status bar. Where a screen
differs from its mockup on purpose, an allowance function
(`INSTRUMENT_DIFFERENCES`, `KIT_DIFFERENCES`, `SONG_DIFFERENCES`, ...)
lists the cells, with a comment above it saying why. Add to an allowance
only for an intended change, and document it there.

## The tutorial test

`first-song.test.ts` follows `docs/first-song.md` step by step. Change
one, change the other in the same commit. The same goes for an example
song and its guide in `docs/examples/`: `example-docs.test.ts` fails when
a quoted row no longer matches. A new example needs an entry in
`EXAMPLE_SONGS` (`src/resources.ts`), a builder in `examples.ts` and a
guide.

## Demo and golden files

After changing an example song in `examples.ts`:
`UPDATE_EXAMPLES=1 npx vitest run test/examples.test.ts` rewrites the
files in `examples/`. A new feature should show up in one of them; the
coverage tests there list what they must use.

After an intended change to the demo song or the engine's sound:
`UPDATE_GOLDEN=1 npx vitest run test/demo.test.ts`. That rewrites both
files, and writes the song as version 2 (`test/serialize.test.ts` also
covers opening version 1 songs).
