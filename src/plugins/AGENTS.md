# src/plugins

The plugin system: installing plugins with npm, loading them at startup,
and the API they use. Plugins themselves live in `plugins/*` (see
`plugins/AGENTS.md`).

A plugin is an npm package with a `"trkr"` field in its package.json
(`{ "api": 1, "main": "dist/index.js", "contributes": { ... } }`). trkr
installs it with `npm install --prefix <pluginsDir()>`, so the plugins
folder is a private npm project whose dependencies are the plugins.

## Files

- `api.ts`: the public API, `PLUGIN_API_VERSION`, `TrkrPlugin`,
  `PluginHost`, `PatternTool` and its params. Plain data types that
  depend only on `core/song`. `plugins/api` publishes this file as
  `@termtrkr/plugin-api`, and tsconfig `paths` points that name here.
- `paths.ts`: `pluginsDir()`: `$XDG_DATA_HOME/trkr/plugins`, or
  `%LOCALAPPDATA%\trkr\plugins` on Windows.
- `manifest.ts`: `parseManifest()` reads the `"trkr"` field and refuses
  another API version, saying which side to update. `PluginError` is
  what `main()` prints without a stack trace.
- `install.ts`: `resolveSpec()` (`tools` -> `@termtrkr/plugin-tools`;
  scoped names, `trkr-plugin-*`, folders and .tgz pass through),
  `npmRunner()` (npm.cmd through the shell on Windows, every argument
  quoted) and `PluginStore` (add, remove, list, update). `add()` removes
  a package again if it isn't a plugin this trkr can load.
- `cli.ts`: `trkr plugin add|remove|list|update`; asks before a
  non-official package unless `--yes`.
- `registry.ts`: `PluginRegistry`, what the loaded plugins registered.
  `hostFor(plugin)` checks each contribution as it is registered.
- `loader.ts`: `loadPlugins(dir)` imports each plugin (by file URL) and
  calls `activate()`. A plugin that fails is rolled back and becomes a
  line in `errors`; it never stops trkr.
- `run.ts`: `runPatternTool()` gives a tool a copy of the target cells,
  checks the result (`cellProblem()`) and turns the changed cells into
  one `setCells()` command.

## Where plugins hook in

- Startup: `runTracker()` in `src/main.ts` calls `Deps.loadPlugins` (a
  "loading plugins…" splash step) and passes the registry to `App` as
  `options.plugins`. Tests leave `loadPlugins` out, so they never load the
  user's plugins. `play`, `render` and the other commands don't load
  plugins.
- Pattern tools: Ctrl+T on Pattern sends `{ type: 'tools', target }`;
  App opens `ToolsOverlay` (`src/tui/tools-overlay.ts`), which has the
  keys until Esc, and runs the tool with `runPatternTool()`.

## Adding a plugin hook

1. Add the types to `api.ts` and a `register...()` to `PluginHost`. A new
   hook that old plugins don't use doesn't need a new API version; a
   change that breaks existing plugins does (bump `PLUGIN_API_VERSION`).
2. Check what plugins pass in `PluginRegistry.hostFor()`, so a bad
   contribution fails at load time.
3. Plugins never get the song, the player or the UI. Give them copies
   and turn what they return into a `Command`, so undo and the audio
   worker work as for any edit.
4. Add the contribution to `contributes` in `parseManifest()` and
   `describeContributions()` in `cli.ts`, so `trkr plugin list` shows it.
5. Hooks that run on the audio worker (instruments, effects) must load
   in both the worker and `exportSong()`, so export still matches
   playback. None exist yet; see issue #23 and #16.
