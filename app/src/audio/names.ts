// Note and chord names, spelled the way the song's key is written.
const SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLAT = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
// keys written with flats, as the pitch class of the major key (F Bb Eb Ab Db)
const FLAT_MAJOR = [5, 10, 3, 8, 1];

const pitchClass = (root: string) => {
  const i = SHARP.indexOf(root);
  return i >= 0 ? i : FLAT.indexOf(root);
};

/** true if a song in `key` ("Am", "Bb"), moved by `semitones`, is written with flats */
export function usesFlats(key: string | null | undefined, semitones = 0): boolean {
  const m = key?.match(/^([A-G][#b]?)(m?)/);
  if (!m) return false;
  const major = pitchClass(m[1]) + (m[2] ? 3 : 0) + semitones;
  return FLAT_MAJOR.includes((((major % 12) + 12) % 12));
}

export const noteName = (midi: number, flats: boolean, octave = false) => (flats ? FLAT : SHARP)[((midi % 12) + 12) % 12] + (octave ? Math.floor(midi / 12) - 1 : "");

/** "Bb7" up 2 → "C7"; the bass after a slash moves too. A name it can't read stays as it is. */
export function moveChord(name: string, semitones: number, flats: boolean): string {
  const one = (r: string) => (pitchClass(r) < 0 ? r : noteName(pitchClass(r) + semitones, flats));
  return name.replace(/^[A-G][#b]?/, one).replace(/\/([A-G][#b]?)$/, (_, r) => "/" + one(r));
}

/** a key moved for a file name: always written with sharps, like the engine does */
export const sharpKey = (key: string, semitones: number) => (semitones ? moveChord(key, semitones, false) : key);
