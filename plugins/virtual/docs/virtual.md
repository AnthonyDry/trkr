# Virtual instruments: play VST3, CLAP and AU synths

Virtual lets trkr play the synths you already have: VST3 and CLAP on
macOS, Linux and Windows, and Audio Units (AU) on macOS. It needs an
Apple Silicon Mac, 64-bit Linux (x64) or 64-bit Windows (x64). A Virtual
instrument works like any other instrument. You play it from the
pattern, it gets the volume column, transpose and the chorus, delay and
reverb sends, and it exports exactly as you hear it.

Virtual is experimental. Please report synths that don't work at
https://github.com/AnthonyDry/trkr/issues.

## Install

```sh
trkr plugin add virtual
```

Install it once; it is there for every song. It brings its own small
native program, `trkr-plughost`, which loads the synths in a separate
process, so a crashing synth can't take trkr or your song with it.

## Where trkr looks for synths

| System | Folders |
| --- | --- |
| macOS | `~/Library/Audio/Plug-Ins/VST3`, `~/Library/Audio/Plug-Ins/CLAP`, `/Library/Audio/Plug-Ins/VST3`, `/Library/Audio/Plug-Ins/CLAP`, and every registered Audio Unit instrument |
| Linux | `~/.vst3`, `~/.clap`, `/usr/lib/vst3`, `/usr/lib/clap`, `/usr/local/lib/vst3`, `/usr/local/lib/clap` |
| Windows | `%CommonProgramFiles%\VST3`, `%CommonProgramFiles%\CLAP`, `%LOCALAPPDATA%\Programs\Common\VST3`, `%LOCALAPPDATA%\Programs\Common\CLAP` |

`VST3_PATH` and `CLAP_PATH` add more folders. Install synths with their
own installers as usual. macOS comes with a few Audio Units (AUSampler,
AUMIDISynth, DLSMusicDevice), so there is something to try at once.

Scanning loads each synth to ask what it is. Only install synths you
trust: they run with your account's permissions.

## Choose a synth

1. Press F2 for the Instr screen and pick a slot.
2. Tab to the INSTRUMENT box, go to TYPE and press ←→ until it says
   **Virtual**.
3. Press Enter to open the picker. The first time, it scans your synths.
4. In the picker:

| Key | Does |
| --- | --- |
| ↑↓ PgUp PgDn | move through the synths |
| / | search by name, maker, format or ID |
| Tab Shift+Tab | show All, or only AU, CLAP or VST3 |
| R | scan again, after installing a synth (Shift+R while searching) |
| Enter | load the selected synth |
| Esc | close without changing anything |

Play it with Z X C (low, mid, high) on the Instr screen, or from the
pattern like any instrument.

## Shape the sound

The synth has its own interface, so trkr doesn't copy its knobs. On
macOS, Tab to the SOUND box and press Enter on **Open plugin editor**.
The synth's own window opens. Shape the sound there, then close the
window to keep it. It is one step for Ctrl+Z. Esc in trkr throws the
changes away instead.

To hear changes as you make them, start the song looping (Space) with
an Audio Unit instrument playing on one track, then open its window.
The knobs change the sound straight away, and Space still starts and
stops playback while the window is open. VST3 and CLAP synths, and
other tracks playing the same instrument, take the new sound when you
close the window.

**Change instrument** in SOUND opens the picker again. OUTPUT,
TRANSPOSE and the sends belong to trkr, as for other instruments.

Native windows need macOS for now. On Linux and Windows the synths play
and export, but their windows don't open yet.

## Save and share songs

Ctrl+S saves the synth's whole state in the song, so it sounds the same
when you open it again, even if you never saved a preset in the synth.

The synth itself isn't in the song. To play a song on another computer,
install the same synth there and Virtual, then open the Virtual picker
once so trkr finds it. Until then those instruments are silent, keep
their sound, and trkr says what is missing. Saving the song keeps the
saved sound untouched. Synths that load sample libraries need those too.

## When something goes wrong

- **"Virtual has no helper for ..."** or **"Virtual needs an Apple
  Silicon Mac"**: there is no prebuilt helper for your system, such as
  an Intel Mac. Build one (see the plugin's README in the repository)
  and set `TRKR_PLUGHOST` to its full path.
- **A synth is missing from the picker**: press R to scan again. trkr
  plays synths with a stereo or mono output and note input only. Audio
  Units must be instruments (`aumu`).
- **A synth crashes or stops answering**: trkr silences that track,
  says so in the status bar, and starts the synth again for the next
  note. If it fails twice, the track stays silent until you open the
  song again. The other tracks keep playing.
- **Dropouts**: each track with a Virtual instrument runs its own copy
  of the synth. Heavy synths on many tracks can be more than your
  computer can play in real time. Export always sounds right, however
  slow it is.
- **"Synth missing. Rescan in Virtual."**: the song uses a synth this
  computer doesn't have, or hasn't scanned yet.

## Limits

- One copy of the synth per track that plays the instrument.
- Live editing is for Audio Units only, on one track.
- No tempo sync for synths' own arpeggiators and LFOs yet.
- Pitch slides and vibrato use pitch bend (a two-semitone range is
  assumed) or the synth's own tuning, depending on the format.
