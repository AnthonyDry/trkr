# Your first song

This walks through a short loop with drums, a bass line and a melody. It
takes about ten minutes. The keys are for US QWERTY. On another layout,
use the keys in the same places, and press `?` at any time to see the
keys for your layout.

Start trkr with a name for the song:

```sh
npx termtrkr my-song.trkr
```

If the file doesn't exist yet, trkr makes it the first time you save.

## 1. Get to know the pattern

You start on the **Pattern** screen (F1). The grid has six tracks side
by side, and time runs downwards, one row at a time. If your terminal is
too narrow for all six, the grid shows four and scrolls sideways as the
cursor moves; a `▸` or `◂` beside its top edge says more tracks are that
way. This tutorial only needs tracks 1 to 4. Each track's cell
has four columns:

```
C-4 01 .. ...
│   │  │  └── effect
│   │  └───── volume, 00–40
│   └──────── instrument
└──────────── note
```

The line above the grid shows the pattern number (`PAT`), its length
(`LEN 40` is 64 rows in hex), the octave (`OCT`), the edit step (`STEP`)
and the instrument new notes get (`INST`).

New songs come with twelve instruments, all presets you can change:

| Slot | Instrument | Slot | Instrument |
| --- | --- | --- | --- |
| `01` | square (pulse lead) | `07` | organ (wave) |
| `02` | thin lead (pulse) | `08` | supersaw (super) |
| `03` | chip bass (pulse) | `09` | fat bass (super) |
| `04` | 808 kit (drums) | `0A` | acid (analog bass) |
| `05` | arp pluck (pulse) | `0B` | warm pad (super) |
| `06` | e-piano (FM) | `0C` | bell (FM) |

## 2. Play some notes

The bottom row of letters is a piano: `Z` is C, `S` is C♯, `X` is D, and
so on up to `M` for B. The row above, from `Q`, is the next octave up.

Type `Z`, `C` and `B`. Each key writes a note, plays it, and moves the
cursor down a row. Press `Delete` or `Backspace` on a note to clear it;
nothing else moves. In the other columns both keys clear just that
column, so the note stays.

`+` and `−` change the octave. `[` and `]` change the instrument.

Press `Space` to play and again to stop. `Enter` plays from the cursor's
row and loops the pattern, which is handy while you work on one part.

Clear what you typed before going on: hold `Shift` and press `↓` to
select the notes, then `Ctrl+X`.

## 3. Find the drum kit

Drums are kit instruments.

1. Press **F2** (or `Ctrl+N`) for the Instruments screen. The list on
   the left has the keys, with `01 square` selected.
2. Press `↓` three times to get to slot `04`, the 808 kit.
3. The bottom-row keys play its drums, so listen to it.
4. Press `Tab` to move to the edit box on the right, where `TYPE` is
   selected. To try another kit, press `↓` twice to get to `KIT` and
   use `←` and `→`. On a synth, `PRESET` beside `NAME` steps through
   ready-made sounds the same way.

Every screen works like this: `Tab` moves between its areas, `↑` and `↓`
move inside the area, and `←` and `→` change things. To tune, mix and
choke each drum, use the Kits screen (F3).

## 4. Write a beat

Go back to the Pattern screen (F1) with the cursor on row `00` of track 1.
The kit is the current instrument, and on a kit each piano key plays one
drum: `Z` kick, `X` snare, `G` closed hat, `J` open hat, `M` cymbal.

1. Set the edit step to 4 with `Ctrl+↑` (watch `STEP`). Each note now
   moves the cursor four rows: one beat.
2. Type `Z` 16 times: a kick on every beat of the pattern.

Drums on one track ring over each other, so you could add hats on the
same track. To keep things tidy, put the snare on its own track instead:

3. Press `Tab` to move to track 2. Then press `↑` or `↓` to get to row
   `04`.
4. Set the step to 8 (`Ctrl+↑` four more times) and type `X` 8 times: a
   snare on beats 2 and 4.

Press `Enter` on row `00` to hear it loop.

## 5. Add a bass line

1. Press `Tab` to move to track 3, go to row `00`, and set the step
   back to 4 (`Ctrl+↓` four times).
2. Press `[` until `INST` says `03 chip bass`.
3. Press `−` to drop an octave, then type a line, one note a beat. For
   example `Z Z V V B B N N` (C, F, G, A) or whatever sounds good to you.

To make one note quieter, move to its volume column (`→` once from the
note) and type two hex digits: `20` is half volume.

## 6. Add a melody with an effect

1. Press `Tab` to move to track 4 and choose `01 square` with `[` or `]`. Press `+` to
   go back to octave 4.
2. Set the step to 2 and type a short tune on the top row, an octave
   above the bass: start with `Q W E R`.
3. Pick a note to decorate. Move to its effect column (`→` three times
   from the note) and type `047`. That's an arpeggio: the note, then 4
   and 7 semitones above it, cycling fast enough to sound like a chord.

Some other effects to try:

| Type | You get |
| --- | --- |
| `448` | vibrato |
| `310` with a new note | the old note slides up or down into it |
| `A04` | the note fades out |
| `R03` | the note repeats every 3 ticks: a quick roll |

The sidebar names the effect under the cursor, and the README lists them
all.

## 7. Turn the pattern into a song

A song plays patterns in the order you list them on the **Song** screen
(F4).

1. Press `D` to duplicate. That adds a second entry with pattern `01`, a
   copy of `00` with your drums, bass and melody in it.
2. Press **F1**. You're editing pattern `01` now. Clear the old melody:
   put the cursor on row `00` of track 4, select down to the last row
   with `Shift`+`↓` and press `Ctrl+X`.
3. Write a different melody on track 4.
4. Press `Alt`+`←` and `Alt`+`→` to switch between patterns `00` and
   `01` without leaving the Pattern screen.

Back on the Song screen, `A` adds an entry that repeats a pattern, and
the `+ add a new pattern` line under the list adds an empty one. Press
`L` on an entry to start the loop there. `Tab` moves to the SONG and
PATTERN boxes, where `↑↓` picks a setting such as BPM and `←→` changes
it. Press `Space` to play the whole song.

## 8. Save and export

- `Ctrl+S` saves to `my-song.trkr`. trkr also autosaves every couple of
  minutes into `my-song.autosave.trkr`, and removes that file when you
  save.
- `Ctrl+E` exports a WAV. Press `Enter` to accept the suggested name, or
  type another first. To get one file per track, turn on **Stems** on the
  Config screen (F5).
- `Ctrl+Q` quits. With unsaved changes, press it twice.

All of these are on the File screen too, behind the **◆ File** badge at
the top left (F6, or `Ctrl+P` from the Pattern screen). Use it if your
terminal keeps some of the Ctrl keys for itself: `↑` and `↓` pick an
entry and `Enter` runs it.

Made a mistake somewhere? `Ctrl+Z` undoes and `Ctrl+Y` redoes, back to
the start of the session.

## Next

- Shape your own sounds on the **Instruments** screen: `N` makes a new
  instrument, and `←` and `→` on its type choose pulse, wave, noise, FM, a
  WAV sample, a three-oscillator analog synth, super (a fat, detuned
  bass) or a kit. `Z`, `X` and `C` play it low, middle and high while
  you change it.
- Choose a theme or your keyboard layout on the **Config** screen.
- Render a song without opening the editor: `trkr render my-song.trkr
  out.wav`.
