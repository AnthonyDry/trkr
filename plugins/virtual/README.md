# @termtrkr/plugin-virtual

Virtual instruments for trkr: VST3, CLAP and Audio Unit synths, played
from the pattern, in live playback and in WAV export. Users install it
with `trkr plugin add virtual` and read `trkr docs virtual`
([docs/virtual.md](docs/virtual.md)). This file is for working on it.

## Layout

- `src/`: the plugin, plain JavaScript with no dependencies. `index.js`
  registers the Virtual type and its picker catalog, `audio.js` makes
  the sound (a worker and a helper process per track, see "How it
  works"), `catalog.js` scans and caches synths, `pipe.js` talks to one
  helper, `live-editor.js` routes editor requests to a playing AU, and
  `helper.js` finds the helper.
- `helper/`: `trkr-plughost`, the Rust program that hosts the synths.
- `bin/<platform>-<arch>/`: prebuilt helpers. Not in git; the release
  workflow builds one per platform in `HELPER_TARGETS` (`src/helper.js`)
  and publishes them all in this package.
- `scripts/`: building the helper, release checks and the silent
  native smoke tests.
- `docs/virtual.md`: the user guide, `trkr docs virtual`.

## Try it from the repository

With Rust installed (and `libxcb1-dev` on Linux):

```sh
npm run build
npm run helper --workspace plugins/virtual   # builds bin/<this platform>/
XDG_CONFIG_HOME=$(mktemp -d) XDG_DATA_HOME=$(mktemp -d) sh -c '
  node dist/cli.js plugin add ./plugins/virtual --yes
  node dist/cli.js --backend none'
```

`TRKR_PLUGHOST` (an absolute path) overrides the prebuilt helper, for
example with a debug build in `helper/target/debug/`.

Songs saved by the early `@termtrkr/plugin-vst` build open with Virtual.
Remove that build with `trkr plugin remove vst` before installing this.

## Discovery details

`VST3_PATH` and `CLAP_PATH` add search directories. For isolated testing,
set `TRKR_VST3_PATH` or `TRKR_CLAP_PATH` or both to absolute bundle paths.
On macOS, `TRKR_AU_ID` selects one registered instrument by ID. Setting
any of these three overrides limits discovery to the specified instruments.

On macOS the helper also queries AudioToolbox for registered Music Devices
(`aumu`). Each instrument is opened in a separate process with a five-second
timeout. Only synchronous components accepting planar stereo float output
are supported. Songs identify the component by subtype and manufacturer
as hexadecimal FourCCs, e.g. `au:aumu:6d73796e:6170706c` for Apple AUMIDISynth.
The helper sends MIDI on channel 1 and renders bus 0 directly into memory.
Some instruments need a preset or samples to produce the intended sound.

The cache is `trkr/virtual/instruments.json` under the trkr data root.
Press R to refresh an older cache after installing synths or upgrading the helper.
Scan on each new machine before playing songs that depend on it.

## Run the silent tests

From the repo root with Node 24+, Rust and the repo's npm dependencies
installed, build the helper and the [Clack](https://github.com/prokopyl/clack)
PolySynth example. The commands below are for macOS.

```sh
npm run build
cargo build --locked --manifest-path plugins/virtual/helper/Cargo.toml
cargo build --locked --manifest-path plugins/virtual/helper/Cargo.toml --example fault
scratch=$(mktemp -d)
git clone https://github.com/prokopyl/clack.git "$scratch/clack"
git -C "$scratch/clack" checkout 27ca28391b57a61bad4bb5099288a7bf9247350d
cargo build --manifest-path "$scratch/clack/Cargo.toml" -p clack-plugin-polysynth
synth="$scratch/clack/target/debug/libclack_plugin_polysynth.dylib"
git clone https://github.com/HelgeSverre/rust-vst3-host.git "$scratch/vst3"
git -C "$scratch/vst3" checkout 1f47ed1dcbaf38556b4d57719b99b0cf39704ec2
(
  cd "$scratch/vst3"
  cargo build --locked -p vst3-host-testplug
  PROFILE=debug bash scripts/bundle-test-plugin.sh
)
vst="$scratch/vst3/test_plugins/TestSynth.vst3"
node plugins/virtual/scripts/smoke.js "$synth" "$scratch/demo" --vst3 "$vst" --au
```

The smoke test installs the plugin in a temporary trkr data directory,
renders a three-row song, measures both channels and checks that a missing
helper, missing synth or mismatched ID gives one warning and silence.
It then drives two tracks through the real audio worker with a silent
clock sink. A stand-in helper exits or hangs on one track. The test checks
that the other track keeps playing and the next note recovers.
The VST3 fixture exercises two separate synth classes, waveform changes
and mixed-format playback. The macOS `--au` test checks
Apple AUMIDISynth discovery, gain changes, release and playback alongside
CLAP. Omit `--au` on other systems. Both format flags are optional.
The optional output directory keeps `polysynth.trkr` and `polysynth.wav`.
On Linux the example library ends in `.so`. On Windows look for
`clack_plugin_polysynth.dll`.

To render the saved song again in a scratch installation, continue in the
same shell.

```sh
(
  export XDG_CONFIG_HOME="$scratch/config" XDG_DATA_HOME="$scratch/data"
  export TRKR_PLUGHOST="$PWD/plugins/virtual/helper/target/debug/trkr-plughost"
  export TRKR_VST3_PATH="$vst" TRKR_CLAP_PATH="$synth" TRKR_CLAP_ID=org.rust-audio.clack.polysynth
  node dist/cli.js plugin add ./plugins/virtual --yes
  node dist/cli.js "$scratch/demo/polysynth.trkr" --backend none
  node dist/cli.js play "$scratch/demo/polysynth.trkr" --backend none --once
  node dist/cli.js render "$scratch/demo/polysynth.trkr" "$scratch/again.wav"
)
```

Only load native code you trust. The helper runs with your account's
permissions. A song can name a synth ID but cannot choose an executable
or a library path. For a direct test without scanning, set both
`TRKR_CLAP_PATH` and `TRKR_CLAP_ID` as above. Otherwise unset both
variables to use discovery and cached IDs.

```json
{
  "kind": "plugin",
  "name": "PolySynth",
  "plugin": "@termtrkr/plugin-virtual",
  "instrument": "virtual",
  "params": { "id": "org.rust-audio.clack.polysynth" }
}
```

The former `clap` instrument ID remains an alias for Virtual. VST3 uses
`params.id` of the form `vst3:<32 hexadecimal class ID digits>`. The helper
loads that exact class from the locally cached path using `vst3-host`
with its device backend disabled. No VST3 SDK is needed. On Linux the
host library requires the XCB development package.

## Test native windows on macOS

With the test synth built above, this opt-in build opens and automatically
closes Apple AUSampler and the VST3 fixture, then checks the restored
sound in memory. Rebuild normally afterwards to keep windows open.

```sh
CFLAGS=-DTRKR_EDITOR_SMOKE cargo build --manifest-path plugins/virtual/helper/Cargo.toml --locked --bins
node plugins/virtual/scripts/editor-smoke.js "$vst"
node plugins/virtual/scripts/live-editor-smoke.js
cargo build --manifest-path plugins/virtual/helper/Cargo.toml --locked --bins
```

The live check drives a silent worker with two AUSampler slots, lowers
one slot's gain while its note is held and checks that the other slot's
level stays steady. Only the test build performs the gain change.

## How it works

The editor helper takes `--edit`. It returns `TRKS`, a little-endian
32-bit byte count and up to 32 MiB of state. This is the CLAP state
stream, VST3 component and controller state, or AU ClassInfo as a binary
property list. The song stores it as base64. Both editor and audio helpers
read `TRKR_STATE_SIZE` raw bytes from stdin before any block requests.
Each track starts a fresh instance when the saved sound changes.

Each used track gets a Node worker and a Rust process. Live playback
also reserves a separate instance for previews. The audio worker starts
them on song load and keeps the sink filled with silence during setup.
Each helper has three seconds to answer a warm-up request. Opening a new
song or closing the player shuts the helpers down.

For live AUs the main thread hosts the editor and a rendering thread
handles audio. File descriptors 3 and 4 carry editor requests and state
replies separately from the audio stream. The UI asks the audio worker
for the selected slot and synth ID over a process-local BroadcastChannel.

On a crash or after a live block times out (16 ms for AU, 8 ms otherwise), the
plugin silences the affected note and starts a replacement for the next
note. A second failure silences that track until the song is reopened.
Adding a track or switching synth IDs on a track may start a note late
while its helper loads.
Offline renders allow ten seconds per block and use trkr's normal
plugin error handling.

The worker handles asynchronous pipes while the synchronous
voice waits on a shared buffer. The sample rate is the helper's first
argument. Each request covers one engine block or part of one, up to
4096 frames. All numbers are little-endian.

| Direction | Bytes |
| --- | --- |
| stdin | Frame count (u16), action (u8, 0 continue, 1 start, 2 release, 3 start with settings), MIDI key (u8), tuning in semitones (f32) |
| stdout | ASCII `TRK1` or `SLP1` (sleep), frame count (u32), then all left samples followed by all right samples (f32) |

Action 3 appends a count (u8) and up to eight pairs of plugin parameter
ID (u32) and value (u8, 0–100). A slot keeps values under keys like
`p1`. The helper maps them to the synth's range on note-on.
Note events start at frame zero. A new note sends an explicit note-off for
the old key. CLAP also resets the instance. AU uses MIDI pitch bend with
an assumed two-semitone range and sleeps after 250 ms of silent release.
CLAP can signal sleep. For VST3, processing continues through release
until silence covers the reported tail and at least a quarter second.
Infinite tails run until the voice is replaced or stopped. Mono is copied
to both channels. VST3 pitch uses tuning note expression with a one-octave
range or MIDI pitch bend assuming two semitones. Support and range vary
by synth. trkr handles
track mixing and effects. Closing stdin ends processing.

## Limits

- CLAP notes on input port 0, no audio inputs,
  one mono or stereo output. VST3 requires note input and a mono or
  stereo main output. No transport sync or asynchronous AU initialization.
  Native editors are macOS-only. CLAP requires both GUI and state
  extensions. Plugins can still depend on external sample files.
- Pipe waits are synchronous and add up across tracks. A busy system or
  a demanding instrument can cause dropouts. The silent test measures
  engine underruns only.
- The smoke tests are opt-in and use real native examples. Normal
  tracker builds and tests need neither Rust nor a CLAP installation;
  CI builds the helper on each platform and checks that the packed
  plugin finds and runs it.
