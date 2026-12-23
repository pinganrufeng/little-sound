"""Notes from one instrument's audio, with Spotify's Basic Pitch model (Apache 2.0) through
ONNX Runtime. The steps after the model follow its `note_creation.py`, in plain NumPy."""
from __future__ import annotations

import os

import numpy as np

SR = 22050
HOP = 256
WINDOW = 43844  # samples the model takes at once (about 2 s)
FRAMES = 172  # frames it gives back
STEP = 141  # frames from one window to the next: a whole number, so times never drift
EDGE = (FRAMES - STEP) // 2  # frames at each side that see too little of the music
LOWEST = 21  # MIDI number of the first row (A0)
TOLERANCE = 11  # frames a note may dip below the threshold and still go on

MODEL_FILE = "basic_pitch.onnx"


class CancelledError(Exception):
    pass


def _activations(y: np.ndarray, model_path: str, on_progress, is_cancelled) -> tuple[np.ndarray, np.ndarray]:
    """(notes, onsets), each frames x 88 keys, 0…1."""
    import onnxruntime as ort

    opts = ort.SessionOptions()
    opts.intra_op_num_threads = max(1, (os.cpu_count() or 2) // 2)
    s = ort.InferenceSession(model_path, opts, providers=["CPUExecutionProvider"])
    name = s.get_inputs()[0].name
    total = len(y) // HOP + 1
    pad = EDGE * HOP
    x = np.concatenate([np.zeros(pad, np.float32), y.astype(np.float32), np.zeros(WINDOW, np.float32)])
    notes = np.zeros((total, 88), np.float32)
    onsets = np.zeros((total, 88), np.float32)
    starts = list(range(0, total, STEP))
    for b in range(0, len(starts), 8):
        if is_cancelled():
            raise CancelledError()
        part = starts[b : b + 8]
        batch = np.stack([x[f * HOP : f * HOP + WINDOW] for f in part])[:, :, None]
        n, o = s.run(["StatefulPartitionedCall:1", "StatefulPartitionedCall:2"], {name: batch})
        for f, nn, oo in zip(part, n, o):
            k = min(STEP, total - f)
            notes[f : f + k] = nn[EDGE : EDGE + k]
            onsets[f : f + k] = oo[EDGE : EDGE + k]
        on_progress(min(1.0, (b + 8) / len(starts)))
    return notes, onsets


def _follow(energy: np.ndarray, start: int, key: int, step: int, threshold: float, clear: bool) -> int:
    """Walk from `start` while the key keeps sounding; returns the first frame after it."""
    n = len(energy)
    i, quiet = start + step, 0
    while 0 < i < n - 1 and quiet < TOLERANCE:
        quiet = quiet + 1 if energy[i, key] < threshold else 0
        if clear:
            energy[i, max(0, key - 1) : key + 2] = 0
        i += step
    return i - step * quiet


def pick_notes(notes: np.ndarray, onsets: np.ndarray, onset_at: float = 0.6, frame_at: float = 0.4, shortest: int = 3, low: int = 21, high: int = 108) -> list[tuple[int, int, int, float]]:
    """(first frame, end frame, MIDI number, loudness 0…1) from the model's output.

    The limits were tuned on half of 40 GuitarSet recordings and checked on the other half:
    Basic Pitch's own defaults drop every note under 128 ms, which is most of a fast lick."""
    first = onsets
    notes = notes.copy()
    for m in (notes, onsets := onsets.copy()):
        m[:, : max(0, low - LOWEST)] = 0
        m[:, high - LOWEST + 1 :] = 0
    # a jump in loudness also starts a note
    rise = np.zeros_like(notes)
    rise[2:] = np.maximum(0, np.minimum(notes[2:] - notes[1:-1], notes[2:] - notes[:-2]))
    if rise.max() > 0:
        onsets = np.maximum(onsets, rise * (onsets.max() / rise.max()))
    peak = np.zeros(onsets.shape, bool)
    peak[1:-1] = (onsets[1:-1] > onsets[:-2]) & (onsets[1:-1] > onsets[2:]) & (onsets[1:-1] >= onset_at)
    left = notes.copy()
    out = []
    for start, key in zip(*(a[::-1] for a in np.where(peak))):  # backwards, so a repeat ends the note before it
        end = _follow(left, start, key, 1, frame_at, False)
        if end - start <= shortest:
            continue
        left[start:end, max(0, key - 1) : key + 2] = 0
        out.append((int(start), int(end), int(key) + LOWEST, float(notes[start:end, key].mean())))
    # what still sounds without a clear start, loudest first
    rows, keys = np.where(left > frame_at)
    for j in np.argsort(-left[rows, keys], kind="stable"):
        mid, key = rows[j], keys[j]
        if left[mid, key] <= frame_at:
            continue
        left[mid, key] = 0
        end = _follow(left, mid, key, 1, frame_at, True)
        start = _follow(left, mid, key, -1, frame_at, True) + 1
        if end - start > shortest:
            out.append((int(start), int(end), int(key) + LOWEST, float(notes[start:end, key].mean())))
    # fast notes are kept only if they start clearly: most false notes are short and vague
    def clear(a, b, p, v):
        return b - a > 14 or (v >= 0.3 and first[max(0, a - 2) : a + 3, p - LOWEST].max() >= 0.4)

    return sorted(x for x in out if clear(*x))


def transcribe(y: np.ndarray, model_path: str, on_progress=lambda f: None, is_cancelled=lambda: False, **how) -> list[list[float]]:
    """Notes of mono audio at 22 050 Hz: [start s, end s, MIDI number, loudness]."""
    notes, onsets = _activations(y, model_path, on_progress, is_cancelled)
    return [[round(a * HOP / SR, 3), round(b * HOP / SR, 3), p, round(v, 2)] for a, b, p, v in pick_notes(notes, onsets, **how)]


# ---- chords -----------------------------------------------------------------

NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]
# (what follows the root's name, its notes above the root, a head start for common chords)
KINDS = [("", (0, 4, 7), 0.03), ("m", (0, 3, 7), 0.03), ("7", (0, 4, 7, 10), 0.0), ("maj7", (0, 4, 7, 11), 0.0), ("m7", (0, 3, 7, 10), 0.0),
         ("dim", (0, 3, 6), -0.02), ("m7b5", (0, 3, 6, 10), -0.02), ("sus4", (0, 5, 7), -0.03)]
LABELS = [NAMES[r] + k[0] for k in KINDS for r in range(12)]


def _templates() -> np.ndarray:
    t = np.zeros((len(LABELS), 12))
    for i, (_, tones, _) in enumerate(KINDS):
        for r in range(12):
            t[i * 12 + r, [(r + x) % 12 for x in tones]] = 1
    return t / np.linalg.norm(t, axis=1, keepdims=True)


def find_chords(notes: np.ndarray, times: np.ndarray, bass: np.ndarray | None = None, stay: float = 0.5) -> list[list]:
    """[start s, end s, name] from note activations (frames x 88) of everything but the
    drums and voice. `times`: the beats; a chord can only change on one of them."""
    fold = lambda m: np.stack([m[:, (np.arange(88) + LOWEST) % 12 == c].sum(1) for c in range(12)], 1)
    chroma = fold(np.where(notes > 0.2, notes, 0))
    weight = np.where(notes > 0.3, notes, 0)
    if bass is None:  # the lowest note sounding is taken as the bass
        lowest = np.argmax(weight > 0, axis=1)
        low = np.zeros((len(notes), 12))
        on = weight.max(1) > 0
        low[on, (lowest[on] + LOWEST) % 12] = 1
    else:
        low = fold(np.where(bass > 0.3, bass, 0)[: len(notes)])
        low = np.pad(low, ((0, len(notes) - len(low)), (0, 0)))
    cut = np.clip(np.round(times * SR / HOP).astype(int), 0, len(notes))
    n = len(cut) - 1
    if n < 1:
        return []
    score = np.zeros((n, len(LABELS)))
    silent = np.zeros(n, bool)
    t = _templates()
    bonus = np.repeat([k[2] for k in KINDS], 12)
    roots = np.tile(np.arange(12), len(KINDS))
    for i in range(n):
        part = slice(cut[i], max(cut[i] + 1, cut[i + 1]))
        c, b = chroma[part].mean(0), low[part].mean(0)
        silent[i] = c.sum() < 0.15
        c = np.sqrt(c)
        score[i] = t @ (c / (np.linalg.norm(c) + 1e-9)) + bonus + 0.2 * (b / (b.sum() + 1e-9))[roots]
    score[silent] = 0
    # the best path: changing chord costs `stay`, so one passing note doesn't change it
    best = score[0].copy()
    back = np.zeros((n, len(LABELS)), int)
    for i in range(1, n):
        top = int(np.argmax(best))
        moved = best[top] - stay > best
        back[i] = np.where(moved, top, np.arange(len(LABELS)))
        best = np.where(moved, best[top] - stay, best) + score[i]
    path = [int(np.argmax(best))]
    for i in range(n - 1, 0, -1):
        path.append(back[i][path[-1]])
    out: list[list] = []
    for i, k in enumerate(path[::-1]):
        name = "" if silent[i] else LABELS[k]
        if out and out[-1][2] == name:
            out[-1][1] = round(float(times[i + 1]), 3)
        else:
            out.append([round(float(times[i]), 3), round(float(times[i + 1]), 3), name])
    # a short breath inside one chord is not a new chord
    for i in range(len(out) - 2, 0, -1):
        if not out[i][2] and out[i - 1][2] == out[i + 1][2] and out[i][1] - out[i][0] < 2.5:
            out[i - 1][1] = out[i + 1][1]
            del out[i : i + 2]
    return [c for c in out if c[2]]
