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
edit. Instruments are built-in synths (pulse, wave, noise, FM), WAV samples
and drum kits. Songs export to WAV.

<!-- Screen recording goes here. -->

## Install

```sh
npx termtrkr
```

That opens the tracker with a new song. New to trackers? Start with
[Your first song](docs/first-song.md), a ten-minute walk through a short
loop with drums, bass and a melody. You need Node.js 24 or newer and
a terminal at least 70×14. A truecolor terminal looks best; trkr falls back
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

trkr comes with four songs to open, play and take apart, each with a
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
| Delete / Backspace | in the instrument, volume or effect column: clear just that column |
| Delete / Backspace on a note | clear the whole cell; the notes below stay where they are |
| Enter | play from this row, looping the pattern |
| F9 / F10 | mute / solo the track |
| ↑ from row 00 | go up to the track's `vol` and `pan` lines, under the track headers. There ←→ change the value (by 4 or 8; Shift by 1), Enter types one (volume 00–40, pan L64–R63 or C), Tab moves to the next track, ↓ goes back to the grid |

### Instr, Kits, Song and Config

| Screen | Keys |
| --- | --- |
| Instr | Tab: slot list, then the SOUND, FILTER, EFFECTS and ENVELOPE boxes (Shift+Tab goes back). In the list ↑↓ slot (PgUp/PgDn 16), Enter edit. In a box ↑↓ setting (on into the next box), ←→ adjust (Shift for fine); TYPE includes kit, and KIT picks which. On the EFFECTS chips ←→ picks the effect to show and Enter switches it on or off. Anywhere: Z X C audition low/mid/high (Z–M on a kit), N new, Ctrl+D duplicate, Del delete |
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
2. **Filter**: off, low-pass, high-pass or band-pass. **Cutoff** (00–40)
   runs from 20 Hz to 20 kHz, **resonance** (00–40) adds a peak at the
   cutoff, and **filt env** (−40 to +40) lets the volume envelope move the
   cutoff up (or down) by as much as 8 octaves, for plucks and sweeps.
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

All of them are off in a new instrument, and in songs saved before they
existed. Kit instruments don't have effects. An instrument's `fxOff`
lists the effects switched off on their chips (`drive`, `crush`,
`chorus`, `delay`, `reverb`); it is left out when none are.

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

Version 1 songs had 4 tracks. They open with empty tracks 5 and 6 added,
and are saved as version 2.

In a cell, `note` is a MIDI note (60 is C-4), `-1` for note off, or
`null`. `inst` of `null` keeps the track's last instrument. `vol` runs
from 0 to 64 (hex 00–40). Any field of a cell can be `null`.

## Develop

```sh
npm install
npm run check    # typecheck, lint, unit and end-to-end tests
npm run build    # dist/cli.js
node dist/cli.js
```

## Licence

trkr is free software under the [GNU General Public License, version 3
or later](LICENSE) (GPL-3.0-or-later). You may use, change and share it,
but if you distribute trkr or a modified version, you must release the
source under the same licence. Changes are welcome back here as pull
requests.
