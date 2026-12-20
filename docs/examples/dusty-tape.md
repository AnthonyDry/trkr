# Inside dusty-tape

A lo-fi beat at 82 BPM, about a minute long. It shows **sample
instruments**: a plucked string, played across two octaves from one
recording. It also shows how bitcrush, decimate, drive and a dark filter
wear a sound down, and it ends with a **tape stop**, everything sinking
in pitch as if the tape ran out of power.

```sh
trkr example dusty-tape   # open a copy in the tracker
trkr play dusty-tape      # or just listen
```

## The song

| Order | Pattern | What happens |
| --- | --- | --- |
| 00 | side a | the beat, bass, tines and the keys melody |
| 01 | side b | the same bed with a second melody |
| 02–03 | side a, side b | again |
| 04 | tape stop | a last pass that slows to a stop |

The loop range is 00 to 03. Play it with `trkr play dusty-tape --once`
to hear the tape stop at the end.

The chords are Fmaj7, Em7, Dm7 and Cmaj7, a bar each: the soft, slightly
unresolved loop lo-fi is known for.

## The tracks and instruments

| Track | Name | Instrument |
| --- | --- | --- |
| 1 | kick+snare | 01 `dust kit`: the built-in Lo-fi Dust kit |
| 2 | hats | 01 `dust kit` |
| 3 | bass | 03 `warm bass` |
| 4 | keys | 02 `keys`: a sample instrument |
| 5 | tines lo | 04 `tines` |
| 6 | tines hi | 04 `tines` |

## A sample instrument

Open **Instr** (F2) and pick 02 `keys`. Its SAMPLE is `pluck c4`, a
one-second plucked string stored inside the song file, so the song works
anywhere without other files. (It was made with the Karplus-Strong
method, a burst of noise fed back through a short delay, rather than
recorded.)

- **ROOT C-4** says which note plays the sample as it was recorded.
  Higher notes play it faster and higher, lower notes slower and lower,
  like a record at the wrong speed.
- **LOOP off**: it plays once and stops, as a pluck should.

To use your own sound, put the cursor on SAMPLE and press Enter: trkr
asks for a WAV file.

Then the wear and tear, in the FILTER and EFFECTS boxes:

| Setting | Value | Does |
| --- | --- | --- |
| TYPE, CUTOFF (FILTER) | low-pass, 2C | takes the shine off |
| BITCRUSH | 06 | 10 bits instead of 16: a gritty, quantized edge |
| DECIMATE | 02 | holds each sample about 1.6 times as long: the slight fizz of a lower sample rate |
| CHORUS | 1C | a little wobble, like a warped record |
| REVERB | 1C | a small sense of room |

The melody sits on track 4, with the volume column making some notes
softer, as if played by hand:

```rows side a 4
00 C-5 02 .. ...
03 A-4 02 28 ...
06 G-4 02 .. ...
0A E-4 02 30 ...
```

## The bed

**The drums** are a boom-bap pattern from the Lo-fi Dust kit: C-1 kick,
D-1 snare. The kick lands just off the beat on row 07, which gives it
its lazy feel:

```rows side a 1
00 C-1 01 .. ...
04 D-1 01 .. ...
07 C-1 01 .. ...
0A C-1 01 .. ...
0C D-1 01 .. ...
```

**The bass** (`warm bass`) is a plain sine wave made warm by DRIVE 18,
which adds harmonics, and a low-pass FILTER at CUTOFF 1C, which keeps
only the low ones. It plays the root twice, the fifth, then stops:

```rows side a 3
00 F-2 03 .. ...
07 F-2 03 2C ...
0A C-3 03 30 ...
0E === .. .. ...
```

**The tines** (`tines`) are a soft electric-piano sound: FM at RATIO 1
with a low INDEX (0A), a long decay, CHORUS 28, REVERB 24 and a slow
delay (DLY ROWS 06). Two tracks play the chord's third and seventh. The
top note comes a row late, like a lazy strum, and wobbles with a gentle
vibrato, `422`:

```rows side a 6
01 E-5 04 30 ...
04 --- .. .. 422
05 --- .. .. 422
```

## The tape stop

In the last pattern, every pitched track gets `206` from row 30 to the
end: each tick, the pitch drops 6/16 of a semitone. That's over two
semitones a row and three octaves by the end of the bar, a sound that
sinks like a tape machine losing power.

```rows tape stop 3
30 C-2 03 .. 206
31 --- .. .. 206
32 --- .. .. 206
3F === .. .. 206
```

Two details make it work:

- **No new notes after the stop begins.** A new note would start at its
  normal pitch and break the illusion, so the rows after 31 have only
  the effect.
- **The drums drop out.** Drum hits don't bend, so the hats stop at row
  34 and the kick and snare at row 38.

## Try this

- **Your own sample.** Load a short WAV into `keys` with Enter on
  SAMPLE, and set ROOT to the note it plays.
- **Make it cleaner, or dirtier.** Set the `keys`' BITCRUSH and
  DECIMATE to 00 for a clean pluck, or up to 0C and 08 for a broken
  toy.
- **A slower stop.** Change the `206`s to `203` and the tape stop only
  falls half as far.
- **Swap the bass.** On the `warm bass`, set the SHAPE to *triangle*
  and the DRIVE to 00 for a softer bass, or to *saw* for a buzzier one.
- **A longer echo.** Give the `tines` DLY ROWS 0C and FEEDBACK 28.
