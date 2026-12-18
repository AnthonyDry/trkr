# Inside 808-nights

A slow late-night groove at 88 BPM, just over a minute long. Where
chip-quest gets its sound from pattern commands, this one gets it from
**instruments**: FM synthesis for the bass and a bell, a pad with chorus
and reverb, a filtered pluck through a delay, and the 808 kit with
choked hi-hats.

```sh
trkr example 808-nights   # open a copy in the tracker
trkr play 808-nights      # or just listen
```

## The song

On the **Song** screen (F4):

| Order | Pattern | What happens |
| --- | --- | --- |
| 00 | intro | the pad fades in, the bell comes in halfway |
| 01 | groove | drums, bass, pad and the bell tune |
| 02 | lift | the pluck joins with arpeggios, the hats roll |
| 03–04 | groove, lift | again |
| 05 | outro | everything fades and the echoes ring out |

The loop range is 01 to 04, so playback loops groove and lift and never
reaches the outro. To hear the ending, `trkr play 808-nights --once`
plays the order list once from top to bottom, and `trkr render` does the
same into a WAV file.

The chords are Dm7, B♭maj7, Gm7 and A7, a bar each. The bass plays the
root, and two pad tracks play the third and the seventh, which give each
chord its colour.

## The tracks and instruments

| Track | Name | Instrument |
| --- | --- | --- |
| 1 | drums | 01 `808 kit` |
| 2 | bass | 02 `fm bass` |
| 3 | pad lo | 03 `pad`, panned left |
| 4 | pad hi | 03 `pad`, panned right |
| 5 | bell | 04 `bell` |
| 6 | pluck | 05 `pluck` |

Look at each on the **Instr** screen (F2) as you read, and play it with
Z, X and C.

### FM: one sine wave bending another

An FM instrument has a carrier, the sine you hear, and a modulator that
bends it. RATIO is the modulator's pitch against the note, and INDEX is
how hard it bends.

- **`fm bass`**: RATIO 1 and a low INDEX (0C) give a round, slightly
  growly bass. The modulator has its own envelope, MOD next to ENV, which dies away fast, so
  each note starts bright and settles. DRIVE 0C adds a little grit.
- **`bell`**: RATIO 3.5 isn't a whole number, so the overtones don't
  line up with the note, which is what makes metal ring. INDEX 18 makes
  it bright. It has no sustain: every note rings and fades by itself.

### The pad: a wave with chorus and reverb

`pad` is a wave instrument with the *organ* SHAPE, a slow attack, and a
low-pass FILTER at CUTOFF 26 to soften it. Two effects do most of the
work:

- **CHORUS 30** mixes in a copy of the sound that drifts slightly in
  time, differently on each side, so one note sounds wide and alive.
- **REVERB 28** sends it to the song's reverb, a big room shared by
  every instrument that uses it.

Both pad tracks use the same instrument and share its effects. The
tracks are panned apart, L20 and R20, which spreads the chord across the
stereo field. You can see that on the Pattern screen: the `vol` and
`pan` lines under the track headers show each track's volume and pan.
Go to row 00 and press ↑ to reach them, then ←→ to change one.

### Echoes: the bell and the pluck

Both use the **delay**. DELAY sets how loud the echoes are, DLY ROWS how
many rows apart they are, and FEEDBACK how many come back.

- **`bell`**: DELAY 1C, DLY ROWS 03, FEEDBACK 20. Three rows is a
  dotted eighth at 4 rows a beat, the classic echo that answers between
  the beats. REVERB 30 puts it in the room too.
- **`pluck`**: a pulse wave with a resonant low-pass FILTER (CUTOFF 14,
  RESONANCE 18) and FILT ENV +24. The envelope opens the filter at the
  start of each note and closes it as the note decays, which is what
  makes it *pluck*. Its delay is DLY ROWS 02, an eighth note.

Because the delay counts rows, it follows the tempo: change the BPM on
the Song screen and the echoes stay in time.

## The intro: fading in with a volume slide

Each pad note starts nearly silent, at volume 04, and `A10` slides it up
one step every tick. It reaches full volume within the bar:

```rows intro 3
00 F-4 03 04 ...
01 --- .. .. A10
02 --- .. .. A10
10 D-4 03 04 ...
11 --- .. .. A10
```

## The groove

The kick, clap, and hats all share track 1. The 808 kit's drums are on
C-1 to B-1: C-1 kick, D#1 clap, F#1 closed hat, A#1 open hat. The
volume column makes the hats softer on the off-beats, so they swing a
little:

```rows groove 1
00 C-1 01 .. ...
02 F#1 01 18 ...
04 D#1 01 .. ...
06 F#1 01 18 ...
07 C-1 01 .. ...
08 F#1 01 28 ...
0E A#1 01 30 ...
10 C-1 01 .. ...
```

### Choke groups

The open hat on row 0E would ring for a long time, but the closed hat
two rows later cuts it off, like a drummer closing the hi-hat. That's a
**choke group**. Go to the **Kits** screen (F3) and look at the
`808 kit`'s hats. *hat closed*, *hat pedal* and *hat open* are all in
choke group 1, so any of them stops the others.

### The bass

The bass plays the root, the root again, then the octave, and stops with
a note-off so there is space before the next bar:

```rows groove 2
00 D-2 02 .. ...
06 D-2 02 30 ...
0A D-3 02 28 ...
0D === .. .. ...
```

### The bell tune

Few notes, far apart: the delay and reverb fill the gaps. Listen for the
echo of each note three rows later.

```rows groove 5
00 D-5 04 .. ...
06 A-5 04 .. ...
0A F-5 04 .. ...
```

## The lift

The pluck plays the chord's notes upwards in eighth notes, loud and soft
in turn, and its own delay fills in the sixteenths between them:

```rows lift 6
00 D-4 05 38 ...
02 F-4 05 24 ...
04 A-4 05 38 ...
06 C-5 05 24 ...
```

The hats roll before the clap in the second and fourth bar. `R02`
retriggers the closed hat every two ticks, the trap-style roll:

```rows lift 1
1A C-1 01 .. ...
1B F#1 01 20 R02
1C D#1 01 .. ...
```

## The outro

Each bar of pad starts quieter than the last (34, 28, 1C, 10) and
slides further down with `A01`. The bell's last note rings out through
its delay and reverb after everything else has stopped.

```rows outro 3
00 F-4 03 34 ...
01 --- .. .. A01
10 D-4 03 28 ...
20 A#3 03 1C ...
```

## Try this

- **Change the room.** On the `pad`, turn REVERB up to 40 and CHORUS
  down to 00. Then the other way round.
- **Echo in a different time.** Set the `bell`'s DLY ROWS to 04 (a
  quarter note) or 02, or turn FEEDBACK up for a longer trail.
- **Make the bell a different metal.** Step its RATIO through 2, 3.5, 5
  and 7. Whole numbers sound more like a tone, the others more like a
  bell or a gong.
- **Open the pluck.** Raise the `pluck`'s CUTOFF, or set FILT ENV to
  −24 and hear the filter close at the start of each note instead.
- **Hear the choke.** On the Kits screen, set the open hat's choke group
  to none, then play the groove. The open hats now ring over the closed
  ones.
- **Slow it down.** Set the tempo to 70 on the Song screen. The delays
  slow down with it.
