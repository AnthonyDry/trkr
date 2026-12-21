# plugins

Official trkr plugins, one npm workspace each, published separately as
`@termtrkr/<folder name>`. They don't ship in the `termtrkr` package;
users add them with `trkr plugin add <name>`. How trkr installs and
loads them is in `src/plugins/AGENTS.md`.

- `api/`: `@termtrkr/plugin-api`, the API types for plugin authors,
  built from `src/plugins/api.ts` (tsup with `dts`).
- `tools/`: `@termtrkr/plugin-tools`, pattern tools: Euclid, Arpeggiate,
  Humanize, Reverse. One file per tool in `src/`, tests in `test/`, the
  guide in `docs/tools.md`.
- `virtual/`: `@termtrkr/plugin-virtual`, VST3, CLAP and AU instruments.
  Plain JS in `src/`, plus `helper/`, a Rust program (`trkr-plughost`)
  that hosts the synths. The release workflow builds the helper for each
  platform in `HELPER_TARGETS` and publishes them in the package's
  `bin/`. CI builds it on Linux, macOS and Windows and runs it from a
  packed install. Its own README covers the layout, the helper protocol
  and the silent native smoke tests; `docs/virtual.md` is the user guide.

## Writing a plugin

A plugin's package.json names the API it targets and its entry module:

```json
{
  "name": "@termtrkr/plugin-example",
  "type": "module",
  "trkr": { "api": 1, "main": "dist/index.js", "contributes": { "patternTools": ["example"] } }
}
```

The entry module default-exports `{ activate(host) { ... } }` (or
exports `activate`), and registers what it adds:

```ts
import type { TrkrPlugin } from '@termtrkr/plugin-api';

const plugin: TrkrPlugin = {
  activate(host) {
    host.registerPatternTool({
      id: 'example',
      name: 'Example',
      description: 'One line for the tools overlay.',
      params: [{ kind: 'number', id: 'n', name: 'amount', min: 0, max: 16, default: 4 }],
      run: ({ cells, params }) => cells, // a block of the same shape
    });
  },
};
export default plugin;
```

Rules for pattern tools:

- `run()` gets `cells[row][track]`, a copy, and returns a block of the
  same shape. trkr rejects bad cells (notes outside 0–127 or -1,
  volumes above 40, unknown effects) and changes nothing.
- Same input, same output: no state between runs. Randomness takes a
  seed param (see `tools/src/humanize.ts`).
- Import from `@termtrkr/plugin-api` with `import type` only, so the
  built plugin has no runtime dependencies.

## Shipping a guide

List markdown guides in the manifest and add their folder to `files`:

```json
"files": ["dist", "docs"],
"trkr": { "contributes": { "docs": [{ "name": "example", "title": "One line for the list", "file": "docs/example.md" }] } }
```

`trkr docs` lists them under "From plugins", `trkr docs example` shows
one, `trkr plugin add` points to it and the ? help lists it. Names are
lowercase letters, digits and `-`; a name a built-in guide (or an earlier
plugin) has is skipped. Add a test that the guide names what the plugin
has, as `tools/test/docs.test.ts` and `virtual/test/package.test.ts` do.

## Writing an instrument plugin

An instrument plugin has two modules. `main` registers the type for the
Instr screen; `audio` makes the sound, in the audio worker and for
export, and must not touch the UI, files or timers. The manifest says
`"api": 2` and names both:

```json
"trkr": { "api": 2, "main": "dist/index.js", "audio": "dist/audio.js",
          "contributes": { "instruments": ["sine"] } }
```

```ts
// main: what the TYPE row shows (name up to 8 characters) and the params
host.registerInstrument({ id: 'sine', name: 'sine', description: '…', params: [...] });

// audio: default-exports a PluginAudio
const audio: PluginAudio = {
  createVoice(inst, ctx) {          // inst.instrument, inst.params, inst.state
    return { active, bend, noteOn(note) {}, noteOff() {}, render(left, right, frames) {} };
  },
};
```

- `ctx` has the sample rate, the track (-1 for a preview) and the slot.
- `render()` fills `left` and `right` from index 0. Report `active:
  false` once silent, so trkr stops calling it. Add `bend` (semitones,
  from slides and vibrato) to the note.
- Be deterministic: the same notes give the same samples, or exports
  differ from playback.
- trkr applies transpose, the volume column, track volume and pan, and
  the sends. A module that throws is switched off until trkr restarts.
- Optional `prepareLive({ sampleRate, tracks, warn })` runs in the playback
  worker before the song starts. It has five seconds to resolve. Track
  numbers are hints from the file. Edits can introduce other tracks or
  start setup during playback, so handle voices created during setup.
  Use `warn(message)` for recoverable failures. Release resources in
  `closeLive()` on song replacement or shutdown, even during setup.
- `test/fixtures/plugins/sine/` is a small complete example.

## Adding a plugin to this repo

1. `plugins/<name>/` with `package.json` (version `0.0.0`, `"files":
   ["dist"]`, `publishConfig.access: public`, the repo's licence), a
   `tsup.config.ts` building `src/index.ts` to `dist/index.js`, and a
   copy of `LICENSE`.
2. Tests in `plugins/<name>/test/*.test.ts`; `vitest.config.ts` picks
   them up. Check each tool with `PluginRegistry` and `runPatternTool()`
   from `src/plugins`, as `tools/test/tools.test.ts` does.
3. Add it to `OFFICIAL_PLUGINS` in `src/plugins/install.ts` (so
   `trkr plugin list` offers it), `release-please-config.json`,
   `.release-please-manifest.json` (`0.0.0`) and a `npm publish
   --workspace plugins/<name>` step in `.github/workflows/release.yml`.
   `test/package.test.ts` checks all four.
4. Try it: `npm run build:plugins`, then
   `XDG_CONFIG_HOME=$(mktemp -d) XDG_DATA_HOME=$(mktemp -d) node dist/cli.js plugin add ./plugins/<name>`
   (run the tracker with the same variables).
5. The package name must exist on npm with trusted publishing set up
   before the release workflow can publish it. The user does that.
