# Inside acid-909

Acid house at 128 BPM, 45 seconds. The star is a 303-style bass line: a
saw wave through a resonant low-pass filter, with **accents** in the
volume column and **slides** between notes. Around it are the 909 kit,
chord stabs through a delay, a noise riser, and a zap crushed down to a
few bits. The acid line and the sub **duck** under the kick, so the
groove pumps.

```sh
trkr example acid-909   # open a copy in the tracker
trkr play acid-909      # or just listen
```

## The song

| Order | Pattern | What happens |
| --- | --- | --- |
| 00 | intro | kick and hats, the acid line comes in halfway |
| 01–02 | main, main | the full groove, twice |
| 03 | break | no kick: a noise riser swells over a snare roll |
| 04–05 | peak, peak | the groove again, with the zap |

The loop range is 01 to 05.

## The tracks and instruments

| Track | Name | Instrument |
| --- | --- | --- |
| 1 | kick | 01 `909 kit` (and the snare roll in the break) |
| 2 | hats | 01 `909 kit` |
| 3 | acid | 02 `acid` |
| 4 | stab | 03 `stab` |
| 5 | clap+riser | 01 `909 kit` for the clap, 04 `riser` in the break |
| 6 | sub+zap | 06 `sub` and 05 `crushed zap` |

A track plays one note or drum hit a row, so drums that land on the
same row need their own tracks. The kick is on every beat and the clap
on beats 2 and 4, so they can't share. The clap takes track 5, which is
free except in the break, where the riser plays.

## The acid line

Open **Instr** (F2) and pick 02 `acid`. It's a wave instrument with
the *saw* SHAPE, and its sound comes from the FILTER and EFFECTS boxes
(Tab jumps to each):

| Setting | Value | Why |
| --- | --- | --- |
| DRIVE | 14 | pushes the saw into a soft clipper for grit, before the filter |
| TYPE (FILTER) | low-pass | takes off the top |
| CUTOFF | 12 | low: the filter is mostly closed |
| RESONANCE | 30 | high: a squelchy peak at the cutoff |
| FILT ENV | +26 | each note's envelope opens the filter and lets it close again |

The envelope has a short decay and a low sustain, so the filter snaps
open at the start of each note and falls back. That's the "wow" of
acid.

Now look at track 3 of the **intro**, from row 20:

```rows intro 3
20 A-1 02 40 ...
21 A-2 02 26 ...
23 A-1 02 26 ...
24 C-3 02 26 320
25 A-2 02 26 ...
26 G-2 02 40 ...
```

- **Accents**: most notes are at volume 26, a few at 40, which gives
  the line its push. (On a real 303 an accent also opens the filter. In
  trkr the volume column only changes the level, after the instrument.)
- **Slides**: `320` on row 24 doesn't start C-3 fresh. It glides from
  the A-1 before it, two semitones a tick, and keeps the envelope
  running, so it sounds like one bent note. That's the 303 slide.
- **Rests**: rows 22 and 29 are empty, so the line breathes.

The same 16 steps repeat in every pattern. In the last bar of **main**
the whole line moves up to C, and in **peak** to D, which gives the loop
somewhere to go.

## Drums

The 909 kit is on C-1 to B-1: C-1 kick, D-1 snare, D#1 clap, F#1 closed
hat, A#1 open hat. The hats play closed hats softly on the off-16ths,
and open hats on the off-beats:

```rows main 2
01 F#1 01 18 ...
02 A#1 01 .. ...
03 F#1 01 18 ...
05 F#1 01 18 ...
06 A#1 01 .. ...
```

Each closed hat cuts the open hat before it, because the hats share a
choke group (see them on the **Kits** screen, F3). That gives the tight
"tss-t" of house hats.

## Stabs: an arpeggio through a delay

`stab` is a square wave with a short envelope and a lightly opened
filter. A chord stab needs three notes, but one track plays one, so the
stab uses an arpeggio (`037`, minor) on its row. With CHORUS 20, a
dotted-eighth DELAY (DLY ROWS 03, FEEDBACK 24) and REVERB 20, one short
hit turns into a chord that echoes across the bar:

```rows main 4
06 A-4 03 .. 037
0E C-5 03 30 047
16 A-4 03 .. 037
```

## The pump: sidechain ducking

Listen to the sub at the top of each bar in **main**: it doesn't hold
steady, it dips on every kick and swells back before the next one. The
acid line does the same, more gently. That's **sidechain ducking**, the
"pump" of house music. It also keeps the kick clear: the low end makes
room for it on each beat.

Go to row 00 on the Pattern screen and press ↑ once to reach the `duck`
line under the track headers:

| Track | Duck line | Means |
| --- | --- | --- |
| 3 acid | `◂1 18 r2` | ducks under track 1, depth 18, back up over 2 rows |
| 6 sub+zap | `◂1 30 r3` | ducks under track 1, depth 30, back up over 3 rows |

The kick is on every fourth row, so a release of 2 or 3 rows lets each
track come back up just before the next kick. Play the song and watch
the bars on the duck line dip in time.

Ducking follows the sound of track 1, not just its notes. In the break
there's no kick, so the acid line plays at full level, until the snare
roll (also on track 1) comes in and ducks it with every hit.

To set it on another track: Tab to the track on the duck line and press
the number of the track to duck under. ←→ changes the depth, `[` `]`
the release, and `0` turns it off.

## The break

No kick, so the acid line and hats are exposed. Two things build up
over the four bars.

**The riser** is long noise (`riser`) through a band-pass FILTER at
CUTOFF 2C with some RESONANCE, which turns hiss into a whooshing tone.
It starts at volume 04, and `A10` slides it up. A volume slide can't
go slower than one step a tick, which would reach full volume in ten
rows, so the slide is only on every sixth row:

```rows break 5
00 C-5 04 04 A10
06 --- .. .. A10
0C --- .. .. A10
3F === .. .. ...
```

**The snare roll** speeds up bar by bar: every 4 ticks, then 3, 2, and
every tick, each a bit louder (`R9y` adds one to the volume on each
hit):

```rows break 1
20 D-1 01 18 R14
28 D-1 01 20 R93
30 D-1 01 28 R92
38 D-1 01 30 R91
```

`R14` has an x of 1, which takes one off the volume on each hit, so the
first bar of the roll drops back a little before the rest climbs.

## The peak: bitcrush and decimate

Track 6 has a `sub` bass note at the top of each bar, and the
`crushed zap` cuts in on the off-beats. The zap is a square with a fast
downward SWEEP, made rough by two effects after the envelope:

- **BITCRUSH 0B** keeps only a few bits of each sample, adding a hard,
  stepped distortion.
- **DECIMATE 04** holds each sample for several in a row, which brings
  in the aliased whine of old samplers.

```rows peak 6
00 A-1 06 .. ...
03 C-6 05 .. ...
0B C-6 05 .. ...
10 A-1 06 .. ...
```

## Try this

- **Ride the filter.** Play the song and, on the Instr screen with
  `acid` selected, move CUTOFF up and down with ←→. Edits go to the
  playing song at once, which is how acid is performed.
- **More squelch.** Raise RESONANCE to 38, or FILT ENV to +38.
- **Remove the slides.** Delete the `320`s on track 3 (Delete on the
  effect column clears only that column) and hear the line get stiff.
- **Move the accents.** Change which notes are at 40 in the volume
  column.
- **Crush harder.** Take the `crushed zap` to BITCRUSH 0F and DECIMATE
  0F, then try them on the `stab`.
- **Pump harder.** On the duck line, take track 6 to depth 40 and
  release 4 (`[` `]`), and hear the sub swell in over the whole beat.
  Or press `0` there to switch ducking off and compare.
- **Ghost kick.** Mute track 1 (F9). The kick is gone, but the acid and
  the sub still pump, because ducking listens before mute.
- **Longer riser.** Put the `A10` on every eighth row instead of every
  sixth, and hear it arrive later.
