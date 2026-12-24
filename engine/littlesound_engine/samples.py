"""The Sample workspace: single hits and short loops out of a song's stems.

Hits: every attack in a stem is found, cut from just before it to where it has died away (or
to the next attack), and the clearest ones that differ from each other are kept.
Loops: the song is cut on its own bar lines into pieces of 1, 2 or 4 bars; pieces that play the
same thing are grouped, and each group gives its most typical one, with how often it is played.
"""
from __future__ import annotations

import os

import numpy as np

from . import analysis, audio_io, naming

SR = audio_io.SR
HOP = 220  # 5 ms
EDGES = [0, 60, 120, 250, 500, 1000, 2000, 4000, 6000, 9000, 13000, 22051]
PRE = 88  # 2 ms kept before an attack
KINDS = {"drums-kick": "kick", "drums-snare": "snare", "drums-cymbals": "hat", "drums-toms": "tom"}


def _frames(x: np.ndarray, hop: int = HOP) -> np.ndarray:
    """RMS of every 5 ms."""
    m = x.shape[-1] // hop
    return np.sqrt((x[..., : m * hop].reshape(*x.shape[:-1], m, hop) ** 2).mean(axis=-1) + 1e-14)


def _bands(x: np.ndarray) -> np.ndarray:
    """How the sound is spread over the frequencies, in dB, loudness taken out."""
    n = max(4096, len(x))
    p = np.abs(np.fft.rfft(x, n)) ** 2
    f = np.fft.rfftfreq(n, 1 / SR)
    b = np.array([p[(f >= lo) & (f < hi)].sum() for lo, hi in zip(EDGES, EDGES[1:])])
    return 10 * np.log10(b / (b.sum() + 1e-20) + 1e-5)


def _kind(bands: np.ndarray) -> str:
    """Kick, snare or hat, for a drum stem that wasn't split into its parts."""
    p = 10 ** (bands / 10)
    low, high = p[:3].sum(), p[7:].sum()
    return "kick" if low > 0.55 else "hat" if high > 0.6 else "snare"


def attacks(x: np.ndarray) -> list[int]:
    """Samples where a new hit starts. x: mono."""
    e = _frames(x)
    if len(e) < 8 or e.max() < 1e-4:
        return []
    db = np.maximum(20 * np.log10(e), 20 * np.log10(e.max()) - 45)
    # against the loudest of the 30 ms before: a deep note swings within 5 ms frames by itself
    before = np.max([np.concatenate([np.full(k, db.min()), db[:-k]]) for k in range(1, 7)], axis=0)
    rise = db - before
    loud = db > db.max() - 30
    found: list[int] = []
    for i in np.flatnonzero((rise > 6) & loud):
        # the strongest rise within 40 ms counts, once
        if rise[i] < rise[max(0, i - 8) : i + 9].max() or (found and i - found[-1] < 10):
            continue
        found.append(int(i))
    out = []
    for i in found:
        a, b = max(0, (i - 3) * HOP), min(len(x), (i + 4) * HOP)
        y = np.abs(x[a:b])
        k = int(np.argmax(y > 0.08 * y.max()))  # the first sample that clearly belongs to the hit
        out.append(max(0, a + k - PRE))
    return out


def hits(stem: str, x: np.ndarray, most: int = 12) -> list[dict]:
    """x: [2, N]. The clearest different hits, best first."""
    mono = x.mean(axis=0)
    starts = attacks(mono)
    longest = 2 * SR if stem.startswith("drums") else 3 * SR
    found = []
    for i, a in enumerate(starts):
        room = min((starts[i + 1] if i + 1 < len(starts) else len(mono)) - a - PRE, longest)
        if room < 0.03 * SR:
            continue
        e = _frames(mono[a : a + room])
        top = int(np.argmax(e[:20])) if len(e) else 0
        hold = np.max([np.concatenate([e[k:], np.zeros(k)]) for k in range(5)], axis=0)  # the same for the end
        quiet = np.flatnonzero(hold[top:] < e[top] * 10 ** (-45 / 20))
        n = min(room, (top + int(quiet[0]) + 1) * HOP) if len(quiet) else room
        left = 20 * np.log10(e[min(len(e) - 1, n // HOP - 1)] / e[top] + 1e-9)  # what still sounds at the cut
        before = _frames(mono[max(0, a - 6 * HOP) : a])
        mess = 20 * np.log10((before.max() if len(before) else 1e-7) / e[top] + 1e-9)  # what was sounding already
        bands = _bands(mono[a : a + min(n, SR // 5)])
        level = 20 * np.log10(e[top])
        found.append({"start": a, "n": n, "bands": bands, "level": level, "left": left, "mess": mess})
    if not found:
        return []
    best = max(f["level"] for f in found)
    for f in found:
        f["score"] = (f["level"] - best) - 0.5 * max(0, f["left"] + 45) - 0.5 * max(0, f["mess"] + 45)
    found.sort(key=lambda f: -f["score"])
    kept: list[dict] = []
    for f in found:
        if len(kept) == most:
            break
        if any(np.sqrt(((f["bands"] - k["bands"]) ** 2).mean()) < 3.5 and abs(f["level"] - k["level"]) < 6 for k in kept):
            continue  # the same sound again
        kept.append(f)
    return [
        {"stem": stem, "type": "hit", "kind": KINDS.get(stem) or (_kind(f["bands"]) if stem == "drums" else "hit"),
         "start": round(f["start"] / SR, 5), "end": round((f["start"] + f["n"]) / SR, 5), "clean": bool(f["left"] < -30 and f["mess"] < -20),
         "peaks": analysis.peaks(x[:, f["start"] : f["start"] + f["n"]], 60)} for f in kept]


def loops(stem: str, x: np.ndarray, start: float, bar: float, bars: int, most: int = 12) -> list[dict]:
    """Different loops of `bars` bars; `start`: where bar 1 is, `bar`: seconds."""
    if not 0.4 <= bar <= 20 or bars not in (1, 2, 4):
        raise ValueError("bars must be 1, 2 or 4, on a known tempo.")
    n = x.shape[1]
    size = bar * bars
    first = max(0, int(np.ceil(-start / bar)))
    count = int((n / SR - start) / bar + 0.02) - first
    mono = x.mean(axis=0)
    level = 20 * np.log10(np.sqrt((mono**2).mean()) + 1e-9)
    feats, at = [], []
    steps = 16 * bars
    for k in range(first, first + count - bars + 1):
        a = start + k * bar
        piece = mono[round(a * SR) : round((a + size) * SR)]
        if len(piece) < size * SR * 0.98 or 20 * np.log10(np.sqrt((piece**2).mean()) + 1e-9) < level - 15:
            continue
        cut = np.array_split(piece, steps)
        v = np.array([_bands(c) * 0.15 + 20 * np.log10(np.sqrt((c**2).mean()) + 1e-4) for c in cut]).ravel()
        feats.append(v)
        at.append(k)
    if not at:
        return []
    F = np.array(feats)
    far = np.sqrt(((F[:, None] - F[None]) ** 2).mean(axis=2)) if len(F) <= 400 else None
    if far is None:
        raise ValueError("This song is too long for loops.")
    left = set(range(len(at)))
    out = []
    while left and len(out) < most:
        ids = sorted(left)
        near = {i: [j for j in ids if far[i, j] < 4.5] for i in ids}
        c = max(ids, key=lambda i: (len(near[i]), -far[i, near[i]].sum()))  # the most typical of the biggest group
        a = start + at[c] * bar
        out.append({"stem": stem, "type": "loop", "kind": "loop", "bars": bars, "start": round(a, 5), "end": round(a + size, 5), "bar": at[c] + 1,
                    "times": len(near[c]), "clean": True, "peaks": analysis.peaks(x[:, max(0, round(a * SR)) : round((a + size) * SR)], 90)})
        # pieces that overlap this one say little new
        left -= {j for j in ids if j in near[c] or abs(at[j] - at[c]) < bars}
    return out


def cut(x: np.ndarray, start: float, end: float, loop: bool, level: bool) -> np.ndarray:
    """The piece itself: [2, M]. Loops keep their exact length; hits fade out at the end."""
    a, n = int(round(start * SR)), int(round((end - start) * SR))
    if n < 32 or n > 60 * SR or a >= x.shape[1] or a + n <= 0:
        raise ValueError("Nothing to cut there.")
    y = np.zeros((2, n), dtype=np.float32)
    lo, hi = max(0, a), min(x.shape[1], a + n)
    y[:, lo - a : hi - a] = x[:, lo:hi]
    f_in, f_out = min(44, n // 4), min(132 if loop else 441, n // 4)
    y[:, :f_in] *= np.linspace(0, 1, f_in, dtype=np.float32)
    y[:, n - f_out :] *= np.linspace(1, 0, f_out, dtype=np.float32)
    top = float(np.abs(y).max())
    if (level and top > 1e-4) or top > 0.999:
        y *= 0.891 / top  # -1 dB
    return y


def stem_audio(lib, pid: str, stem: str) -> np.ndarray:
    gain = float(lib.get(pid).get("stem_gain", {}).get(stem, 1.0))
    return audio_io.decode(lib.play_path(pid, stem)) * np.float32(gain)


def piece(lib, pid: str, stem: str, start: float, end: float, loop: bool, level: bool) -> np.ndarray:
    """`cut`, reading only that part of the file."""
    import soundfile as sf

    if not 0 < end - start <= 60:
        raise ValueError("Nothing to cut there.")
    gain = float(lib.get(pid).get("stem_gain", {}).get(stem, 1.0))
    with sf.SoundFile(lib.play_path(pid, stem)) as f:
        lo = min(max(0, int(round(start * SR))), f.frames)
        f.seek(lo)
        x = f.read(int((end - start) * SR) + 4, dtype="float32", always_2d=True).T * np.float32(gain)
    if x.shape[0] == 1:
        x = np.repeat(x, 2, axis=0)
    return cut(x, min(0.0, start), min(0.0, start) + end - start, loop, level)


def save(lib, pid: str, items: list[dict], level: bool, folder_name: str) -> dict:
    """Write the chosen pieces as 24-bit WAV files into one folder of the output folder."""
    import soundfile as sf

    if not 1 <= len(items) <= 200:
        raise ValueError("Pick at least one sound.")
    project = lib.get(pid)
    root = lib.settings()["output_dir"]
    os.makedirs(root, exist_ok=True)
    folder = os.path.join(root, naming.unique(lambda n: os.path.exists(os.path.join(root, n)), naming.clean(folder_name)))
    paths = []
    os.makedirs(folder)
    for it in items:
        stem = os.path.basename(str(it["stem"]))
        loop = it.get("type") == "loop"
        y = piece(lib, pid, stem, float(it["start"]), float(it["end"]), loop, level and not loop)
        tail = f" – {round(float(project['bpm']))}BPM" + (f" – {naming.clean(project['key'])}" if project.get("key") and not stem.startswith("drums") else "") if loop and project.get("bpm") else ""
        name = naming.unique(lambda n: os.path.exists(os.path.join(folder, n)), f"{naming.clean(str(it.get('name') or it.get('kind') or stem))}{tail}.wav")
        sf.write(os.path.join(folder, name), y.T, SR, subtype="PCM_24")
        paths.append(os.path.join(folder, name))
    return {"paths": paths, "folder": folder}
