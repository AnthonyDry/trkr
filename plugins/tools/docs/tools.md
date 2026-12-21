# Pattern tools

The tools plugin adds four tools that write notes into the pattern for
you. Install it once, and it is there in every song:

```sh
trkr plugin add tools
```

## Using a tool

1. On the Pattern screen, select a block with Shift+arrows. With nothing
   selected, a tool works on the whole current track.
2. Press Ctrl+T. ↑↓ pick a tool.
3. Tab goes to its settings. ←→ change one, Shift+←→ in bigger steps.
4. Enter runs it. Esc closes the tools without changing anything.

A tool's changes undo in one step with Ctrl+Z. Each tool remembers its
settings until trkr quits.

## Euclid

Spreads **hits** as evenly as it can over **steps** rows, and repeats
that down the block. 3 hits over 8 steps is the tresillo; 4 over 16 is
four on the floor. **rotate** shifts the pattern later by that many
steps. Each track uses its first note in the block, or C-4, and Euclid
replaces what was there.

## Arpeggiate

Fills the empty rows after each note with the notes of a **chord** built
on it, until the next note or note-off. Chords: major, minor, maj7,
min7, power and octave. **direction** is up, down or up-down, and
**rows per note** slows it down.

## Humanize

Moves the volume of each note up or down at random, by up to **amount**.
A note with no volume counts as 40. The same **seed** always gives the
same result, so change it to try another.

## Reverse

Reverses the order of the rows in each track of the block.
