# trkr

```
 t e r m
██████████  ███████▄   ███  ▄██▀  ███████▄
   ████     ███   ███  ███▄██▀    ███   ███
   ████     ███████▀   █████▄     ███████▀
   ████     ███  ▀██▄  ███ ▀██▄   ███  ▀██▄
   ████     ███   ███  ███   ███  ███   ███


C-4 01 40 ...  E-4 02 .. 304  G-4 03 .. ...
```

A 6-track, keyboard-first music tracker for the terminal. You write notes
in patterns, chain the patterns into a song, and play it live while you
edit. Instruments are built-in synths (pulse, wave, noise, FM, a
three-oscillator analog mono synth, and super, a detuned-stack synth for
fat basses), WAV samples and drum kits. Songs export to WAV.

<!-- Screen recording goes here. -->

## Install

```sh
npx termtrkr
```

That opens the tracker with a new song. New to trackers? Start with
[Your first song](docs/first-song.md), a ten-minute walk through a short
loop with drums, bass and a melody. You need Node.js 24 or newer and
a terminal at least 70×34. A truecolor terminal looks best; trkr falls back
to 256 colours by itself.

To keep it installed:

```sh
npm install -g termtrkr
```

The npm package is `termtrkr`, and the command it installs is `trkr`.

Releases and their notes are on
[GitHub](https://github.com/AnthonyDry/trkr/releases) and in
[CHANGELOG.md](CHANGELOG.md). `npx termtrkr@latest` picks up a new version.

## Use

```sh
trkr [song.trkr]                 # open the tracker
trkr play song.trkr [--once]     # play a song without the editor
trkr render song.trkr out.wav    # render a song to a WAV file
trkr examples                    # list the example songs
trkr example chip-quest          # open one in the tracker
trkr docs [name]                 # list the guides, or read one
trkr devices                     # list audio outputs
trkr plugin add tools            # install a plugin (see "Plugins")
```

The tracker, `play` and `render` also take an example's name: `trkr
chip-quest`, `trkr play acid-909`. A file of that name comes first.

Sound goes through `node-web-audio-api`. If that can't start, trkr pipes
audio into `sox` or, on Linux, `aplay`. `--backend webaudio|sox|aplay|none`
picks one (`none` runs without sound), and `--device <name>` picks an
output.

Settings are kept in `~/.config/trkr/config.json`, or under
`$XDG_CONFIG_HOME`. Change them on the Config screen (F5).

### Example songs

trkr comes with five songs to open, play and take apart, each with a
guide that walks through how it is made. `trkr example <name>` opens one
as a new song (Ctrl+S asks where to keep it), and `trkr docs <name>`
shows its guide. Each loops, so `trkr play` keeps going until you stop
it; add `--once` to hear the ending.

| Song | Shows |
| --- | --- |
| [`chip-quest`](docs/examples/chip-quest.md) | Pulse leads and arpeggios, a triangle wave bass, short noise ticks through a high-pass filter and the Chip kit, using every pattern command: arpeggio, slides, slide to note, vibrato, volume slides and snare-roll retriggers. |
| [`808-nights`](docs/examples/808-nights.md) | An FM bass and bell, an organ pad with chorus and reverb that fades in and out with volume slides, a filtered pluck with delay, and the 808 kit with hat rolls and open hats choked by closed ones. |
| [`acid-909`](docs/examples/acid-909.md) | A 303-style line on a driven, resonant low-pass with accents and slides, chord stabs through delay and reverb, a band-pass noise riser, a bitcrushed zap and the 909 kit. |
| [`dusty-tape`](docs/examples/dusty-tape.md) | A plucked-string sample with bitcrush and decimate, a driven sine bass, FM tines with chorus, delay and vibrato, the Lo-fi Dust kit, and a tape stop at the end. |
| [`analog-drive`](docs/examples/analog-drive.md) | The three-oscillator analog instrument throughout: a plucky octave bass on the ladder filter and its own envelope, a lead that glides with an LFO vibrato, a pad of fifths with a slow filter sweep, a laser from a self-oscillating filter, and the 808 kit. |

```sh
trkr example 808-nights
trkr docs 808-nights
```

## Keys

Press `?` on any screen to see its keys. The
[tutorial](docs/first-song.md) shows them in use.

Every screen works the same way: `Tab` moves between its areas (on the
Pattern screen, between tracks), `↑` and `↓` move inside the area, `←`
and `→` change what's selected, and `Enter` acts on it.

### Everywhere

| Key | Does |
| --- | --- |
| F1–F5 | go to a screen: Pattern, Instr, Kits, Song, Config |
| F6 | the File screen, behind the ◆ File badge (also Ctrl+P from Pattern) |
| Ctrl+N / Ctrl+P | next / previous screen (handy where F-keys need fn) |
| Tab / Shift+Tab | next / previous area of the screen |
| Space | play the song from the current pattern, or stop |
| Esc | stop |
| Ctrl+S / Ctrl+O | save / open |
| Ctrl+E | export WAV (with a stem for each track that plays, if set on Config) |
| Ctrl+Z / Ctrl+Y | undo / redo |
| Ctrl+F | follow the playhead |
| Ctrl+Q | quit (press twice to quit without saving) |
| ? | help |

### File

If your terminal keeps Ctrl+Q, Ctrl+S or Ctrl+O for itself, use the File
screen instead: the **◆ File** badge at the top left, reached with F6, or
Ctrl+P from the Pattern screen. Its entries are New song, Open, Save,
Save as, Export WAV, Save and exit, and Quit. ↑↓ and Enter pick one, or
press its blue letter: N, O, S, A, E, X or Q. New song and Quit ask for a
second Enter if there are unsaved changes. Esc goes back to Pattern.

### Pattern

Notes go in as in FastTracker 2: the bottom two rows of letters are a
piano. On US QWERTY, Z S X D C V G B H N J M play C to B in the current
octave, and Q 2 W 3 E R 5 T 6 Y 7 U I 9 O 0 P play the next octave and a
bit more. Swedish QWERTY, AZERTY and Dvorak use the same key positions;
pick yours on the Config screen.

| Key | Does |
| --- | --- |
| piano keys | enter a note with the current instrument |
| 1 (§ on Swedish, & on AZERTY) | note off |
| 0–9, A–F | type into the instrument, volume and effect columns |
| + − (or * /) | octave up / down |
| [ ] (or < >) | previous / next instrument for the next notes; on a note, that note's too |
| Ctrl+↑ / Ctrl+↓ | edit step: rows to move after each note |
| arrows, PgUp, PgDn, Home, End | move |
| Tab / Shift+Tab | next / previous track |
| Alt+← / Alt+→ | previous / next pattern in the song (Option+←→ on a Mac) |
| Shift+arrows | select a block |
| Ctrl+C / Ctrl+X / Ctrl+V | copy / cut / paste the block (or the cell) |
| Alt+↑ / Alt+↓ | transpose the block a semitone |
| Ctrl+T | pattern tools from plugins, on the block (or the whole track). See "Plugins" |
| Delete / Backspace | in the instrument, volume or effect column: clear just that column |
| Delete / Backspace on a note | clear the whole cell; the notes below stay where they are |
| Enter | play from this row, looping the pattern |
| F9 / F10 | mute / solo the track |
| ↑ from row 00 | go up to the track's `duck`, `pan` and `vol` lines, under the track headers. There ←→ change the value (by 4 or 8; Shift by 1), Enter types one (volume 00–40, pan L64–R63 or C), Tab moves to the next track, ↓ goes back to the grid |
| on the `duck` line | 1–6 picks the track this one ducks under (its own number, 0 or Delete turns it off), ←→ the depth, `[` `]` the release in rows, Enter types all three (`1 20 4`). See "Sidechain ducking" |

### Instr, Kits, Song and Config

| Screen | Keys |
| --- | --- |
| Instr | Tab: slot list, then the INSTRUMENT (type, name and preset), SOUND, OSCILLATORS (analog only), FILTER, EFFECTS and ENVELOPE boxes, or INSTRUMENT and KIT on a kit (Shift+Tab goes back). In the list ↑↓ slot (PgUp/PgDn 16), Enter edit. In a box ↑↓ setting (on into the next box), ←→ adjust (Shift for fine); TYPE includes kit, and KIT picks which. With the experimental Virtual type selected (`trkr plugin add virtual`), Enter opens the synth picker, Tab filters by format, / searches and R rescans. NAME takes up to 10 characters. On PRESET ←→ picks a ready-made sound for the type (see [Presets](#presets)). On the EFFECTS chips ←→ picks the effect to show and Enter switches it on or off. Anywhere: Z X C audition low/mid/high (Z–M on a kit), N new, Ctrl+D duplicate, Del delete |
| Kits | Tab: kit list or drums. In the list ↑↓ kit; in the drums ↑↓ drum, ←→ adjust, Shift+←→ pitch, volume, pan or choke. Z–M audition, Enter use kit (a synth in the slot is kept: the kit goes in the next free slot) |
| Song | ↑↓ order, A or Ins add (repeat the pattern), D add a copy to change, Enter on `+ add a new pattern` adds an empty one, Del remove, + − pattern, L loop, Enter play here; Tab to the SONG and PATTERN boxes, where ↑↓ picks a setting, ←→ changes it (Shift: by 10 BPM or a bar of rows) and Enter types it; T B S N R type tempo, rows a beat, song name, pattern name and rows from anywhere |
| Config | Tab next box, ↑↓ setting, ←→ change, Enter apply or edit, Esc back |

## Effects

The effect column holds a command and a two-digit hex value. Each row is
split into ticks (6 by default); slides move on every tick after the first.
A value of `00` repeats the last value that command had on the track.

| Effect | Does |
| --- | --- |
| `0xy` | arpeggio: plays the note, then +x, then +y semitones, a tick each |
| `1xx` | slide up xx/16 semitone a tick |
| `2xx` | slide down xx/16 semitone a tick |
| `3xx` | slide to the row's note at xx/16 semitone a tick, without restarting it |
| `4xy` | vibrato: speed x, depth y eighths of a semitone |
| `Axy` | volume slide: up x or down y a tick |
| `Rxy` | retrigger every y ticks; x changes the volume each time, as in FastTracker 2 (1–5 down by 1 to 16, 6 ×⅔, 7 ×½, 9–D up by 1 to 16, E ×1.5, F ×2) |

## Presets

Every type but kit has a few ready-made sounds. On the Instruments
screen, go to **PRESET** (beside NAME) and press ←→ to step through
them; the bottom line says what each one is. A preset sets every setting
of the instrument, so it sounds the same whatever you had before, and a
run of ←→ undoes in one step. An instrument still called by its type or
a preset's name takes the new preset's name; a name you typed stays. A
sample keeps its WAV, root note and loop: its presets set the envelope
and effects. PRESET shows `custom` once you change a setting.

| Type | Presets |
| --- | --- |
| pulse | square, thin lead, chip bass, arp pluck, kick blip, soft pad |
| wave | sine sub, organ, soft lead, wave bass, glass |
| noise | hi-hat, snare, crash, metal, wind |
| fm | e-piano, bell, fm bass, brass, mallet, clang |
| super | fat bass, supersaw, reese, warm pad, fat square |
| analog | mono bass, acid, mono lead, wobble, brass |
| sample | one-shot, chop, pad, lo-fi, echo |

A new song starts with twelve of them in slots 01–0C, so there is
something to play at once: 01 square, 02 thin lead, 03 chip bass,
04 the 808 kit, 05 arp pluck, 06 e-piano, 07 organ, 08 supersaw,
09 fat bass, 0A acid, 0B warm pad and 0C bell.

## Analog instruments

The analog type is a mono synth in the style of the classic
three-oscillator analog synths. Its OSCILLATORS box has a row per
oscillator:

- **Wave**: triangle, shark (a sharktooth, between triangle and saw),
  saw, ramp (a falling saw), square, wide (a 25% pulse) or narrow (10%).
- **Pitch** (−24 to +24) in semitones from the note, and **fine** (−50 to
  +50) in cents. A few cents between two saws makes them beat and sound
  thick; +07 or +12 stacks a fifth or an octave.
- **Level** (00–40) in the mix; 00 turns the oscillator off.

The SOUND box adds **glide** (00–40), which slides each note up or down
from the one before on the same track (up to about a second; 00 jumps),
and **noise** (00–40), white noise mixed in with the oscillators.

The **LFO** row turns oscillator 3 into a low-frequency oscillator. It
leaves the mix and runs at **rate** (00–40, 0.1 Hz to 20 Hz), in
oscillator 3's wave, bending the **pitch** (up to an octave each way, for
vibrato or trills) and moving the **cutoff** (up to 4 octaves each way,
for wobbles). Oscillator 3's pitch, fine and level do nothing while it
is the LFO, so they are dimmed.

A new analog instrument comes with the ladder filter, opened on each
note by its own envelope (see below). The mix of all three oscillators
and noise runs hot into the filter, as on the hardware.

## Super instruments

The `super` type is a subtractive synth built for fat basses and leads:
start with a bright, buzzy stack of detuned oscillators, then carve it
with the filter. Its SOUND box has:

- **Shape** (00–40) morphs the waveform: sine at 00 (`sin`), triangle at
  10 (`tri`), saw at 20 (`saw`), square at 30 (`sqr`), and a pulse that
  narrows to a thin, nasal one at 40 (`pls`). Values in between blend
  the two neighbours.
- **Unison** (1–7) stacks that many copies of the oscillator.
- **Spread** (00–40) tunes the copies apart, up to ±50 cents for the
  outermost two. They drift in and out of phase, which is what makes a
  stack sound thick and moving rather than just loud.
- **Sub** (00–40) adds a sine an octave below, for weight under the
  stack that holds up on small speakers.

A new super instrument starts as a ready-made bass: a saw stack of 3
with a sub, and a low-pass filter that its own envelope (FILT, see
below) opens on each note and closes over a quarter of a second. For
more bite, raise **resonance**, add **drive** or try the ladder filter;
for a pluck, shorten FILT's decay.

## Instrument effects

Every synth and sample instrument has a FILTER box and an EFFECTS box on
the Instruments screen, between SOUND and ENVELOPE; Tab jumps from box to
box. EFFECTS has a chip per effect: DRIVE, CRUSH (bitcrush and
decimate), CHORUS, DELAY and REVERB. A chip is lit while you hear that
effect. On the chips, ←→ picks which effect's settings show below them,
and Enter switches it on or off. Off keeps its settings, so switching it
back on brings back the same sound; switching on an effect at 00 starts
it at a useful amount. The effects run in this order on each note:

1. **Drive** (00–40), before the filter: pushes the sound into a soft
   clipper for grit and warmth. **Tone** (00–40) darkens the clipped
   sound with a low-pass, from 400 Hz at 00; at 40 it is open.
2. **Filter**: off, low-pass, high-pass, band-pass or ladder 24dB.
   **Cutoff** (00–40) runs from 20 Hz to 20 kHz, **resonance** (00–40)
   adds a peak at the cutoff, and **filt env** (−40 to +40) lets an
   envelope move the cutoff up (or down) by as much as 8 octaves, for
   plucks and sweeps. The ladder is a 4-pole low-pass, steeper and
   warmer than the others, in the style of the classic analog synths;
   loud sounds growl through it, and at resonance 40 it rings on its own
   at the cutoff, as a sine you can play.

   The envelope is the volume envelope until you change the FILT values
   in the ENVELOPE box (they are dimmed until then). Then the filter has
   its own: a fast decay over a held note gives the classic plucky bass.
3. The volume envelope.
4. **Bitcrush** (0–F), after the envelope: fewer bits as it rises, down to
   1 bit at F.
5. **Decimate** (0–F): holds each sample longer, up to 32 samples at F,
   for a lo-fi, aliased sound. **Mix** (00–40) on the CRUSH chip blends
   the clean sound back in with bitcrush and decimate; at 40, the
   default, you hear only the crushed sound.

Then three effects with tails, which keep ringing after the note ends.
They run on everything the instrument plays, after the track's volume
and pan:

6. **Chorus** (00–40): mixes in a slowly swept copy of the sound, a
   little different on each side, for width and shimmer. **Rate**
   (01–40) is how fast it sweeps, in tenths of a hertz (08, 0.8 Hz, by
   default), and **depth** (00–28) how far (10 by default; higher
   wobbles the pitch more).
7. **Delay** (00–40) sets how loud the echoes are. **Dly rows** (01–10)
   is the time between echoes in rows, so it follows the tempo; 03 is a
   dotted eighth at 4 rows a beat. **Feedback** (00–40) is how much of
   each echo comes back; even at 40 they die away. **Ping-pong**
   (←→ turns it on or off) bounces the echoes left, right, left.
8. **Reverb** (00–40) sends the sound to a reverb, a big room shared by
   the whole song. **Tone** (00–40) darkens what this instrument sends,
   from 400 Hz at 00; at 40, the default, it is open.

All of them are off in a new instrument (but for an analog or super
one's filter), and in songs saved before they existed. Kit instruments
don't have effects. An instrument's `fxOff` lists the effects switched
off on their chips (`drive`, `crush`, `chorus`, `delay`, `reverb`); it is
left out when none are.

## Sidechain ducking

A track can duck: get quieter while another track sounds, and swell back
after. Put it on a pad or bass under the kick and the mix "pumps" in time
with the beat, or duck a pad under a lead to make room for it.

It is the `duck` line under the track headers on the Pattern screen. To
make the pad on track 2 pump with the kick on track 1:

1. Go to row 00, press ↑ to reach the `duck` line, and Tab to track 2.
2. Press `1`: track 2 now ducks under track 1, at depth 20. The line
   shows `◂1 20 r4`.
3. ←→ sets the **depth** (00–40). At 40 the pad all but vanishes on each
   kick; at 20 it dips by half.
4. `[` and `]` set the **release** (1–10 rows): how long it takes to come
   back up. 4 rows is one beat at 4 rows a beat, and it follows the tempo.
5. Press Space. The bar beside the setting shows the pad dipping.

Enter types all three at once (`1 20 4`, or `off`). The track's own
number, `0` or Delete turns ducking off.

The duck follows the other track's sound, not just its notes: a soft kick
(a low volume column) ducks less than a loud one, and a long note holds
the duck down. It listens before mute and solo, so a muted track still
ducks the others. Put a kick on a spare track and mute it, and you get
the pump without hearing that kick. Stems keep their ducking too. The
ducked track's chorus, delay and reverb tails aren't ducked, only the
notes themselves.

## Plugins

Plugins add features that not everyone needs, so the main download stays
small. They are npm packages, installed into trkr's own folder:
`~/.local/share/trkr/plugins` (or under `$XDG_DATA_HOME`), or
`%LOCALAPPDATA%\trkr\plugins` on Windows. Installing needs `npm`.

```sh
trkr plugin add tools            # an official plugin, by its short name
trkr plugin add ./my-plugin      # a folder or .tgz, while writing one
trkr plugin list                 # official plugins, installed or not, and what each adds
trkr plugin remove tools
trkr plugin update               # update every plugin
```

Official plugins are published as `@termtrkr/plugin-<name>`. Anything
else asks first, since a plugin runs code on your computer (`--yes`
skips the question). Plugins load when trkr starts; one that fails to
load is skipped with a message.

### Pattern tools

On the Pattern screen, Ctrl+T opens the tools on the selected block, or
on the whole current track when nothing is selected. ↑↓ pick a tool, Tab
goes to its settings (←→ change them, Shift+←→ in bigger steps), Enter
runs it and Esc closes. A tool's changes undo in one step with Ctrl+Z,
and each tool remembers its settings until trkr quits.

`trkr plugin add tools` installs these:

| Tool | Does |
| --- | --- |
| Euclid | spreads hits evenly over the steps (3 over 8 is the tresillo), repeated down the block; uses each track's first note, or C-4 |
| Arpeggiate | fills the empty rows after each note with the notes of a chord on it (major, minor, maj7, min7, power, octave), up, down or up-down |
| Humanize | moves each note's volume up or down at random, by up to the amount; the same seed gives the same result |
| Reverse | reverses the rows of each track in the block |

### Instrument plugins

A plugin can also add instrument types. They appear on the Instr
screen's TYPE row after the built-in kinds. Their settings show in the
SOUND box, beside volume and transpose, and they get the chorus, delay
and reverb sends. trkr adds the volume column, track volume, pan (as
balance, for stereo instruments) and ducking, as for any instrument.
Exports sound the same as playback.

A song that uses an instrument plugin you don't have still opens and
plays: those instruments stay silent, keep their settings, and trkr says
what to install. `trkr play` and `trkr render` load instrument plugins
too.

Plugins can ship guides. `trkr docs` lists them after the built-in
ones, `trkr docs <name>` reads one, and the ? help shows which you have
(`trkr docs tools` for the pattern tools).

To write a plugin, see `plugins/AGENTS.md` in the repository.

### Virtual instruments

```sh
trkr plugin add virtual
trkr docs virtual                # the guide
```

Virtual plays the synths you already have: VST3 and CLAP on macOS,
Linux and Windows, and Audio Units on macOS (Apple Silicon Macs, x64
Linux and Windows). It is experimental. On
Instr, set TYPE to **Virtual** and press Enter to pick a synth (/
searches, Tab filters by format, R rescans). On macOS, Enter on **Open
plugin editor** in SOUND opens the synth's own window; with an Audio
Unit looping, you hear changes as you make them. Ctrl+S saves the
synth's state in the song. The synth runs in a separate helper program
that the plugin brings with it, so trkr itself stays small.

## Song format

A song is one JSON file, samples included, so it can be shared as is.
trkr saves songs as `.trkr` (autosaves as `.autosave.trkr`) and adds
`.trkr` to a name typed without it. It opens a song whatever its
extension, and a song saved as `.json` keeps that name.

```jsonc
{
  "version": 2,
  "name": "demo",
  "bpm": 125,                // 32–300
  "rowsPerBeat": 4,
  "ticksPerRow": 6,
  "tracks": [{ "name": "1", "volume": 64, "pan": 0, "mute": false, "solo": false }, …],   // 6 tracks
  "order": [0, 0, 1],        // patterns in playing order
  "loop": [0, 2],            // order entries to loop, or null
  "patterns": [
    {
      "name": "intro",
      "length": 64,          // 1–256 rows
      "rows": [
        // one cell per track
        [{ "note": 60, "inst": 1, "vol": 48, "fx": { "cmd": "4", "arg": 68 } }, …],
        …
      ]
    }
  ],
  "instruments": [null, { "kind": "pulse", "name": "lead", … }, …],   // 256 slots, 00–FF
  "samples": [{ "name": "kick.wav", "rate": 44100, "data": "<base64 16-bit PCM>" }]
}
```

A track can also have `duckFrom` (the track it ducks under, 0–5 for
tracks 1–6), `duckDepth` (0–64, hex 00–40) and `duckRelease` (rows,
1–16). They are left out when a track doesn't duck.

Version 1 songs had 4 tracks. They open with empty tracks 5 and 6 added,
and are saved as version 2.

An instrument from a plugin has `"kind": "plugin"`, the package in
`plugin`, the instrument type in `instrument`, its settings in `params`
(numbers or text) and, for some plugins, an opaque `state` string. It
also has the volume, transpose and send settings of other instruments.

In a cell, `note` is a MIDI note (60 is C-4), `-1` for note off, or
`null`. `inst` of `null` keeps the track's last instrument. `vol` runs
from 0 to 64 (hex 00–40). Any field of a cell can be `null`.

## Develop

```sh
npm install
npm run check    # typecheck, lint, unit and end-to-end tests
npm run build    # dist/cli.js
node dist/cli.js
npm run build:plugins            # build the plugins in plugins/*
node dist/cli.js plugin add ./plugins/tools
```

## Licence

trkr is free software under the [GNU General Public License, version 3
or later](LICENSE) (GPL-3.0-or-later). You may use, change and share it,
but if you distribute trkr or a modified version, you must release the
source under the same licence. Changes are welcome back here as pull
requests.
