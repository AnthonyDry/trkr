# src/tui

The terminal UI. `App` and the screens draw into a `CellBuffer` and take
parsed `Key`s; only `terminal.ts` touches the real terminal. That is why
the whole UI can be tested with `test/app-harness.ts`.

## Files

- `app.ts`: `App`. Owns the song, `History`, the screens and the OUTPUT
  meters' `peakHold`, updated in `onStatus()`. Global keys
  in `handleKey()`, action handlers (`perform`, `performInstruments`,
  `performSong`), `execute()` (history + `player.edit()`), status-bar
  prompts (`ask()`), save/open/export, autosave in `tick()`, tab bar and
  status bar in `draw()`. `SCREENS` and `SCREEN_RING` define screen order.
- `screens/pattern.ts`: `PatternScreen`: grid, cursor, note/hex/effect
  entry, selection, copy/paste, transpose, playhead, and the `vol`, `pan`
  and `duck` lines under the track headers (`mix`, `MIX_LINES`,
  `handleMixKey()`, `handleDuckKey()`), which change song-wide track
  settings with `setTrackMix()`. The duck line's bar shows each track's
  duck gain from the status (`ducks`). `gridLayout()` picks
  how many tracks fit (at least `MIN_VISIBLE_TRACKS` = 4, scrolling sideways).
- `screens/instruments.ts`: `InstrumentsScreen`: slot list and edit box.
  Plugin instrument types (from the registry) follow the built-in kinds
  on the TYPE row. A plugin instrument has INSTRUMENT, SOUND (its params,
  volume, transpose) and EFFECTS (chorus, delay, reverb); when its plugin
  isn't loaded, a PLUGIN box says what to install and nothing is
  editable.
  Every slot starts with an INSTRUMENT box (section `inst`: TYPE, then
  NAME and PRESET on one row, or two when narrow; the title says how
  many patterns use it. It stands in for the info line other screens
  have, which saves the rows). ←→ on PRESET calls `pickPreset()`, which
  applies the next of `PRESETS[kind]` (`src/core/presets.ts`) with one
  merged command; `presetIndex()` says which preset the sound still
  matches, and `lastPreset` remembers the last one per slot for when
  it matches none (`custom`). A synth or sample then gets
  a stacked box per section (`EDIT_SECTIONS`:
  SOUND, OSCILLATORS (analog only), FILTER, EFFECTS, ENVELOPE, whose
  header has the VOL and FILT envelopes (`flt.<stage>` fields; the
  first change copies the volume envelope into `cutoffEnv`), and MOD on
  FM; `sections()`), which Tab steps
  through after the list; ↑↓ run through every field (`fields()`).
  `section` is the one holding `focus`, and its box gets the accent
  border (the graph box while the wave table is focused). A kit has a
  KIT box under INSTRUMENT, and an empty slot only INSTRUMENT. Names
  are at most `MAX_NAME` (10, `src/core/instruments.ts`) so they fit
  the list; a kit's default name is `kitInstrumentName()`. On short terminals the graph shrinks
  first, then the preview line and the graph's axis go; on tall ones it
  grows (to `MAX_GRAPH_ROWS`) and the ENVELOPE box pads down. The slot
  list runs to the same bottom row, with the selected slot kept near
  its middle. EFFECTS starts with a row of chips (focus `'fxtab'`), one
  per effect in `FX_NAMES`, lit while `fxOn()`; ←→ there sets `fxTab`
  and Enter calls `toggleFx()`. Below are only `fxTab`'s controls,
  padded to `FX_CONTROL_ROWS` so the box keeps its height, and a line
  on what the effect does.
- `screens/instrument-params.ts`: `Control`s per kind (`controlsFor()`,
  `oscRowsFor()` for the analog OSCILLATORS box, then
  `filterControlsFor()` and `fxControlsFor(inst, tab)` for those
  sections; `FX_TABS` holds each effect's chip, controls and line;
  `allControlsFor()` lists every control, on every tab),
  sliders, envelope values and graph.
- `screens/kits.ts`: `KitsScreen`: kit list, drum table, pads.
- `screens/song.ts`: `SongScreen`: order list, `+ add a new pattern`
  line, SONG and PATTERN boxes, arrangement view, OUTPUT box, pattern
  list. The right column drops what doesn't fit: the settings boxes
  first (unless they have the keys), then OUTPUT, then the arrangement
  shrinks; the pattern list gets what is left.
- `output-view.ts`: the OUTPUT display both screens draw (the Pattern
  sidebar with `outputSidebarLines()`, the Song box with
  `outputBoxRows()`): a 4-row braille oscilloscope of the final output
  (`brailleScope()`), L and R meters on the -36 to 0 dB scale of the
  track meters (`meterCells()`, `meterColour()`, `meterBar()`), the
  limiter readout (`limiterSegment()`), and `PeakHold`, the meters'
  peak-hold markers (held 1 s, then falling 24 dB/s). Its data comes
  from `EngineStatus` (`wave`, `peakLeft`, `peakRight`, `limiterGain`,
  see `src/audio/AGENTS.md`); App passes it as an `OutputView` (in
  `PatternView.output` for Pattern, as an argument to `SongScreen.draw()`).
- `screens/config.ts`: `ConfigScreen`: Audio, Display, Keyboard, Files &
  Export boxes, saved as they change. Talks to App through `ConfigHost`.
- `screens/file.ts`: `FileScreen`: new/open/save/save as/export/quit menu
  (`FILE_ENTRIES`), through `FileHost`.
- `help.ts`: the ? overlay. `GLOBAL` keys, `screenSection()` per screen,
  `EFFECT_HELP` on Pattern.
- `tools-overlay.ts`: `ToolsOverlay`, the pattern tools from plugins
  (Ctrl+T on Pattern, `{ type: 'tools', target }`). App holds it in
  `tools` and gives it every key until Esc; Enter returns the tool and
  its settings, which App runs with `runPatternTool()`
  (`src/plugins/run.ts`). Settings are kept per tool in App.
- `input.ts`: `InputParser`: raw bytes -> `Key` (xterm sequences, kitty
  protocol, Alt as ESC prefix or CSI modifier). `key()` builds a Key.
- `keymap.ts`: layouts (qwerty, swedish, azerty, dvorak) for piano and
  note-off keys; `octaveKey()`, `instrumentKey()`, `hexDigit()`. Module
  state set by `setKeyLayout()`.
- `theme.ts`: `NIGHT`, `DUSK`, `PAPER`; `theme` is the live palette that
  `applyTheme()` overwrites in place. `'256'` is Night, mapped to xterm
  colours by `renderDiff()`. `instrumentColour()`.
- `box.ts`: `drawBox()` and `boxColours(active)`; the box with the keys
  gets the accent border.
- `painter.ts`: `Painter` writes styled segments along one line.
- `screen.ts`: `CellBuffer`, `renderDiff()` (only changed cells), `xterm256()`.
- `terminal.ts`: `openSession()`: raw mode, alternate screen, kitty
  protocol detection, 30 fps redraws, the Escape timeout, for any `View`
  (the splash, then `App`); `show()` swaps the view without leaving the
  alternate screen. `runApp()` is a session with just the app.
  `processTerminal()`.
- `too-small.ts`: `drawTooSmall()`, what `App.draw()` shows below
  `MIN_WIDTH` × `App.minHeight`: the logo, a headline saying which way
  to resize (`tooSmallHeadline()`), a WINDOW SIZE box with a meter per
  size, the keys that still work and any app message (there is no status
  bar). The logo goes first when space is short, then the box.
- `splash.ts`: the loading screen. `drawSplash(buf, state)` is pure:
  logo, version, `TAGLINE` and a progress line, centred, with only the
  name and progress line when the logo doesn't fit. `Splash` is the view
  (`update()`, q / Ctrl+C / Ctrl+Q set `quit`).
- `logo.ts`: a spaced-out "t e r m" over the T (the logo reads as
  termtrkr, the npm name; `LOGO_ART_TOP` is where the art starts), then
  the logo as pixel letters on a grid twice as tall as the
  text rows, with a top-to-bottom gradient (accent2 to accent),
  scanlines and a drop shadow (chip), then a row of pattern cells. `LOGO` is plain text (all `LOGO_WIDTH` wide, no shadow),
  `pixelColour()` and `logoCell()` read theme colours at draw time, and
  `drawLogo()` paints two pixels per cell: the top as text colour, the
  bottom as background.

## Startup order

`tracker()` in `src/main.ts`, once it has a terminal:

1. Apply the default theme and open a session showing a `Splash`
   ("reading song…"), before anything is read.
2. Read the song ("loading config…" next), then load the config and
   apply its theme and colour mode before the next redraw.
3. Open the player ("starting audio (<backend, device>)…"), the slow part.
   An `AudioOutputError` shows "no audio: …" and the app starts without
   sound, as before.
4. "ready", wait out what is left of `Deps.splashMs` (250 ms; tests
   leave it out, which means 0), build the `App`, `session.show(app)`.

Every wait races `session.quit`: q or Ctrl+C on the splash closes the
session at once and returns 0; a player still opening is closed when it
opens. An error (a bad song file) closes the session before it is printed.

## Rules

- Screens don't call App or the player directly. `handleKey(key, act)`
  calls `act()` with an action (`command`, `play`, `preview`, `message`,
  `ask`, `seal`, ...) and returns whether it used the key.
- Song changes go through a command from `src/core/commands.ts` in a
  `{ type: 'command' }` action. Never assign to the song in a screen.
- Send `{ type: 'seal' }` when focus moves so merged slider changes end.
- Read colours from `theme` (imported as `T`) at draw time.
- Global keys (`App.handleKey()`) run before the screen's, except on Instr
  while a text field captures input (`capturesText`).
- Every screen has `hints()` (bottom bar, per area) and `statusChip()`.
- Keep the key scheme in the root AGENTS.md consistent on every screen.

## Adding a key to a screen

1. Handle it in the screen's `handleKey()`. Check modifiers explicitly
   (`!key.ctrl && !key.alt`); don't take a global key.
2. Add it to the screen's section in `help.ts`, and to `hints()` if it
   belongs in the bottom bar.
3. Update the README key tables.
4. Test through the harness: `type(app, ...)` with `KEYS` or raw escape
   sequences, then check `app.song`, `screenText()` or `statusBar()`.

## Adding a screen

First check that it needs to be a screen. Settings that belong to one
instrument go in the Instruments edit box: the effects (drive, filter,
bitcrush, decimate, chorus, delay and the reverb send) are per
instrument, and there is no FX or Mix screen on purpose.

File always stays first: the `◆ File` badge at the left of the tab bar
and the first stop of `SCREEN_RING`, and it keeps F6. Add a new screen
after Config in the tab bar and the ring, and give it F7 onwards.
Function keys map to the `SCREENS` index (`F<n>` -> index n-1, checked by
`/^f([1-6])$/` in `App.handleKey()`), and `drawTabBar()` numbers tabs the
same way while drawing `File` as the badge. So append the new screen after
`File` in `SCREENS`, then widen the regex and update the help and the
README. Construct the screen in the `App` constructor, dispatch keys
at the end of `handleKey()`, and draw it with its `hints()` and
`statusChip()` in `App.draw()`. Tests: a new `test/<name>-screen.test.ts`,
plus `test/navigation.test.ts` and `test/help.test.ts`.

## Adding an instrument control

Add a `Control` in `screens/instrument-params.ts` (use `slider()` for
numbers) and place it in `controlsFor()`, `filterControlsFor()` or an
effect's `pairs` in `FX_TABS`, by the section it belongs in. A new effect
gets a name in `FX_NAMES` (`src/core/song.ts`), its amounts in
`FX_AMOUNTS` and a start in `FX_START` (`src/core/instruments.ts`), and
a tab in `FX_TABS`. The core field comes first (see
`src/core/AGENTS.md`). Test in `test/instruments-screen.test.ts`.
