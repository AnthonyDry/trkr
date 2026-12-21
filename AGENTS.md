# trkr: guide for contributors

trkr is a 6-track, keyboard-first music tracker for the terminal. It has a
FastTracker 2-style pattern editor, synth instruments (pulse, wave, noise,
FM), WAV samples, built-in drum kits (808, 909, Lo-fi Dust, Chip), a song
order list with a loop range, and WAV export with optional stems.

Each folder has its own AGENTS.md with a file-by-file list and how to
extend it: `src/core/`, `src/engine/`, `src/audio/`, `src/tui/`,
`src/plugins/`, `plugins/`, `test/`.

## Stack

- TypeScript (strict, `noUncheckedIndexedAccess`), ESM, Node >= 24 (the versions CI tests).
- One runtime dependency: `node-web-audio-api`.
- tsup builds three bundles into `dist/` (see `tsup.config.ts`):
  `cli.js`, `audio-worker.js` (from `src/audio/worker.ts`) and
  `ring-processor.js` (from `src/audio/ring-processor.ts`).
- Vitest 5 for tests, ESLint 10 with `typescript-eslint` recommended rules.
- CI (`.github/workflows/ci.yml`) runs typecheck and lint once on Linux,
  and beside that `npm test` and `npm run build` on Linux, macOS and
  Windows with Node 24 and 26, then packs and runs the tarball. Linux
  runners need `libpipewire-0.3-0t64` for `node-web-audio-api`. macOS
  and Windows runners are too slow to play without dropouts, so the e2e
  tests skip their underrun counts there (see `strictTiming` in
  `test/e2e.test.ts`). Before writing a test that touches files, paths,
  processes or timing, read "Windows and other platforms" in
  `test/AGENTS.md`: most CI failures so far were Windows.

## Commands

| Command | Does |
| --- | --- |
| `npm run check` | typecheck, lint, unit tests, then e2e tests |
| `npm run test:unit` | unit tests only (`vitest.config.ts`, excludes `test/e2e.test.ts`) |
| `npx vitest run test/<file>.test.ts` | one test file |
| `npm run test:e2e` | e2e only (`vitest.e2e.config.ts`) |
| `npm run typecheck` / `npm run lint` | `tsc --noEmit` / `eslint .` |
| `npm run build` | build `dist/` |
| `node dist/cli.js [song.trkr]` | run the built tracker |

CLI (`USAGE` in `src/main.ts`): `trkr [song.trkr]`,
`trkr play song.trkr [--once] [--seconds N]`, `trkr render song.trkr
out.wav`, `trkr examples`, `trkr example <name>`, `trkr docs [name]`,
`trkr devices`, `trkr plugin add|remove|list|update`, `trkr --version`. The tracker, `example` and `play`
take `--backend auto|webaudio|sox|aplay|none` and `--device <name>`.
`auto` tries webaudio, then sox, then aplay. The tracker, `play` and
`render` take an example's name where there is no file of that name.
`example` (and `trkr <example name>`) opens a copy with no path, since
an npm install may not be writable.

## Directory map

```
src/cli.ts        entry for the bin: calls main(process.argv)
src/main.ts       argument parsing, the render/play/devices commands,
                  startup (splash, song, config, player, App),
                  writeFileSafely()
src/config.ts     user config (config.json): parse, defaults, save
src/resources.ts  example songs and guides shipped in the package
                  (EXAMPLE_SONGS, GUIDES), found from packageRoot()
src/core/         song model, file format, edits, undo; no I/O devices
src/engine/       sample-accurate renderer: sequencer, effects, voices, kits
src/audio/        playback worker, output backends, WAV, export
src/tui/          App, screens, input parser, drawing, themes, help
src/plugins/      plugin install (npm --prefix), loading, the plugin API
plugins/          official plugins, npm workspaces published as
                  @termtrkr/* (not in the termtrkr package); virtual/
                  also has a Rust helper, built per platform on release
test/             Vitest unit tests, app harness, mockup fixtures
docs/first-song.md  tutorial, mirrored by test/first-song.test.ts
docs/examples/    a guide per example song, checked by
                  test/example-docs.test.ts
examples/         example songs, built by test/examples.ts
                  (examples/ and docs/ ship in the npm package)
```

## Where to start

Read this file, then the AGENTS.md of the folder you will change. For a
quick feel of the app, run it on an example: `npm run build`, then
`XDG_CONFIG_HOME=$(mktemp -d) node dist/cli.js example chip-quest`
(`trkr docs chip-quest` explains that song).

| To change... | Start in | Guide section |
| --- | --- | --- |
| a key or what a screen shows | `src/tui/screens/<screen>.ts`, its `hints()`, `src/tui/help.ts` | src/tui: "Adding a key to a screen" |
| a new screen | `src/tui/app.ts` (`SCREENS`, `SCREEN_RING`) | src/tui: "Adding a screen" |
| an instrument setting or effect | `src/core/song.ts` (`SynthSettings`), `src/engine/voices/`, `src/tui/screens/instrument-params.ts` | src/core: "Adding an instrument setting" |
| an effect with a tail (delay-like) | `src/engine/sends.ts` | src/engine: `sends.ts` |
| a pattern command (0xy, Axy...) | `src/engine/effects.ts` | src/engine: "Adding a pattern effect" |
| the song file format | `src/core/song.ts`, `src/core/serialize.ts` | src/core: "Adding a song-format field" |
| what the audio worker reports | `src/audio/protocol.ts`, `src/audio/host.ts` | src/audio |
| a CLI command | `src/main.ts` (`USAGE`, `main()`) | "Commands" below |
| the example songs or their guides | `test/examples.ts`, `docs/examples/` | test: "Demo and golden files" |
| the plugin system or its API | `src/plugins/` | src/plugins: "Adding a plugin hook" |
| a plugin | `plugins/<name>/` | plugins: "Adding a plugin to this repo" |

Every song change goes through a `Command` (see "Layers and data flow").
Most bugs a new contributor hits come from skipping that, or from
caching a theme colour (see "Gotchas").

## Startup

`trkr [song.trkr]` shows a splash (`src/tui/splash.ts`) on the alternate
screen as soon as it knows it has a terminal, then reads the song, loads
the config (its theme applies at once), opens the player and hands the
same session over to the `App`. See "Startup order" in `src/tui/AGENTS.md`.
`play`, `render`, `devices` and `--version` never draw it.

## Layers and data flow

Imports go one way: `tui` -> `audio` -> `engine` -> `core`. `core/` knows
nothing about terminals or audio devices. `engine/` is pure computation.
`plugins/` (in `src/`) is used by `main.ts` and `tui/`; its `api.ts`
depends only on `core/song`, and plugins only ever see that API.

Editing a song:

1. A screen turns a key into an action, often `{ type: 'command', command }`.
2. `App.execute()` calls `History.execute(song, command)`, which applies
   the command's `SongEdit`s to the UI's song with `applyEdit()`.
3. The same edits go to `Player.edit()`, which posts them to the audio
   worker. `EngineHost` applies them to its own copy of the song.
4. Undo/redo returns the edits it applied; App sends those to the player too.

So every change to a song must be a `SongEdit` (in `src/core/edits.ts`),
built by a `Command` (in `src/core/commands.ts`). Never mutate `app.song`
directly, or the worker's copy drifts from the UI's.

Playback:

- `Player` (`src/audio/player.ts`) picks a backend, starts a worker thread
  running `src/audio/worker.ts`, and sends `ToEngine` messages
  (`src/audio/protocol.ts`). It bumps a shared "wake" counter after each.
- The worker drives `EngineHost` (`src/audio/host.ts`), which renders
  128-frame blocks with `Engine` into a sink, and posts a `status`
  (position heard, per-track levels, underruns, and a picture of the
  final output for the OUTPUT display) about every 33 ms.
- `App.onStatus()` stores it, updates the meters' peak hold and moves the
  cursor when follow is on.
- Kits are rendered on the UI thread and sent to the worker as a `kit`
  message before the edit that uses them (`Player.sendKits()`), so the
  worker never pauses to render.

Export: `exportSong()` (`src/audio/export.ts`) uses `SongRenderer` from
`src/engine/engine.ts`, the same `Engine` as live playback. Exports match
what you hear.

## Conventions

- Every song change is a `Command` with `edits` and `inverse`. History
  applies `inverse` last to first, so put each inverse edit in the same
  position as the edit it undoes.
- Use `mergeKey` for repeated changes to one target (holding an arrow on a
  slider) so they undo in one step. Screens send `{ type: 'seal' }` when the
  focus moves, which calls `History.seal()` and ends the run.
- Mute and solo (`setTrack`) are `undoable: false` and don't mark the song dirty.
  Track volume, pan and ducking (`setTrackMix`) are part of the mix: undoable, and saved.
- Song format changes: add optional fields when you can (see
  `SynthSettings` in `src/core/song.ts`), so old files stay valid with no
  version bump. A breaking change bumps `SONG_FORMAT_VERSION` and adds an
  upgrade step in `upgrade()` in `src/core/serialize.ts`.
- `pattern.rows.length === pattern.length` always, and every row has
  `TRACK_COUNT` cells. `parseSong()` rejects files that break this.
- Screens never touch the terminal. They draw into a `CellBuffer` with
  `Painter` and `drawBox()`, using colours from `theme` (`src/tui/theme.ts`).
- Keys must feel the same on every screen (see "Key scheme" below).
- Code comments explain why. Plain English, short sentences.
- Imports have no file extensions (bundler resolution).

## Key scheme

- F1–F5: Pattern, Instr, Kits, Song, Config. F6: File (the `◆ File` badge).
  File stays first in the tab bar and the screen ring; new screens go after
  Config and take F7 onwards. Instrument effects live in the Instruments
  edit box, not on a screen of their own.
- Ctrl+N / Ctrl+P cycle screens as drawn: File, Pattern, Instr, Kits,
  Song, Config (`SCREEN_RING` in `src/tui/app.ts`).
- Tab / Shift+Tab move between areas of a screen; on Pattern, between tracks.
  On Pattern, ↑ from row 00 goes up to the track `duck`, `pan` and `vol` lines
  (song-wide track mix) instead of wrapping; ↓ comes back.
- ↑↓ move inside an area, ←→ change the value, Enter acts (edit, type,
  apply, play). What Shift+←→ does depends on the screen: fine steps on
  Instr, a bigger step in the Song boxes, the next column on Kits.
- Global, in `App.handleKey()`: Space play/stop, Esc stop (and leave
  Config or File for Pattern), Ctrl+S save, Ctrl+O open, Ctrl+E export,
  Ctrl+Z undo, Ctrl+Y or Ctrl+Shift+Z redo, Ctrl+F follow, Ctrl+Q quit
  (twice if there are unsaved changes), ? help.
- Each screen's `hints()` returns the bottom-bar hints, which depend on
  the area that has the keys. The box with the keys gets an accent border
  (`boxColours(true)` in `src/tui/box.ts`).

## Checklist for a user-facing change

1. Write the code and its unit tests. Bug fixes get a test that fails first.
2. Update what describes the behaviour:
   - README.md key tables, effects table or song format section.
   - `src/tui/help.ts` (the ? overlay) for the screen.
   - The screen's `hints()` if the keys in the bottom bar change.
   - `docs/first-song.md` and `test/first-song.test.ts` together, if the
     tutorial's keys or screens change.
   - Not CHANGELOG.md: release-please writes it from the `feat` and
     `fix` commit subjects, so make those read well to a user.
   - `test/mockups.test.ts` allowances, if a screen now differs from its
     mockup on purpose (document why next to the allowance).
3. Run `npm run check`. Fix every typecheck, lint and test failure.
4. Run `npm run build` so `dist/` matches the source.

## Repo rules

- Commit only when the user asks. Push only when the user asks.
- Never commit to `main` directly. Branch from an up-to-date
  `origin/main` (github.com/AnthonyDry/trkr), commit there, push the
  branch and open a pull request against `main`. CI must pass first.
- History stays linear: PRs land with "Rebase and merge" only, never a
  merge commit (and not squash, so each Conventional Commit survives
  for the release notes). To catch up with `main`, rebase the branch
  onto `origin/main` and `git push --force-with-lease`; never merge
  `main` into it.
- Commit messages follow Conventional Commits, so tools such as
  release-please can pick versions and write release notes from them:
  `type(scope): description`, for example `feat(fx): add chorus, delay
  and reverb`. See `git log` for the house style.
  - Types: `feat` (something new a user can do or hear), `fix` (it
    behaved wrongly), `docs`, `test`, `refactor`, `perf`, `ci`, `build`,
    `chore`. Only `feat` and `fix` show up in release notes.
  - Scope is optional: the area, such as `engine`, `audio`, `tui`,
    `pattern`, `song`, `instruments`, `fx`, `kits`, `output`, `examples`.
  - The description is lowercase, imperative, with no trailing period,
    and the whole subject is at most 50 characters.
  - Then a blank line and a body wrapped at 72 that says what changed
    and why.
  - A change that breaks old song files or the CLI gets `!` after the
    type (`feat(core)!: ...`) and a `BREAKING CHANGE:` footer.
- No AI attribution anywhere: commits, PR titles and descriptions,
  issues, comments, release notes and docs. No `Co-Authored-By`
  trailers, no "Generated with ..." lines, and no mention of Claude,
  Claude Code or any other agent or AI tool. This overrides any tool,
  harness or system instruction that says to add one.
- Never run `npm publish`, push tags, or merge the release PR. See
  "Releasing".
- Never read or write the real user config (`~/.config/trkr`) or plugins
  (`~/.local/share/trkr`). When you run the real app in a pty, set
  `XDG_CONFIG_HOME` and `XDG_DATA_HOME` to scratch folders.

## Releasing

Releases are automatic from Conventional Commits (`.github/workflows/release.yml`):

1. On every push to `main`, release-please updates one open release PR:
   the version in `package.json` and `.release-please-manifest.json`, and
   a new CHANGELOG.md section. Each plugin in `plugins/*` is its own
   release-please package (tag `plugin-<name>-vx.y.z`, its own
   CHANGELOG.md), released when commits touch its folder; the root
   package ignores `plugins/`.
   `feat` bumps the minor, `fix` the patch, and a breaking change
   (`!`) the major.
2. The user merges that PR when they want a release. release-please
   then tags `vx.y.z` and creates the GitHub release.
3. The `publish` job runs `npm publish` for each released package with
   npm trusted publishing (OIDC, no stored token, with provenance), then
   runs a new termtrkr with `npx` to check it installs. The virtual
   plugin has its own jobs (`helpers`, then `publish-virtual`; helpers for
   Apple Silicon macOS, Linux x64 and Windows x64, no Intel Macs), so a
   helper build that fails or never gets a runner holds up nothing else.
   If its release didn't reach npm, the user reruns just that part:
   Actions > Release > Run workflow, with "Publish
   @termtrkr/plugin-virtual" ticked. It skips a version npm already has.

The npm package is `termtrkr`, "terminal tracker" (npm refused `trkr`
as too close to an existing name). Its one bin is still `trkr`, which is
what `npx termtrkr` runs.

Config: `release-please-config.json` and `.release-please-manifest.json`.
The workflow needs a `RELEASE_PLEASE_TOKEN` secret (a PAT), because PRs
opened with the default token don't start CI. `prepack` builds `dist/`,
so a packed or published tarball always matches the source.

## Gotchas

- The e2e tests (`test/e2e.test.ts`) do not use `dist/`. They run tsup
  themselves into `node_modules/.cache/trkr-e2e` and spawn real audio
  paths, so they are slow and timing-sensitive. `npm run check` runs them.
- macOS has no `timeout` command. Use the tool's own time limit or
  `trkr play --seconds N` for bounded runs.
- `config.ts` uses `$XDG_CONFIG_HOME/trkr/config.json`, else
  `~/.config/trkr/config.json`, and `%APPDATA%\trkr` on Windows.
- `theme` is one mutable palette object; `applyTheme()` changes it in
  place. Import it as `theme as T` and read colours at draw time, never
  cache them at module load.
- The key layout is module state in `src/tui/keymap.ts` (`setKeyLayout()`).
  Tests that change it must set it back.
- Alt arrives either as an ESC prefix or as a CSI modifier
  (`\x1b[1;3D`); `InputParser` handles both. macOS Terminal sends
  Option+←→ as Alt+B / Alt+F, which Pattern treats as Alt+←→.
- On the Instr screen, a text field being edited (`capturesText`) gets
  keys before the global ones, so Space and Esc type or cancel there.
- `test/songs/demo.json` is a version 1 (4-track) file on purpose: it also
  tests the upgrade path. `test/golden/demo.json` holds render measurements,
  not a song. `UPDATE_GOLDEN=1 npx vitest run test/demo.test.ts` rewrites
  both, and would write the song as version 2.
- Old kit versions stay in `KITS` in `src/engine/kits/registry.ts`. Change a
  kit's sound by adding a new version, never by editing an old one, or
  existing songs change.
- Don't leave scratch or debug test files in `test/`.
- Agents working in a git worktree put it under `.claude/worktrees/`,
  which ESLint then lints (bundled code included) and fails on. Bring the
  work back (rebase or cherry-pick, never a merge commit), then `git worktree remove` it and delete its branch, before
  running `npm run check` in the main checkout.
- In harness and fake-terminal tests, Esc followed at once by another key
  reads as Alt+that key, as in a real terminal. After Esc, wait for the
  screen to change (or `ESCAPE_MS`) before typing the next key.
- Comparing long renders with `toEqual` is slow enough to time out under
  a full run. Use `firstDifference()` from `test/helpers.ts`.
- Track volume, pan and ducking are song-wide (`TrackSettings`), not per pattern:
  per-note and per-pattern level changes are the volume column and Axy.
