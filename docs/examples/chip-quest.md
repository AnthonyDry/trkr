# Inside chip-quest

A bright chiptune at 140 BPM, about 40 seconds long. It sticks to the
simplest sounds trkr has: pulse waves, a wave-table triangle, noise and
the Chip kit. It gets its character from the **effect column**, and it
uses every pattern command there is: arpeggio, slides, slide to note,
vibrato, volume slide and retrigger.

```sh
trkr example chip-quest   # open a copy in the tracker
trkr play chip-quest      # or just listen
```

`trkr example` opens the song as a new, unsaved copy, so Ctrl+S asks
where to keep it. Press Space to hear it while you read.

If you haven't used a tracker before, do the
[first-song tutorial](../first-song.md) first. It explains the grid and
the columns this guide talks about.

## The song

Go to the **Song** screen (F4). The order list plays four patterns:

| Order | Pattern | What happens |
| --- | --- | --- |
| 00 | intro | chords and bass, then the drums come in with a snare roll |
| 01–02 | verse, chorus | the tune |
| 03–04 | verse, chorus | again |
| 05 | fill | the lead fades out, the zap goes off |

Entries 01 to 05 are the **loop range**, so after the fill the song goes
back to the verse, not the intro. On the Song screen, L sets the loop
around the entries you pick.

The chords are A minor, F, C and G, one bar (16 rows) each, in every
pattern.

## The tracks and instruments

| Track | Name | Instrument |
| --- | --- | --- |
| 1 | lead | 01 `lead`: a pulse wave at WIDTH 10 (25%), the classic thin lead |
| 2 | arp | 02 `arp`: a 12.5% pulse (WIDTH 08), thinner still, at VOLUME 2C |
| 3 | bass | 03 `tri bass`: a wave instrument with the *triangle* SHAPE |
| 4 | drums | 04 `chip kit`: the built-in Chip kit |
| 5 | ticks | 05 `tick`: short (metal) noise through a high-pass filter |
| 6 | zap | 06 `zap`: a square wave that sweeps down fast (SWEEP −0C) |

Open the **Instr** screen (F2), and use ↑↓ in the list to look at each
one. Z, X and C play a low, middle and high note.

The `tick` is worth a look. Noise in MODE *short (metal)* is a buzzy,
pitched noise. Its FILTER is *high-pass* with CUTOFF 30, which takes out
the body and leaves a sharp tick, like a hi-hat made of noise.

## Chords from one track: arpeggio (0xy)

A chip can only play one note per voice, so chords are faked by running
through their notes very fast. That's the `0xy` effect: each tick, the
note plays as written, then x semitones up, then y up, and around again.
`037` is a minor chord, `047` a major one.

```rows verse 2
00 A-3 02 .. 037
01 --- .. .. 037
02 --- .. .. 037
03 --- .. .. 037
10 F-3 02 .. 047
11 --- .. .. 047
```

The effect only works on its own row, so it is written on every row the
chord should last. Go to track 2 with Tab and look down the effect
column: A minor for a bar, then F major, then C and G.

## The bass

The bass jumps between a note and its octave on every other row, which
keeps it moving without any effects:

```rows verse 3
00 A-2 03 .. ...
02 A-3 03 .. ...
04 A-2 03 .. ...
06 A-3 03 .. ...
```

## The lead: vibrato (4xy) and slide to note (3xx)

The verse melody is plain notes until one of them is held. Then `4xy`
adds vibrato: speed x, depth y eighths of a semitone. Here it starts two
rows into the held F, the way a singer would:

```rows verse 1
10 F-5 .. .. ...
12 --- .. .. 446
13 --- .. .. 446
18 E-5 .. .. ...
```

Further down, `3xx` slides into a note instead of starting it fresh. The
lead is on G-5 when row 2C asks for C-6 with `308`, so it glides up at
8/16 of a semitone a tick. `300` on the next rows keeps it going at the
same speed:

```rows verse 1
28 G-5 .. .. ...
2C C-6 .. .. 308
2D --- .. .. 300
2E --- .. .. 300
```

A value of 00 means "the last value used with this effect on this
track". That works for every effect.

## Bends: slide down (2xx) and up (1xx)

In the chorus, the lead falls off a note at the end of a phrase. `2xx`
slides down by xx/16 of a semitone each tick, and the note-off stops it:

```rows chorus 1
08 A-5 .. .. ...
0A --- .. .. 208
0B --- .. .. 200
0C === .. .. ...
```

At the end of the chorus `104` bends the last note up a little before
it ends, leading back into the verse.

## Drums and retrigger (Rxy)

The Chip kit's drums sit on notes C-1 to B-1: C-1 is the kick and D-1
the snare. The intro ends with a snare roll made of four notes. `Rxy`
plays the note again every y ticks, and x changes its volume each time:
0 keeps it, 9 adds one.

```rows intro 4
38 D-1 04 20 R03
3A D-1 04 28 R92
3C D-1 04 30 R91
3E D-1 04 38 R91
```

So the roll gets faster (every 3 ticks, then 2, then every tick) and
louder (volume column 20 up to 38, plus the 9). The `zap` uses the same
trick in the chorus and the fill: each retrigger restarts its downward
sweep, so one note becomes a burst of laser shots.

```rows fill 6
30 C-6 06 30 R03
34 G-5 06 30 R02
38 E-5 06 30 R02
3C C-5 06 30 R01
```

## Fading out: volume slide (Axy)

In the fill, the lead holds one long A-5 and fades away. `Axy` slides
the volume up by x or down by y each tick. `A02` on the first row and
`A01` after it take the note from 40 down to silence over the bar:

```rows fill 1
00 A-5 01 40 A02
01 --- .. .. A01
02 --- .. .. A01
```

## Try this

- **Change the chord quality.** On track 2 of the verse, turn the first
  bar's `037` (minor) into `047` (major) on every row, and hear the
  mood change. Shift+arrows and Ctrl+C/Ctrl+V copy a block of effects
  quickly.
- **Wider vibrato.** Change a `446` to `44C` for a deeper wobble, or to
  `486` for a faster one.
- **Fatter lead.** On the Instr screen, move the lead's WIDTH from 10
  towards 20 (a square wave) and hear it get rounder.
- **Your own roll.** On track 4, put `D-1 04` on a row with `R02`, then
  with `RA2` (each hit a little louder).
- **Mute to listen.** F9 mutes the track under the cursor and F10 solos
  it, so you can hear each part on its own.
