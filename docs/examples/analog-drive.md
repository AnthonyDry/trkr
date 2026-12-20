# Inside analog-drive

Synthwave at 112 BPM, 43 seconds. Every pitched sound is the **analog**
instrument: three oscillators and noise mixed into the **ladder
filter**, in the style of the classic analog mono synths. A plucky
octave bass, a lead that glides from note to note with a vibrato, a
slow-moving pad of fifths, and a laser made from nothing but the filter
ringing on its own. The 808 kit keeps time.

```sh
trkr example analog-drive   # open a copy in the tracker
trkr play analog-drive      # or just listen
```

## The song

| Order | Pattern | What happens |
| --- | --- | --- |
| 00 | intro | the pad fades in, the bass and hats join halfway |
| 01–02 | drive, drive | the full groove with the lead |
| 03 | lift | the lead climbs an octave, the kick drops out for two bars |
| 04 | drive | back to the groove |

The loop range is 01 to 04.

## The tracks and instruments

| Track | Name | Instrument |
| --- | --- | --- |
| 1 | kick | 01 `808 kit` |
| 2 | snare+hats | 01 `808 kit` |
| 3 | bass | 02 `pluck bass` |
| 4 | lead | 03 `glide lead` |
| 5 | pad | 04 `fifth pad` |
| 6 | laser | 05 `laser` |

The chords are Am, F, C and G, a bar each, in every pattern.

## The analog instrument

Open **Instr** (F2) and pick 02 `pluck bass`. Below SOUND is the
OSCILLATORS box (Tab jumps to it), with a row per oscillator and one for
the LFO:

```
OSC 1  saw       PITCH +00  FINE    00  LEVEL   40
OSC 2  square    PITCH -12  FINE    00  LEVEL   28
OSC 3  square    PITCH +00  FINE    00  LEVEL   00
LFO    off       RATE   20  PITCH   00  CUTOFF  00
```

Each oscillator has a WAVE, a PITCH in semitones from the note, a FINE
tuning in cents and a LEVEL in the mix. Here a saw plays the note and a
square an octave down (PITCH −12) fills in the bottom; oscillator 3 is
off. A new analog instrument starts with two saws a few cents apart,
which is the quickest way to the thick, beating sound these synths are
known for.

## The bass: the filter's own envelope

The bass plays the root and its octave on every 16th, louder on the
beat (the volume column is empty there, which is full volume):

```rows drive 3
00 A-1 02 .. ...
01 A-2 .. 30 ...
02 A-1 .. 30 ...
03 A-2 .. 30 ...
04 A-1 .. .. ...
10 F-1 .. .. ...
11 F-2 .. 30 ...
```

What makes it pluck is the FILTER box: TYPE *ladder 24dB*, CUTOFF 14,
RESONANCE 20 and FILT ENV +20. The ladder is a 4-pole low-pass, steeper
and rounder than the plain low-pass, and a little DRIVE (08) before it
adds grit.

Now look at the ENVELOPE box. It has two rows of values: VOL, the volume
envelope, and FILT, the filter's own. On most instruments FILT is dimmed
and simply copies VOL. Here it has a decay of 0.12 seconds and a low
sustain, while the volume envelope holds at 0.7. Each note starts bright
and closes down fast while it keeps sounding. Move to a FILT value (↑↓
in the ENVELOPE box) and the graph shows that envelope instead.

## The lead: glide and an LFO

03 `glide lead` is a saw with a second saw an octave up (PITCH +12, FINE
+05), quieter, for shimmer. Two settings make it sing:

- **GLIDE 14** in the SOUND box. Each note slides from the note before
  it on the same track, about a tenth of a second, instead of jumping.
  It only glides while the note before is still sounding, so a note
  after a long rest starts clean.
- **The LFO** row is set to *osc 3*. Oscillator 3 leaves the mix and
  runs slowly instead, at RATE 30 (about 5 Hz), in its own wave (a
  triangle), bending the PITCH (02) by about a third of a semitone
  each way: a vibrato.

```rows drive 4
00 E-5 03 .. ...
04 D-5 .. .. ...
06 E-5 .. .. ...
08 A-5 .. .. ...
0E G-5 .. .. ...
10 F-5 .. .. ...
14 E-5 .. .. ...
16 C-5 .. .. ...
18 A-4 .. .. ...
1E === .. .. ...
```

A 3xx slide on the Pattern screen does a similar job, one note at a
time. Glide is part of the instrument, so every note gets it.

## The pad: three oscillators as a chord

04 `fifth pad` plays one note a bar:

```rows intro 5
00 A-3 04 .. ...
10 F-3 .. .. ...
20 C-4 .. .. ...
30 G-3 .. .. ...
```

But you hear two: oscillator 1 is a *shark* (a sharktooth, between a
triangle and a saw) on the note, and oscillator 2 a saw a fifth up
(PITCH +07, FINE +06). A slow attack, CHORUS and REVERB spread it out.
Its oscillator 3 is the LFO too, at RATE 0C (about one sweep every
four seconds), moving the CUTOFF instead of the pitch, so the pad
slowly opens and closes.

## The laser: a filter that rings

05 `laser` has every oscillator at level 00, and only a little NOISE
(10). The sound comes from the ladder at RESONANCE 40, where it rings
on its own as a sine at the cutoff. The noise just sets it going. Its
filter envelope sweeps the cutoff from five octaves up down to the base
in a quarter of a second: *pew*. The note doesn't change its pitch, the
cutoff does, so every hit is a C-5 here:

```rows lift 6
0E C-5 05 .. ...
1E C-5 05 .. ...
2E C-5 05 .. ...
3A C-5 05 .. ...
3C C-5 05 .. ...
3E C-5 05 .. ...
```

## Drums

The 808 kit is on C-1 to B-1: C-1 kick, D-1 snare, F#1 closed hat. The
snare and the hats share track 2, since they never land on the same row:

```rows drive 2
02 F#1 01 18 ...
04 D-1 01 .. ...
06 F#1 01 18 ...
08 --- .. .. ...
```

## Try this

- **Fatter bass.** On `pluck bass`, turn OSC 3 up to 20 and set its FINE
  to +08, and hear the beating.
- **More pluck.** Lower the FILT decay, or raise RESONANCE to 30.
- **Wobble.** On `pluck bass`, set LFO to *osc 3*, its wave to *square*,
  RATE to 20 and CUTOFF to 20.
- **No glide.** Set GLIDE on `glide lead` to 00, then try 30.
- **Tune the laser.** Change its CUTOFF, or its FILT ENV, which sets how
  far it falls.
