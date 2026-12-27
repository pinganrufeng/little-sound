# Project mode: the first idea · 项目模式的最初想法

> **This has been built.** These are the notes from 19 December 2026, before any of it existed, kept
> to show where Project mode came from. It arrived in version 1.3.0 and has kept growing: arrangements,
> a stage, tablets for the band, and in 3.3.0 a whole set saved as one file. The [version history](../CHANGELOG.md)
> tells what was really made. One thing here was never built: moving to the next song by itself with a gap.

Why: 顾平安 performs live (piano, with a singer) and needs a fast, karaoke-style
player for a whole set of separated songs. Not a DAW: no effects or mixing plug-ins.

## 顾平安's idea
- **Project = a set of songs.** List on the right with every separated song added to it;
  click one and it opens instantly, even with 50 songs.
- **Per-song settings.** Every song keeps its own BPM, tempo and key (FL puts everything
  on one tempo; here each song is independent).
- **Loops.** Normal loop; "loop in a loop" (when loop 1 finishes, jump into loop 2, which
  can be anywhere in the song, so no cutting the track). Unlimited loops (stretch a 3-min
  song into 15 min). Each loop has its own colour and number; they play in number order
  and never clash. A snap grid like FL (bar, beat, 1/2, 1/4, ...). A loop affects every
  stem of that song. Saved automatically. Undo / redo.
- **Split the instrumental further:** piano, guitar, strings/pads, so you can mute only
  the part you play live.
- A third loop type was mentioned; still to describe.

## Additions proposed by Claude
1. **Hands-free control.** Both hands are on the piano, so: keyboard shortcuts, a
   foot pedal (USB page-turner pedals send key presses), later MIDI notes from the
   keyboard itself. Next song, start/leave loop, play/stop.
2. **Vamp until cue.** A loop can repeat N times *or* until a pedal press. Live, the singer
   may stretch a chorus; you decide when to move on.
3. **Jumps land on the beat.** A cue waits for the next bar (or beat) so the music never
   stutters.
4. **Transpose per song** (semitones, tempo unchanged) to fit the singer's voice.
5. **Section markers** (Intro, Verse, Chorus...) loops snap to them; later auto-detected.
6. **Instant switching.** Decoded audio for the current, next and previous songs kept in
   memory; a "Prepare set" button renders every tempo/key change before the show, so
   nothing is computed on stage.
7. **Stage view.** Large, dark, readable from a distance; no pop-ups during play.
8. **Count-in** of one bar before a song starts; optional click only in the left channel
   for in-ear monitors.
9. **Set order:** drag to reorder, notes per song, optional auto-advance with a gap.
10. **Backup:** export a whole project to one file to move it to another PC.

## Loop rules (draft)
- Loops are a numbered chain: 1 -> 2 -> 3 ... Order comes from the number, not the
  position in the song, so loops may overlap without clashing.
- Each loop: start, end (snapped), repeats (n or "until cue"), colour.
- After the last loop, play continues from the end of that loop to the end of the song.

## Instrumental split - what is possible
- Open models separate **piano** and **guitar** reliably (Demucs 6-stem).
- Strings and pads have no good open model yet; they stay in "other".
